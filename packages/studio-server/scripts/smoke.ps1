<#
.SYNOPSIS
Tests the real engines on this computer: AC-37, AC-38 and AC-39 in specs/studio/spec.md.

.DESCRIPTION
Starts studio-server, lets it write 4 prompts and draw one image for each, then switches between
basalt and ComfyUI. Needs the GPU and a studio.toml with both engines and a model set.
The batches, their images and the reference image of -LongPrompt stay in the data_dir of that file.
The exit code is 0 only when everything passed.

.PARAMETER Config
Path of studio.toml. The default is the one in packages/studio-server.

.PARAMETER Switches
How many times the engine changes after the first start.

.PARAMETER Server
Path of a studio-server.exe to use. Without it, the script builds the current source.

.PARAMETER LongPrompt
Also write one prompt from a long text and a reference image.

.PARAMETER ReferenceImage
Path of the PNG, JPEG or WebP file for -LongPrompt. The default is an image that AC-37 drew.

.PARAMETER LargestImage
Also draw one image of the largest size that the server allows.

.PARAMETER FakeEngines
Tests this script itself, without the GPU. Needs a debug build, also with -Server, and proves
nothing about the real engines.
#>
param(
    [string]$Config,
    [ValidateRange(1, 1000)]
    [int]$Switches = 10,
    [string]$Server,
    [switch]$LongPrompt,
    [string]$ReferenceImage,
    [switch]$LargestImage,
    [switch]$FakeEngines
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
$EventTimeoutSeconds = 30
# The first image also loads the models from the disk.
$PromptsTimeoutSeconds = 900
$ImagesTimeoutSeconds = 2400
$PromptCount = 4
$LongPromptLength = 6000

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

function Start-Server([string]$Program, [string]$Arguments, [string]$WorkingDirectory) {
    $startInfo = New-Object Diagnostics.ProcessStartInfo
    $startInfo.FileName = $Program
    $startInfo.Arguments = $Arguments
    $startInfo.WorkingDirectory = $WorkingDirectory
    $startInfo.UseShellExecute = $false
    $startInfo.RedirectStandardError = $true
    [Diagnostics.Process]::Start($startInfo)
}

# The server writes its log to stderr. A full pipe would block it, so .NET empties the pipe into a file.
function Start-ServerLog {
    $share = [IO.FileShare]'ReadWrite, Delete'
    $script:logWriter = New-Object IO.FileStream $logPath, 'Create', 'Write', $share, 1
    $script:logCopy = $serverProcess.StandardError.BaseStream.CopyToAsync($logWriter)
    $file = New-Object IO.FileStream $logPath, 'Open', 'Read', $share
    $script:logReader = New-Object IO.StreamReader $file, ([Text.Encoding]::UTF8)
}

function Show-ServerLog {
    $lines = ($script:unfinishedLine + $logReader.ReadToEnd()) -split '\r?\n'
    $script:unfinishedLine = $lines[-1]
    foreach ($line in $lines | Select-Object -SkipLast 1) {
        $serverLines.Add($line)
        Write-Host $line
    }
}

function Remove-ServerLog {
    $null = $logCopy.Wait($ProcessExitTimeoutSeconds * 1000)
    Show-ServerLog
    $logReader.Dispose()
    $logWriter.Dispose()
    Remove-Item -LiteralPath $logPath
}

# Invoke-WebRequest in PowerShell 5.1 decodes JSON without a charset as Latin-1, which garbles the reasons.
function Invoke-Api([string]$Method, [string]$Path, $Body) {
    $request = New-Object Net.Http.HttpRequestMessage $Method, "$baseUrl$Path"
    if ($Method -ne 'GET') {
        $request.Headers.Add('Origin', $baseUrl)
    }
    if ($Body -is [byte[]]) {
        $request.Content = New-Object Net.Http.ByteArrayContent (, $Body)
    } elseif ($null -ne $Body) {
        $json = ConvertTo-Json $Body -Compress -Depth 10
        $request.Content = New-Object Net.Http.StringContent $json, ([Text.Encoding]::UTF8), 'application/json'
    }
    $response = $client.SendAsync($request).GetAwaiter().GetResult()
    $text = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
    if (-not $response.IsSuccessStatusCode) {
        $reason = if ($text.StartsWith('{')) { (ConvertFrom-Json $text).message } else { $text }
        throw "$Method $Path was refused ($([int]$response.StatusCode)): $reason"
    }
    if ($response.Headers.Contains('studio-revision')) {
        $script:lastRevision = [long]@($response.Headers.GetValues('studio-revision'))[0]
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

# The first event holds everything that the UI shows. No other endpoint returns a batch.
function Read-FirstEvent {
    $request = New-Object Net.Http.HttpRequestMessage 'GET', "$baseUrl/api/events"
    $untilHeaders = [Net.Http.HttpCompletionOption]::ResponseHeadersRead
    $response = $client.SendAsync($request, $untilHeaders).GetAwaiter().GetResult()
    try {
        $null = $response.EnsureSuccessStatusCode()
        $stream = $response.Content.ReadAsStreamAsync().GetAwaiter().GetResult()
        $reader = New-Object IO.StreamReader $stream, ([Text.Encoding]::UTF8)
        do {
            $read = $reader.ReadLineAsync()
            if (-not $read.Wait($EventTimeoutSeconds * 1000) -or $null -eq $read.Result) {
                throw 'GET /api/events sent no data.'
            }
        } until ($read.Result.StartsWith('data:'))
        ConvertFrom-Json $read.Result.Substring('data:'.Length)
    } finally {
        $response.Dispose()
    }
}

# An event can be older than the last write of this script, see "revision" in API.md.
function Get-StudioData {
    $watch = [Diagnostics.Stopwatch]::StartNew()
    while ($watch.Elapsed.TotalSeconds -lt $EventTimeoutSeconds) {
        $data = Read-FirstEvent
        if ($data.revision -ge $lastRevision) {
            return $data
        }
        Start-Sleep -Milliseconds 100
    }
    throw "GET /api/events does not show the last change after $EventTimeoutSeconds s."
}

function Get-EngineState {
    ConvertFrom-Json (Invoke-Api GET '/api/engine')
}

function Wait-EngineState([string]$Expected, [int]$TimeoutSeconds) {
    $watch = [Diagnostics.Stopwatch]::StartNew()
    do {
        Show-ServerLog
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
    $parents = New-Object Collections.Generic.Queue[object]
    $parents.Enqueue(@{ Id = [string]$serverProcess.Id; Engine = $null })
    while ($children -and $parents.Count -gt 0) {
        $parent = $parents.Dequeue()
        foreach ($child in @($children[$parent.Id] | Where-Object { $_ })) {
            $key = "$($child.ProcessId) $($child.CreationDate.Ticks)"
            if (-not $engineProcesses.ContainsKey($key)) {
                $engine = $parent.Engine
                if (-not $engine) {
                    $engine = if ($child.CommandLine -like '*--output-directory*') { 'ComfyUI' } else { 'basalt' }
                }
                $engineProcesses[$key] = New-EngineProcess $child $engine
            }
            $parents.Enqueue(@{ Id = [string]$child.ProcessId; Engine = $engineProcesses[$key].Engine })
        }
    }
}

function New-EngineProcess($Child, [string]$Engine) {
    $process = $null
    $endedAt = $null
    try {
        $process = [Diagnostics.Process]::GetProcessById($Child.ProcessId)
        # Windows keeps the exit time only for as long as someone holds a handle.
        $null = $process.Handle
    } catch {
        $process = $null
        $endedAt = Get-Date
    }
    [pscustomobject]@{
        Engine    = $Engine
        StartedAt = $Child.CreationDate
        Process   = $process
        EndedAt   = $endedAt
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

function New-Batch([string]$Name, [scriptblock]$Edit) {
    $id = (ConvertFrom-Json (Invoke-Api POST '/api/batches')).id
    $null = Invoke-Api PUT "/api/batches/$id/name" @{ name = $Name }
    $settings = (Get-Batch $id).settings
    $settings.menuIds = @()
    $settings.secondStage.menuIds = @()
    $settings.imagesPerPrompt = 1
    & $Edit $settings
    $null = Invoke-Api PUT "/api/batches/$id" @{ prompts = @(); settings = $settings }
    $id
}

function Get-Batch([string]$Id) {
    (Get-StudioData).batches | Where-Object { $_.id -eq $Id }
}

function Invoke-BatchWork([string]$Id, [string]$Work, [string]$Expected, [int]$TimeoutSeconds) {
    $null = Invoke-Api POST "/api/batches/$Id/submit" @{ work = $Work }
    $watch = [Diagnostics.Stopwatch]::StartNew()
    $shown = $null
    do {
        Show-ServerLog
        Save-EngineProcess
        $batch = Get-Batch $Id
        $kind = $batch.status.kind
        if ($kind -ne $shown) {
            Write-Host "$($batch.name): $kind"
            $shown = $kind
        }
        if ($kind -eq $Expected) {
            return $batch
        }
        if ($kind -eq 'interrupted') {
            throw "The batch was interrupted: $($batch.status.reason)"
        }
        if ('queued', 'prompting', 'generating', 'paused' -notcontains $kind) {
            throw "The batch is '$kind', not '$Expected'."
        }
        Start-Sleep -Milliseconds 500
    } while ($watch.Elapsed.TotalSeconds -lt $TimeoutSeconds)
    throw "The batch is '$kind' after $TimeoutSeconds s, not '$Expected'."
}

# Each name comes with a pattern for the engine state, so one piece of work can hold several phases.
function Invoke-Phase([Collections.IDictionary]$Patterns, [scriptblock]$Work) {
    $from = [DateTimeOffset]::Now.AddSeconds(-1)
    try {
        & $Work
    } finally {
        foreach ($name in $Patterns.Keys) {
            $phases.Add(@{ Name = $name; Pattern = $Patterns[$name]; From = $from; To = [DateTimeOffset]::Now })
        }
    }
}

function Get-PhaseMemory($Records) {
    foreach ($phase in $phases) {
        $own = @($Records | Where-Object {
                $time = [DateTimeOffset]::Parse($_.time)
                $time -gt $phase.From -and $time -le $phase.To -and $_.engineState -match $phase.Pattern
            })
        $vram = $own | Where-Object { $null -ne $_.availableVramMib -and $null -ne $_.totalVramMib } |
            ForEach-Object { $_.totalVramMib - $_.availableVramMib }
        [pscustomobject]@{
            Phase                   = $phase.Name
            Records                 = $own.Count
            'Lowest RAM MiB'        = Get-Lowest $own 'availableRamMib'
            'Lowest commit MiB'     = Get-Lowest $own 'availableCommitMib'
            'Highest VRAM use MiB'  = ($vram | Measure-Object -Maximum | Select-Object -ExpandProperty Maximum)
        }
    }
}

function Get-Lowest($Records, [string]$Name) {
    $values = @($Records | ForEach-Object { $_.$Name } | Where-Object { $null -ne $_ })
    if ($values.Count -gt 0) { ($values | Measure-Object -Minimum).Minimum } else { 'unknown' }
}

function Get-ImageFile([string]$BatchId) {
    Get-ChildItem -Path (Join-Path $imagesDir '*.json') |
        Where-Object { $_.LastWriteTime -ge $serverProcess.StartTime } |
        ForEach-Object {
            $file = ConvertFrom-Json ([IO.File]::ReadAllText($_.FullName))
            if ($file.batchId -eq $BatchId) {
                [pscustomobject]@{
                    Record  = $file.record
                    Picture = [IO.Path]::ChangeExtension($_.FullName, 'png')
                }
            }
        }
}

function Assert-ImageFile($Images, [int]$Count) {
    if ($Images.Count -ne $Count) {
        throw "There are $($Images.Count) image records on the disk, not $Count."
    }
    foreach ($image in $Images) {
        if (-not (Test-Path -LiteralPath $image.Picture)) {
            throw "There is no picture $($image.Picture)."
        }
        Assert-PictureHasNoText $image.Picture $image.Record.prompt
    }
}

function Get-BigEndianInt([byte[]]$Bytes, [int]$Offset) {
    [Net.IPAddress]::NetworkToHostOrder([BitConverter]::ToInt32($Bytes, $Offset))
}

function Assert-PictureHasNoText([string]$Path, [string]$Prompt) {
    $bytes = [IO.File]::ReadAllBytes($Path)
    if ($bytes.Length -lt 8 -or [BitConverter]::ToString($bytes, 0, 8) -ne '89-50-4E-47-0D-0A-1A-0A') {
        throw "$Path is not a PNG file."
    }
    $offset = 8
    $type = $null
    while ($type -ne 'IEND' -and $offset + 12 -le $bytes.Length) {
        $type = [Text.Encoding]::ASCII.GetString($bytes, $offset + 4, 4)
        if ('tEXt', 'zTXt', 'iTXt', 'eXIf' -ccontains $type) {
            throw "$Path has a $type chunk, which can hold the prompt."
        }
        $offset += 12 + (Get-BigEndianInt $bytes $offset)
    }
    if ($type -ne 'IEND' -or $offset -ne $bytes.Length) {
        throw "$Path is cut off or has data after its end."
    }
    # Every byte is one character in Latin-1, so a text search finds byte sequences.
    $latin1 = [Text.Encoding]::GetEncoding(28591)
    $content = $latin1.GetString($bytes)
    foreach ($encoding in [Text.Encoding]::UTF8, [Text.Encoding]::Unicode, [Text.Encoding]::BigEndianUnicode) {
        $text = $latin1.GetString($encoding.GetBytes($Prompt))
        if ($content.IndexOf($text, [StringComparison]::Ordinal) -ge 0) {
            throw "$Path contains the prompt."
        }
    }
}

function Test-PromptsAndImages {
    Show-ServerLog
    $firstLine = $serverLines.Count
    $id = New-Batch 'Smoke test AC-37' {
        param($settings)
        $settings.promptMode = 'generate'
        $settings.userPrompt = 'A mountain lake at dawn, mist over the water, no people'
        $settings.promptCount = $PromptCount
    }
    $batch = Invoke-Phase @{ 'Prompts' = '.' } {
        Invoke-BatchWork $id prompts review $PromptsTimeoutSeconds
    }
    $prompts = @($batch.prompts | ForEach-Object { $_.text } | Where-Object { $_.Trim() })
    if ($prompts.Count -ne $PromptCount) {
        throw "basalt wrote $($prompts.Count) prompts, not $PromptCount."
    }
    $null = Invoke-Phase ([ordered]@{ 'Switch' = '^(?!running ComfyUI)'; 'Images' = '^running ComfyUI' }) {
        Invoke-BatchWork $id images done $ImagesTimeoutSeconds
    }

    $images = @(Get-ImageFile $id)
    if ($images.Count -gt 0) {
        $script:drawnPicture = $images[0].Picture
    }
    Assert-ImageFile $images $PromptCount
    if (Compare-Object $prompts @($images | ForEach-Object { $_.Record.prompt })) {
        throw 'The records do not hold the confirmed prompts.'
    }
    $newLines = @($serverLines | Select-Object -Skip $firstLine)
    foreach ($engine in 'basalt', 'ComfyUI') {
        $starts = @($newLines -match "\b$engine is starting$").Count
        if ($starts -ne 1) {
            throw "The server log shows $starts starts of $engine, not 1."
        }
    }
    "$PromptCount prompts, $($images.Count) PNG files without text, $($images.Count) records, one start of each engine"
}

function Test-EnginesDoNotOverlap([DateTime]$After) {
    $processes = @($engineProcesses.Values | Where-Object { $_.StartedAt -ge $After })
    $basalt = @($processes | Where-Object { $_.Engine -eq 'basalt' })
    $comfyUi = @($processes | Where-Object { $_.Engine -eq 'ComfyUI' })
    if (-not $basalt -or -not $comfyUi) {
        throw "This script saw $($basalt.Count) processes of basalt and $($comfyUi.Count) of ComfyUI."
    }
    $endTimes = foreach ($process in $basalt) {
        if ($process.EndedAt) {
            $process.EndedAt
        } elseif ($process.Process.HasExited) {
            $process.Process.ExitTime
        } else {
            throw "basalt (PID $($process.Process.Id)) is still running next to ComfyUI."
        }
    }
    $lastEnd = ($endTimes | Measure-Object -Maximum).Maximum
    $firstStart = ($comfyUi | Measure-Object -Property StartedAt -Minimum).Minimum
    $gap = ($firstStart - $lastEnd).TotalSeconds
    if ($gap -lt 0) {
        throw ('The engines ran together for {0:N2} s.' -f -$gap)
    }
    'ComfyUI started {0:N2} s after the last process of basalt had ended' -f $gap
}

function Test-LongPrompt {
    $picture = if ($ReferenceImage) { $ReferenceImage } else { $drawnPicture }
    if (-not $picture) {
        throw 'AC-37 drew no image. Use -ReferenceImage.'
    }
    $name = [Uri]::EscapeDataString([IO.Path]::GetFileName($picture))
    $bytes = [IO.File]::ReadAllBytes($picture)
    $reference = ConvertFrom-Json (Invoke-Api POST "/api/references?fileName=$name" $bytes)

    $text = New-Object Text.StringBuilder 'Describe a landscape with the light of the reference image and these parts. '
    for ($number = 1; $text.Length -lt $LongPromptLength; $number++) {
        $null = $text.Append("Part ${number}: a lake, a ridge and a pine forest, $number km from the viewer, in thin mist. ")
    }
    $id = New-Batch 'Smoke test long prompt' {
        param($settings)
        $settings.promptMode = 'generate'
        $settings.userPrompt = $text.ToString(0, $LongPromptLength)
        $settings.reference = $reference
        $settings.promptCount = 1
    }
    $batch = Invoke-Phase @{ 'Long prompt' = '.' } {
        Invoke-BatchWork $id prompts review $PromptsTimeoutSeconds
    }
    $answer = "$($batch.prompts | ForEach-Object { $_.text })".Trim()
    if (-not $answer) {
        throw 'basalt returned no text.'
    }
    $current = Get-EngineState
    if ($current.state -ne 'running') {
        throw "The engine is '$($current.state)' after the prompt."
    }
    "$LongPromptLength characters and a reference image gave a prompt of $($answer.Length) characters"
}

function Test-LargestImage {
    $id = New-Batch 'Smoke test largest image' {
        param($settings)
        $settings.promptMode = 'direct'
        $settings.userPrompt = 'A mountain lake at dawn, mist over the water, pine trees on both shores'
        $settings.width = 1024
        $settings.height = 1280
        $settings.secondStage.enabled = $true
        $settings.secondStage.upscale = 2
    }
    $null = Invoke-Phase @{ 'Largest image' = '.' } {
        Invoke-BatchWork $id images done $ImagesTimeoutSeconds
    }
    $images = @(Get-ImageFile $id)
    Assert-ImageFile $images 1
    $header = [IO.File]::ReadAllBytes($images[0].Picture)
    $size = "$(Get-BigEndianInt $header 16)x$(Get-BigEndianInt $header 20)"
    # The fake engine always returns the same small picture.
    if ($size -ne '2048x2560' -and -not $FakeEngines) {
        throw "The image is $size, not 2048x2560."
    }
    "one image of $size"
}

function Test-Switches {
    foreach ($number in 0..$Switches) {
        $engine = ('basalt', 'comfyUi')[$number % 2]
        $results.Add((Start-Engine $number $engine))
    }
    "$Switches switches"
}

function Add-Check([string]$Name, [bool]$HasPassed, [string]$Detail) {
    $checks.Add([pscustomobject]@{ Name = $Name; HasPassed = $HasPassed; Detail = $Detail })
}

function Invoke-Check([string]$Name, [scriptblock]$Test) {
    try {
        $detail = & $Test
        Add-Check $Name $true $detail
    } catch {
        Add-Check $Name $false $_.Exception.Message
    }
}

$checks = New-Object Collections.Generic.List[object]
$results = New-Object Collections.Generic.List[object]
$phases = New-Object Collections.Generic.List[object]
$serverLines = New-Object Collections.Generic.List[string]
$unfinishedLine = ''
$lastRevision = 0
$engineProcesses = @{}
$drawnPicture = $null
$logCopy = $null
$serverProcess = $null
$client = $null
$switchCheck = if ($Switches -lt 10) { 'Switches' } else { 'AC-39' }

try {
    $crateDir = Split-Path $PSScriptRoot
    if (-not $Config) {
        $Config = Join-Path $crateDir 'studio.toml'
    }
    $Config = (Resolve-Path -LiteralPath $Config).ProviderPath
    if ($ReferenceImage) {
        $ReferenceImage = (Resolve-Path -LiteralPath $ReferenceImage).ProviderPath
    }
    $configuredPort = Get-TopLevelTomlValue $Config 'port'
    $port = if ($configuredPort) { [int]$configuredPort } else { 4600 }
    $dataDir = Get-TopLevelTomlValue $Config 'data_dir'
    if (-not $dataDir) {
        $dataDir = 'data'
    }
    $logsDir = [IO.Path]::Combine((Split-Path $Config), $dataDir, 'logs')
    $imagesDir = [IO.Path]::Combine((Split-Path $Config), $dataDir, 'images')
    $baseUrl = "http://127.0.0.1:$port"

    # The fake engines pick free ports.
    Assert-PortsAreFree $(if ($FakeEngines) { $port } else { $port, 8080, 8188 })
    $keyFilesBefore = Get-KeyFile

    if ($Server) {
        $program = (Resolve-Path -LiteralPath $Server).ProviderPath
    } else {
        $targetDir = Join-Path $crateDir 'target'
        $profileName = if ($FakeEngines) { 'dev' } else { 'release' }
        cargo build --profile $profileName --locked --manifest-path (Join-Path $crateDir 'Cargo.toml') --target-dir $targetDir
        if ($LASTEXITCODE -ne 0) {
            throw "cargo build ended with exit code $LASTEXITCODE."
        }
        $folder = if ($FakeEngines) { 'debug' } else { 'release' }
        $program = Join-Path $targetDir "$folder\studio-server.exe"
    }

    $handler = New-Object Net.Http.HttpClientHandler
    $handler.UseProxy = $false
    $client = New-Object Net.Http.HttpClient $handler
    $client.Timeout = [TimeSpan]::FromSeconds($RequestTimeoutSeconds)

    # The time in a record has no fraction of a second.
    $startedAt = [DateTimeOffset]::Now.AddSeconds(-1)
    $arguments = "--config `"$Config`""
    if ($FakeEngines) {
        $arguments += ' --fake-engines'
    }
    $logPath = [IO.Path]::GetTempFileName()
    $serverProcess = Start-Server $program $arguments $crateDir
    Start-ServerLog
    Wait-ServerReady

    $batchStartedAt = Get-Date
    Invoke-Check 'AC-37' { Test-PromptsAndImages }
    Invoke-Check 'AC-38' { Test-EnginesDoNotOverlap $batchStartedAt }
    # Each part starts without an engine, so a failed part does not disturb the next one.
    Stop-Engine
    if ($LongPrompt) {
        Invoke-Check 'Long prompt' { Test-LongPrompt }
        Stop-Engine
    }
    if ($LargestImage) {
        Invoke-Check 'Largest image' { Test-LargestImage }
        Stop-Engine
    }
    Invoke-Check $switchCheck { Test-Switches }
} catch {
    Add-Check 'Run' $false $_.Exception.Message
} finally {
    if ($serverProcess) {
        if (-not $serverProcess.HasExited) {
            try { Stop-Engine } catch { Add-Check 'Cleanup' $false $_.Exception.Message }
        }
        try { Stop-Server } catch { Add-Check 'Cleanup' $false $_.Exception.Message }
        try { Assert-NothingIsLeft } catch { Add-Check 'Cleanup' $false $_.Exception.Message }
        if ($logCopy) {
            try { Remove-ServerLog } catch { Add-Check 'Cleanup' $false $_.Exception.Message }
        }
    }
    if ($client) {
        $client.Dispose()
    }
}

if ($serverProcess) {
    try {
        $records = @(Get-ResourceRecord $startedAt -LinesPerFile $recordsPerDay)
        if ($phases.Count -gt 0) {
            Write-Host ''
            Write-Host 'Memory in each phase, from the resource log, which has one record every 5 s.'
            Get-PhaseMemory $records | Format-Table -AutoSize | Out-Host
        }
        if ($results.Count -gt 0) {
            Write-Host 'Number 0 is the first start. The memory values are what was available after the engine was running.'
            $results | Format-Table -AutoSize | Out-Host
        }
        foreach ($name in 'availableRamMib', 'availableCommitMib') {
            Write-Host "Lowest $name in the resource log: $(Get-Lowest $records $name)"
        }
    } catch {
        Add-Check 'Resource log' $false $_.Exception.Message
    }
}

$expectedChecks = @('AC-37', 'AC-38')
if ($LongPrompt) { $expectedChecks += 'Long prompt' }
if ($LargestImage) { $expectedChecks += 'Largest image' }
$expectedChecks += $switchCheck
foreach ($name in $expectedChecks) {
    if (@($checks | ForEach-Object { $_.Name }) -notcontains $name) {
        Add-Check $name $false 'did not run'
    }
}
if ($FakeEngines) {
    Write-Host 'FAKE ENGINES: these results test only this script.'
}
foreach ($check in $checks) {
    $result = if ($check.HasPassed) { 'PASSED' } else { 'FAILED' }
    Write-Host "$($check.Name): $result ($($check.Detail))"
}
if ($Switches -lt 10) {
    Write-Host 'AC-39 needs 10 switches, so it is not checked.'
}
exit [int]($checks.HasPassed -contains $false)
