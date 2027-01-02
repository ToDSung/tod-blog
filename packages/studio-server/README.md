# studio-server

在自己的電腦上以 basalt 產生提示詞、以 ComfyUI 生圖的 server，同時提供 Studio 介面。兩個引擎不會同時執行，server 會在需要時切換。

需求與設計見 [spec](../../specs/studio/spec.md)，HTTP API 見 [API.md](API.md)。

## 目前狀況

第一版的功能都已實作，真正的引擎也完整執行過。修改前先讀這一節，再依需要查 spec 的條目。

| 功能 | 行為 | 介面（`packages/studio`） | server（`src`） |
| --- | --- | --- | --- |
| 引擎 | basalt 與 ComfyUI 不同時執行，依批次自動切換，也可以手動啟動與停止 | `components` | `engine`、`process` |
| 資源保護 | 記憶體低於警戒值時暫停批次，低於危急值時結束引擎，並記錄到磁碟 | `components` | `monitor` |
| 基座 | 提示詞與範本、參考圖、動態提示詞、兩段採樣各自的 LoRA 與參數，以及產生後自動開始生圖的開關 | `steps/settings` | `template`、`batch` |
| LoRA 選單庫 | 多個選單，可以全部套用或隨機抽選，排除的資料夾不會出現 | `app/loras` | `lora` |
| 提示詞與設定 | 逐則修改、刪除、重新產生或新增，每一組可以跟隨基座或有獨立的生圖設定，確認後才生圖。畫完後可以調整設定，在同一個批次再畫 | `steps/confirm` | `batch/queue` |
| 生圖與結果 | 進度、縮圖、放大、以左右鍵切換、詳細資料、和參考圖並排、下載、重畫、載回設定 | `steps/images` | `batch/queue`、`clients` |
| 複製批次 | 複製任何狀態的批次，包含設定、參考圖、提示詞清單與各組的設定，不含圖片。複製後開啟複本的基座步驟 | `components/BatchList.tsx` | `batch/queue` |
| 新批次的預設值 | 把批次的生圖設定與套用的選單存成預設值，之後新增的批次都使用它 | `steps/settings` | `batch/queue`、`store` |
| 刪除與清除 | 刪除圖片與批次；`clear_on_exit` 在正常關閉時清除全部批次與圖片 | `steps/images`、`components/BatchList.tsx` | `exit.rs`、`store/clearing.rs`、`batch/queue/deletion.rs` |

參考圖只用來讓 Qwen4 描述畫面，不會送進生圖。這一點與 `lora_exclude_dirs` 是安全限制，不可以放寬，理由見 spec 的 D13 與 D14。

還沒完成或沒有驗證的部分：

- spec 第 8 節的驗收標準，在加入刪除功能與合併步驟之後，沒有逐條重跑。
- `.github/workflows/ci.yml` 的 Studio 檢查沒有在 GitHub 上執行過。
- 登出或關機時應該保留資料，這個情況只有單元測試。
- 圖片的永久保存方式還沒決定，`clear_on_exit` 是目前的做法。
- 聊天、小說與版本控制不在第一版，見 spec 第 9 節。

已知限制：

- 同時開啟約 6 個分頁時，瀏覽器的連線數會用完，操作會停住。
- 無法讀取的批次或圖片檔案只記錄在 server 的終端機，介面不會提示。

修改時要遵守：

- 測試不可以啟動 `cmd.exe`、PowerShell 或其他 shell，因為 Microsoft Defender 可能判定為木馬。需要子行程時使用 `src/bin/fake-engine`。
- 使用真正引擎的測試要先請使用者關閉遊戲與 ComfyUI，並且只用風景提示詞，不套用人物 LoRA。
- 本機路徑、LoRA 檔名與電腦規格不可以寫進 repo。

## 需要的軟體

只支援 Windows 與 NVIDIA 顯示卡。

- Rust 的 stable 工具鏈，以及 Visual Studio Build Tools 的 C++ 工作負載。
- Node.js 與 pnpm，用來建置介面。Node.js 的版本見 repo 根目錄的 `.node-version`。
- basalt 的 Windows 版，以及它的 Qwen4 模型。
- ComfyUI 與 Z-Image 的模型。server 啟動 ComfyUI 時停用全部 custom node，只使用內建節點。

