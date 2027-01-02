# studio-server

A server for your own computer. It writes prompts with basalt, draws images with ComfyUI, and serves the Studio UI. The two engines never run at the same time. The server switches between them when it needs to.

The [spec](../../specs/studio/spec.md) has the requirements and the design, and [API.md](API.md) has the HTTP API.

## Current state

Every feature of the first version is implemented, and the whole flow has run with the real engines. Read this section before you change anything, and then the entries of the spec that you need.

| Feature | Behavior | UI (`packages/studio`) | Server (`src`) |
| --- | --- | --- | --- |
| Engines | basalt and ComfyUI never run at the same time. The server switches between them for each batch, and the user can also start and stop them | `components` | `engine`, `process` |
| Resource protection | Pauses the batch when memory falls below the warning values, ends the engine below the critical values, and records the resources on the disk | `components` | `monitor` |
| Base (基座) | Prompts and their templates, the reference image, dynamic prompts, the LoRAs and parameters of both sampling stages, and the switch that starts drawing as soon as the prompts are written | `steps/settings` | `template`, `batch` |
| LoRA menu library | Several menus, which apply all of their LoRAs or draw some at random. LoRAs in excluded folders do not appear | `app/loras` | `lora` |
| Prompts and settings (提示詞與設定) | The user edits, deletes, regenerates or adds single prompts. Each prompt follows the base or has its own image settings. Drawing starts after a confirmation. Afterwards, the user can change the settings and draw again in the same batch | `steps/confirm` | `batch/queue` |
| Images and results (生圖與結果) | Progress, thumbnails, a large view, the arrow keys to move between images, details, comparison with the reference image, download, drawing again, and loading the settings into a new batch | `steps/images` | `batch/queue`, `clients` |
| Copying a batch | Copies a batch of any status with its settings, reference image, prompts and the settings of each prompt, but without its images. The UI then opens the base step of the copy | `components/BatchList.tsx` | `batch/queue` |
| Defaults for new batches | When the user submits a batch, the server remembers the image settings and the menus of its base. Every new batch starts with them | None | `batch/queue`, `store` |
| Deletion and clearing | The user deletes images and batches. With `clear_on_exit`, a normal exit clears all batches and images | `steps/images`, `components/BatchList.tsx` | `exit.rs`, `store/clearing.rs`, `batch/queue/deletion.rs` |

Qwen4 uses the reference image only to describe it. The server never sends it to ComfyUI. This rule and `lora_exclude_dirs` are safety limits. Do not loosen them. D13 and D14 in the spec give the reasons.

Not finished or not verified:

- The data should stay when the user logs off or shuts down Windows. Only unit tests cover this case.
- How to keep images for good is not decided. `clear_on_exit` is the current approach.
- Chat, novels and version control are not part of the first version. See section 9 of the spec.

Known limits:

- With about 6 open tabs, the browser runs out of connections and every operation hangs.
- When the server cannot read the file of a batch or an image, only its terminal says so. The UI does not.

Rules for changes:

- Tests must not start `cmd.exe`, PowerShell or another shell, because Microsoft Defender can take them for a trojan. Use `src/bin/fake-engine` when a test needs a child process.
- Before a test with the real engines, ask the user to close games and ComfyUI. Use only landscape prompts, and no LoRA of a person.
- Never write local paths, LoRA file names or the specifications of the computer into the repo.

## Requirements

Studio supports only Windows with an NVIDIA graphics card.

- The stable toolchain of Rust, and the C++ workload of Visual Studio Build Tools.
- Node.js and pnpm, to build the UI. `.node-version` in the repo root has the Node.js version.
- The Windows version of basalt, and a Qwen4 model for it.
- ComfyUI and a Z-Image model. The server starts ComfyUI without custom nodes and uses only built-in nodes.

