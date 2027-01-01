<#
.SYNOPSIS
Tests the real engines on this computer: AC-39 in specs/studio/spec.md.

.DESCRIPTION
Starts studio-server and one engine, then switches between basalt and ComfyUI.
Needs the GPU and a studio.toml with both engines. The exit code is 0 only when everything passed.

.PARAMETER Config
Path of studio.toml. The default is the one in packages/studio-server.

.PARAMETER Switches
How many times the engine changes after the first start.

.PARAMETER Server
Path of a studio-server.exe to use. Without it, the script builds the current source.
#>
param(
    [string]$Config,
    [ValidateRange(1, 1000)]
    [int]$Switches = 10,
    [string]$Server
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Net.Http

$ServerStartTimeoutSeconds = 30
$RequestTimeoutSeconds = 60
# The server needs up to 40 s to stop the previous engine and 120 s to start the next one.
$RunningTimeoutSeconds = 180
$StoppedTimeoutSeconds = 60
# The server writes a record every 5 s.
$ResourceRecordTimeoutSeconds = 20
$recordsPerDay = 24 * 60 * 60 / 5
$ProcessExitTimeoutSeconds = 15

function Get-TopLevelTomlValue([string]$Path, [string]$Key) {
    foreach ($line in Get-Content -LiteralPath $Path -Encoding UTF8) {
        if ($line -match '^\s*\[') {
            return $null
        }
        if ($line -notmatch "^\s*$Key\s*=\s*(.*)$") {
            continue
        }
        $value = $Matches[1]
        if ($value -match "^'([^']+)'\s*(#.*)?$") {
            return $Matches[1]
        }
        if ($value -match '^("(?:[^"\\]|\\.)+")\s*(#.*)?$') {
            return ConvertFrom-Json $Matches[1]
        }
        if ($value -match '^([\d_]+)\s*(#.*)?$') {
            return $Matches[1].Replace('_', '')
        }
        throw "This script cannot read the value of $Key in $Path"
    }
}

function Get-PortListener([int[]]$Port) {
    Get-NetTCPConnection -State Listen | Where-Object { $Port -contains $_.LocalPort }
}

function Assert-PortsAreFree([int[]]$Port) {
    $problems = foreach ($listener in Get-PortListener $Port) {
        $owner = Get-CimInstance Win32_Process -Filter "ProcessId = $($listener.OwningProcess)"
        $name = if ($owner) { $owner.Name } else { 'an unknown program' }
        "port $($listener.LocalPort) is in use by $name (PID $($listener.OwningProcess))"
    }
    if ($problems) {
        throw "$(@($problems | Select-Object -Unique) -join '; '). Close it first."
    }
}

function Get-KeyFile {
    @(Get-ChildItem -LiteralPath ([IO.Path]::GetTempPath()) -Filter 'studio-*.key' -File -Force |
            ForEach-Object { $_.FullName })
}

function Start-Server([string]$Program, [string]$ConfigPath, [string]$WorkingDirectory) {
    $startInfo = New-Object Diagnostics.ProcessStartInfo
    $startInfo.FileName = $Program
    $startInfo.Arguments = "--config `"$ConfigPath`""
    $startInfo.WorkingDirectory = $WorkingDirectory
    $startInfo.UseShellExecute = $false
    [Diagnostics.Process]::Start($startInfo)
}

# Invoke-WebRequest in PowerShell 5.1 decodes JSON without a charset as Latin-1, which garbles the reasons.
function Invoke-Api([string]$Method, [string]$Path, $Body) {
    $request = New-Object Net.Http.HttpRequestMessage $Method, "$baseUrl$Path"
    if ($Method -ne 'GET') {
        $request.Headers.Add('Origin', $baseUrl)
    }
    if ($null -ne $Body) {
        $json = ConvertTo-Json $Body -Compress
        $request.Content = New-Object Net.Http.StringContent $json, ([Text.Encoding]::UTF8), 'application/json'
    }
    $response = $client.SendAsync($request).GetAwaiter().GetResult()
    $text = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
    if (-not $response.IsSuccessStatusCode) {
        $reason = if ($text.StartsWith('{')) { (ConvertFrom-Json $text).message } else { $text }
        throw "$Method $Path was refused ($([int]$response.StatusCode)): $reason"
    }
    $text
}

function Wait-ServerReady {
    $watch = [Diagnostics.Stopwatch]::StartNew()
    while ($watch.Elapsed.TotalSeconds -lt $ServerStartTimeoutSeconds) {
        if ($serverProcess.HasExited) {
            throw "The server ended with exit code $($serverProcess.ExitCode). The reason is in its output above."
        }
        # Another server could have taken the port during the build.
        if (@(Get-PortListener $port | Where-Object { $_.OwningProcess -eq $serverProcess.Id })) {
            $null = Invoke-Api GET '/api/health'
            return
        }
        Start-Sleep -Milliseconds 200
    }
    throw "The server was not ready after $ServerStartTimeoutSeconds s."
}

function Get-EngineState {
    ConvertFrom-Json (Invoke-Api GET '/api/engine')
}

function Wait-EngineState([string]$Expected, [int]$TimeoutSeconds) {
    $watch = [Diagnostics.Stopwatch]::StartNew()
    do {
        Save-EngineProcess
        $current = Get-EngineState
        if ($current.state -eq $Expected) {
            return
        }
        if ($current.state -eq 'failed') {
            throw "$($current.engine) has failed: $($current.reason)"
        }
        if ($current.state -eq 'stopped') {
            throw "The engine was stopped while this script waited for '$Expected'."
        }
        Start-Sleep -Milliseconds 500
    } while ($watch.Elapsed.TotalSeconds -lt $TimeoutSeconds)
    throw "The engine state is '$($current.state)' after $TimeoutSeconds s, not '$Expected'."
}

# Called while the engine runs, because the parent of a process can no longer be traced after it has ended.
function Save-EngineProcess {
    # Windows reuses process IDs, so an older process can name the ID of the server as its parent.
    $children = Get-CimInstance Win32_Process |
        Where-Object { $_.CreationDate -ge $serverProcess.StartTime } |
        Group-Object ParentProcessId -AsHashTable -AsString
    $parents = New-Object Collections.Generic.Queue[string]
    $parents.Enqueue([string]$serverProcess.Id)
    while ($children -and $parents.Count -gt 0) {
        foreach ($child in @($children[$parents.Dequeue()] | Where-Object { $_ })) {
            $engineProcesses["$($child.ProcessId) $($child.CreationDate.Ticks)"] = $child.Name
            $parents.Enqueue([string]$child.ProcessId)
        }
    }
}

function Get-RemainingEngineProcess {
    Get-CimInstance Win32_Process |
        Where-Object { $_.CreationDate } |
        Where-Object { $engineProcesses.ContainsKey("$($_.ProcessId) $($_.CreationDate.Ticks)") } |
        ForEach-Object { "$($_.Name) (PID $($_.ProcessId))" }
}

function Get-ResourceRecord([DateTimeOffset]$After, [int]$LinesPerFile) {
    Get-ChildItem -Path (Join-Path $logsDir 'resources-*.jsonl') |
        Sort-Object Name |
        Select-Object -Last 2 |
        ForEach-Object { Get-Content -LiteralPath $_.FullName -Encoding UTF8 -Tail $LinesPerFile } |
        ForEach-Object { ConvertFrom-Json $_ } |
        Where-Object { [DateTimeOffset]::Parse($_.time) -gt $After }
}

function Wait-ResourceRecord([DateTimeOffset]$After) {
    $watch = [Diagnostics.Stopwatch]::StartNew()
    while ($watch.Elapsed.TotalSeconds -lt $ResourceRecordTimeoutSeconds) {
        $record = Get-ResourceRecord $After -LinesPerFile 1 | Select-Object -Last 1
        if ($record) {
            return $record
        }
        Start-Sleep -Milliseconds 500
    }
    throw "The server wrote no resource record for $ResourceRecordTimeoutSeconds s."
}

function Assert-EngineOutput([string]$Engine) {
    $output = Invoke-Api GET '/api/engine/output'
    if ($output -eq '[]') {
        throw "The output of $Engine is empty."
    }
    if ($output -match 'Bearer|[0-9a-f]{64}') {
        throw "The output of $Engine contains 'Bearer' or a key of 64 hex digits."
    }
}

function Start-Engine([int]$Number, [string]$Engine) {
    Write-Host "Switch $Number of ${Switches}: $Engine"
    $watch = [Diagnostics.Stopwatch]::StartNew()
    $null = Invoke-Api POST '/api/engine/start' @{ engine = $Engine }
    Wait-EngineState running $RunningTimeoutSeconds
    $seconds = [Math]::Round($watch.Elapsed.TotalSeconds, 1)

    $record = Wait-ResourceRecord ([DateTimeOffset]::Now)
    Assert-EngineOutput $Engine
    $current = Get-EngineState
    if ($current.state -eq 'failed') {
        throw "$Engine failed after it was running: $($current.reason)"
    }
    if ($current.state -ne 'running' -or $current.engine -ne $Engine) {
        throw "$Engine did not stay running. The state is '$($current.state)'."
    }
    [pscustomobject]@{
        Number       = $Number
        Engine       = $Engine
        Seconds      = $seconds
        'RAM MiB'    = $record.availableRamMib
        'Commit MiB' = $record.availableCommitMib
        'VRAM MiB'   = $record.availableVramMib
    }
}

function Stop-Engine {
    Save-EngineProcess
    $null = Invoke-Api POST '/api/engine/stop'
    Wait-EngineState stopped $StoppedTimeoutSeconds
}

function Stop-Server {
    if (-not $serverProcess.HasExited) {
        # Ending it without Ctrl+C is safe: Windows closes its Job Object, which ends the engines.
        $serverProcess.Kill()
    }
    if (-not $serverProcess.WaitForExit($ProcessExitTimeoutSeconds * 1000)) {
        throw "The server (PID $($serverProcess.Id)) did not end."
    }
}

function Assert-NothingIsLeft {
    $watch = [Diagnostics.Stopwatch]::StartNew()
    do {
        $processes = @(Get-RemainingEngineProcess)
        if (-not $processes) {
            break
        }
        Start-Sleep -Milliseconds 500
    } while ($watch.Elapsed.TotalSeconds -lt $ProcessExitTimeoutSeconds)
    $keyFiles = @(Get-KeyFile | Where-Object { $keyFilesBefore -notcontains $_ })

    $problems = @()
    if ($processes) {
        $problems += "These engine processes are still running: $($processes -join ', ')."
    }
    if ($keyFiles) {
        $problems += "These API key files are left: $($keyFiles -join ', ')."
    }
    if ($problems) {
        throw ($problems -join ' ')
    }
}

$problems = New-Object Collections.Generic.List[string]
$results = New-Object Collections.Generic.List[object]
$engineProcesses = @{}
$serverProcess = $null
$client = $null

try {
    $crateDir = Split-Path $PSScriptRoot
    if (-not $Config) {
        $Config = Join-Path $crateDir 'studio.toml'
    }
    $Config = (Resolve-Path -LiteralPath $Config).ProviderPath
    $configuredPort = Get-TopLevelTomlValue $Config 'port'
    $port = if ($configuredPort) { [int]$configuredPort } else { 4600 }
    $dataDir = Get-TopLevelTomlValue $Config 'data_dir'
    if (-not $dataDir) {
        $dataDir = 'data'
    }
    $logsDir = [IO.Path]::Combine((Split-Path $Config), $dataDir, 'logs')
    $baseUrl = "http://127.0.0.1:$port"

    Assert-PortsAreFree $port, 8080, 8188
    $keyFilesBefore = Get-KeyFile

    if ($Server) {
        $program = (Resolve-Path -LiteralPath $Server).ProviderPath
    } else {
        $targetDir = Join-Path $crateDir 'target'
        cargo build --release --locked --manifest-path (Join-Path $crateDir 'Cargo.toml') --target-dir $targetDir
        if ($LASTEXITCODE -ne 0) {
            throw "cargo build ended with exit code $LASTEXITCODE."
        }
        $program = Join-Path $targetDir 'release\studio-server.exe'
    }

    $handler = New-Object Net.Http.HttpClientHandler
    $handler.UseProxy = $false
    $client = New-Object Net.Http.HttpClient $handler
    $client.Timeout = [TimeSpan]::FromSeconds($RequestTimeoutSeconds)

    # The time in a record has no fraction of a second.
    $startedAt = [DateTimeOffset]::Now.AddSeconds(-1)
    $serverProcess = Start-Server $program $Config $crateDir
    Wait-ServerReady

    foreach ($number in 0..$Switches) {
        $engine = ('basalt', 'comfyUi')[$number % 2]
        $results.Add((Start-Engine $number $engine))
    }
} catch {
    $problems.Add($_.Exception.Message)
} finally {
    if ($serverProcess) {
        if (-not $serverProcess.HasExited) {
            try { Stop-Engine } catch { $problems.Add("Cleanup: $($_.Exception.Message)") }
        }
        try { Stop-Server } catch { $problems.Add("Cleanup: $($_.Exception.Message)") }
        try { Assert-NothingIsLeft } catch { $problems.Add("Cleanup: $($_.Exception.Message)") }
    }
    if ($client) {
        $client.Dispose()
    }
}

if ($serverProcess) {
    Write-Host ''
    Write-Host 'Number 0 is the first start. The memory values are what was available after the engine was running.'
    $results | Format-Table -AutoSize | Out-Host
    try {
        $records = @(Get-ResourceRecord $startedAt -LinesPerFile $recordsPerDay)
        foreach ($name in 'availableRamMib', 'availableCommitMib') {
            $values = @($records | ForEach-Object { $_.$name } | Where-Object { $null -ne $_ })
            $lowest = if ($values.Count -gt 0) { ($values | Measure-Object -Minimum).Minimum } else { 'unknown' }
            Write-Host "Lowest $name in the resource log: $lowest"
        }
    } catch {
        $problems.Add("Cannot read the resource log: $($_.Exception.Message)")
    }
}

if ($problems.Count -gt 0) {
    Write-Host 'AC-39: FAILED'
    foreach ($problem in $problems) {
        Write-Host "- $problem"
    }
    exit 1
}
if ($Switches -lt 10) {
    Write-Host "Switches: PASSED ($Switches switches). AC-39 needs 10, so it is not checked."
} else {
    Write-Host "AC-39: PASSED ($Switches switches)"
}
exit 0