只想試用介面時，不需要 basalt、ComfyUI 與模型，見[試用假的引擎](#試用假的引擎)。

## 安裝與設定

1. 在 repo 根目錄安裝套件並建置介面：

   ```powershell
   pnpm install
   ```

   ```powershell
   pnpm -F studio build
   ```

2. 在 `packages/studio-server` 複製設定檔。git 會忽略 `studio.toml`：

   ```powershell
   Copy-Item studio.example.toml studio.toml
   ```

3. 修改 `studio.toml`，把每個範例路徑換成自己的路徑，多數選項的說明都在檔案裡。不使用的資料夾選項改成 `[]`。下列三項最容易設定錯誤：

   - `lora_exclude_dirs` 必須至少有一個存在的資料夾。這些資料夾和子資料夾裡的 LoRA 不會出現在介面，也無法使用。
   - `[[model_sets]]` 的檔名必須和 ComfyUI 節點選單顯示的相同。
   - 雙採樣的兩段使用不同的 `[[model_sets]]` 時，兩組的 `text_encoder` 與 `vae` 必須相同。

## 啟動與停止

在 `packages/studio-server` 執行：

```powershell
cargo run --release
```

看到 `listening on http://127.0.0.1:4600` 後，以瀏覽器開啟 <http://127.0.0.1:4600>。設定檔在其他位置時，使用 `cargo run --release -- --config <path>`。

按 Ctrl+C 停止 server，引擎也會一起結束。server 意外結束時，Windows 同樣會結束引擎。尚未完成的批次在下次啟動後顯示為「中斷」，可以從介面繼續。

`clear_on_exit` 是 `true` 時，以 Ctrl+C 或關閉終端機視窗結束 server，會永久刪除全部的批次、圖片與參考圖，只保留 LoRA 選單、提示詞範本與新批次的預設值。要留下的圖片先從介面下載。關閉瀏覽器不會清除。

更新程式碼後，重新執行 `pnpm -F studio build` 與 `cargo run --release`。

圖片、提示詞與 LoRA 選單存在 `data` 資料夾，git 不會追蹤。備份方式與可能刪除資料的 git 指令見 [data/README.md](data/README.md)。

## 試用假的引擎

假的引擎會回傳固定的提示詞與圖片，不使用 GPU，也不受記憶體門檻限制。先完成「安裝與設定」的步驟 1，再另外準備一份設定檔，避免測試資料和自己的圖片混在一起。

1. 在 `packages/studio-server` 複製設定檔。git 會忽略 `studio.fake.toml`：

   ```powershell
   Copy-Item studio.example.toml studio.fake.toml
   ```

2. 修改 `studio.fake.toml`：

   - `data_dir` 設成 `'data/fake'`。
   - `lora_dirs` 與 `lora_exclude_dirs` 設成兩個存在的資料夾，可以是空的。
   - `wildcard_dirs` 設成 `[]`。
   - `[basalt]`、`[comfyui]` 與 `[[model_sets]]` 不需要修改。

3. 建置並啟動：

   ```powershell
   cargo build
   ```

   ```powershell
   cargo run -- --fake-engines --config studio.fake.toml
   ```

4. 看到 `listening on http://127.0.0.1:4600` 後，以瀏覽器開啟 <http://127.0.0.1:4600>。

限制見 API.md 的[假的引擎](API.md#假的引擎)。

## 常見的拒絕原因

### server 無法啟動

原因顯示在終端機。

| 訊息 | 處理方式 |
| --- | --- |
| `cannot read the config file` | 在 `packages/studio-server` 執行，或以 `--config` 指定設定檔 |
| `lora_exclude_dirs is missing or empty` | 至少指定一個存在的資料夾 |
| `which has no index.html` | 執行 `pnpm -F studio build` |
| `cannot listen on 127.0.0.1:<port>` | 關閉另一個 server，或修改 `port` |
| `another Studio server already uses the data folder` | 關閉另一個 server，或修改 `data_dir` |
| `--fake-engines is only available in a debug build` | 移除 `--release` |

### 引擎無法啟動

原因顯示在介面。引擎啟動後失敗時，可以按「引擎輸出」查看最後 200 行。

| 訊息 | 處理方式 |
| --- | --- |
| port 8080 或 8188 已被使用 | 關閉訊息裡的程式，通常是自己開啟的 basalt 或 ComfyUI。server 不會結束其他程式 |
| 可用 RAM、commit 或 VRAM 低於啟動門檻 | 關閉遊戲與其他占用記憶體的程式。commit 不足時，也可以加大 Windows 的分頁檔 |
| 引擎在時限內沒有就緒 | 查看引擎輸出，確認模型的路徑 |

### 批次暫停或中斷

- 可用 RAM 或 commit 低於警戒值時，批次會暫停，回升 10 秒後自動繼續。
- 低於危急值時，server 會結束引擎，批次變成「中斷」。關閉其他程式後再繼續批次。
- 門檻在設定檔的 `[thresholds]`。調低門檻會提高電腦失去回應的機會。

## 異常關機後的資源紀錄

server 每 5 秒記錄一次資源，並立即寫入磁碟，所以當機或斷電後仍能看到最後的數值。檔案在 `data_dir` 的 `logs` 資料夾，每天一個，保留 30 天。`data_dir` 是預設值時，以這個指令查看某一天的最後 20 筆：

```powershell
Get-Content data\logs\resources-<yyyy-mm-dd>.jsonl -Tail 20 -Encoding UTF8
```

每一行是一筆 JSON，包含時間、可用 RAM、commit 與 VRAM、GPU 使用率與溫度、引擎狀態，以及執行中的批次。先看最後幾筆：

- 可用 RAM 或 commit 持續下降時，原因可能是記憶體不足。
- 數值都正常時，原因可能在 Studio 以外。事件檢視器的「Windows 紀錄」有系統的關機紀錄。

同一個資料夾也有引擎最近兩次啟動的輸出。

## 開發與測試

修改後執行：

```powershell
cargo fmt --check
```

```powershell
cargo clippy --all-targets --locked -- -D warnings
```

```powershell
cargo test --locked
```

測試不使用 GPU。`scripts/smoke.ps1` 以真正的引擎執行整個流程並切換引擎 10 次，執行前先關閉遊戲與 ComfyUI。產生的批次與圖片會留在 `studio.toml` 的 `data_dir`；要和自己的資料分開時，以 `-Config <path>` 指定另一份設定檔：

```powershell
powershell -File scripts\smoke.ps1
```