To try only the UI, you need neither basalt, ComfyUI nor a model. See [Try the fake engines](#try-the-fake-engines).

## Install and configure

1. In the repo root, install the packages and build the UI:

   ```powershell
   pnpm install
   ```

   ```powershell
   pnpm -F studio build
   ```

2. In `packages/studio-server`, copy the config file. Git ignores `studio.toml`:

   ```powershell
   Copy-Item studio.example.toml studio.toml
   ```

3. In `studio.toml`, replace every example path with your own. The file explains most options. Set the folder options that you do not use to `[]`. These three are the easiest to get wrong:

   - `lora_exclude_dirs` needs at least one folder that exists. LoRAs in these folders and their subfolders do not appear in the UI, and no batch can use them.
   - The file names in `[[model_sets]]` must be the same as in the node menus of ComfyUI.
   - When the two stages of dual sampling use different `[[model_sets]]`, both sets need the same `text_encoder` and `vae`.

## Start and stop

Run this in `packages/studio-server`:

```powershell
cargo run --release
```

When the terminal shows `listening on http://127.0.0.1:4600`, open <http://127.0.0.1:4600> in a browser. If the config file is somewhere else, use `cargo run --release -- --config <path>`.

Press Ctrl+C to stop the server. The engine ends with it. When the server ends unexpectedly, Windows ends the engine too. After the next start, the UI shows an unfinished batch as interrupted (中斷), and the user can resume it there.

When `clear_on_exit` is `true`, ending the server with Ctrl+C or by closing the terminal window permanently deletes all batches, images and reference images. Only the LoRA menus, the prompt templates, the defaults for new batches and `logs/` stay. Download the images that you want to keep from the UI first. Closing the browser deletes nothing.

After an update of the code, run `pnpm -F studio build` and `cargo run --release` again.

The images, prompts and LoRA menus are in the `data` folder, which git does not track. [data/README.md](data/README.md) explains how to back them up and which git commands can delete them.

## Try the fake engines

The fake engines return fixed prompts and images. They do not use the GPU, and the memory thresholds do not apply. Do step 1 of [Install and configure](#install-and-configure) first. Then prepare a separate config file, so that test data does not mix with your own images.

1. In `packages/studio-server`, copy the config file. Git ignores `studio.fake.toml`:

   ```powershell
   Copy-Item studio.example.toml studio.fake.toml
   ```

2. Change `studio.fake.toml`:

   - Set `data_dir` to `'data/fake'`.
   - Set `lora_dirs` and `lora_exclude_dirs` to two folders that exist. They can be empty.
   - Set `wildcard_dirs` to `[]`.
   - Leave `[basalt]`, `[comfyui]` and `[[model_sets]]` as they are.

3. Build and start:

   ```powershell
   cargo build
   ```

   ```powershell
   cargo run -- --fake-engines --config studio.fake.toml
   ```

4. When the terminal shows `listening on http://127.0.0.1:4600`, open <http://127.0.0.1:4600> in a browser.

[Fake engines](API.md#fake-engines) in API.md lists the limits.

## Common refusals

### The server does not start

The terminal shows the reason.

| Message | What to do |
| --- | --- |
| `cannot read the config file` | Run the server in `packages/studio-server`, or name the config file with `--config` |
| `lora_exclude_dirs is missing or empty` | Name at least one folder that exists |
| `which has no index.html` | Run `pnpm -F studio build` |
| `cannot listen on 127.0.0.1:<port>` | Close the other server, or change `port` |
| `another Studio server already uses the data folder` | Close the other server, or change `data_dir` |
| `--fake-engines is only available in a debug build` | Remove `--release` |

### An engine does not start

The UI shows the reason in Chinese. When an engine fails after its start, 「引擎輸出」 shows its last 200 lines.

| Reason | What to do |
| --- | --- |
| Port 8080 or 8188 is in use | Close the program that the message names. Usually it is a basalt or ComfyUI that you started yourself. The server never ends other programs |
| The available RAM, commit or VRAM is below the start threshold | Close games and other programs that use memory. When commit is too low, a larger Windows page file also helps |
| The engine was not ready in time | Read the engine output, and check the path of the model |

### A batch is paused or interrupted

- When the available RAM or commit falls below the warning values, the batch pauses. It goes on by itself once the values have been back above them for 10 seconds.
- Below the critical values, the server ends the engine and the batch becomes interrupted. Close other programs before you resume it.
- `[thresholds]` in the config file has the values. Lower values make it more likely that the computer stops responding.

## Resource records after a crash

The server records the resources every 5 seconds and writes each record to the disk at once, so the last values survive a crash or a power failure. The files are in the `logs` folder of `data_dir`, one for each day, and stay for 30 days. With the default `data_dir`, this command shows the last 20 records of a day:

```powershell
Get-Content data\logs\resources-<yyyy-mm-dd>.jsonl -Tail 20 -Encoding UTF8
```

Each line is one JSON record with the time, the available RAM, commit and VRAM, the GPU load and temperature, the engine state and the running batch. Look at the last few records first:

- When the available RAM or commit keeps falling, the cause may be a lack of memory.
- When all values are normal, the cause may be outside of Studio. The shutdown records of Windows are in the Event Viewer under Windows Logs.

The same folder has the output of the last two starts of each engine.

## Development and tests

Run these after a change:

```powershell
cargo fmt --check
```

```powershell
cargo clippy --all-targets --locked -- -D warnings
```

```powershell
cargo test --locked
```

The tests do not use the GPU. `scripts/smoke.ps1` runs the whole flow with the real engines and switches between them 10 times. Close games and ComfyUI before you run it. Its batches and images stay in the `data_dir` of `studio.toml`. To keep them apart from your own data, name another config file with `-Config <path>`:

```powershell
powershell -File scripts\smoke.ps1
```
