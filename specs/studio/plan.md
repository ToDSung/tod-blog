# 執行計畫: Studio

對應 spec：[spec.md](spec.md)。任務裡的 D、FR、NFR、AC 與 Q 都指 spec 的編號。

## 執行紀律

每個任務都適用：

- 每個 Phase 開一個 PR。前一個 Phase 的審查通過並合併後，才開始下一個 Phase。例外是 3.1 到 3.5：它們使用假資料，不等 Phase 0 到 Phase 2。
- commit 與 push 依 AGENTS.md，由 owner 決定時機。subagent 不做 commit。
- 平行的任務各自使用獨立的 worktree，每個任務只改自己「檔案範圍」內的檔案。需要改到範圍外的檔案時，先回報。
- 改到 Rust 的任務，結束時 AC-1、AC-2、AC-3 都通過。改到 JS 或 TS 的任務，結束時 AC-4 通過。
- AC-6 到 AC-36 與 AC-41 到 AC-53 的測試以編號命名，格式依 spec 第 8 節。任務完成時，它負責的編號都出現在 `cargo test -- --list` 的輸出。
- 測試不讀取本機的模型與 LoRA 資料夾，一律在暫存資料夾建立假檔案。
- 測試不啟動 `cmd.exe`、PowerShell 或其他 shell，需要子行程時使用 `fake-engine`。測試程式啟動 shell 時，Microsoft Defender 可能判定為木馬並跳出警告。不為了測試加入 Defender 的排除項目。
- 使用 GPU 的任務是 0.2、0.3、0.4、1.5 與 4.1，一次只執行一個。執行前先請 owner 關閉遊戲與其他使用 GPU 的程式。
- 使用 GPU 的任務一律用風景提示詞測試，不套用人物 LoRA。
- 實作時發現 spec 與事實不符，先更新 spec，再調整任務。
- 每個 Phase 的最後一列是審查，由新的 context 執行，只拿驗收標準與產出位置。

## Phase 0：環境與可行性

依序執行。0.2 與 0.3 需要 GPU，可以延後到 1.1 之後，因為 1.1 不使用它們的結果。1.2 以後的任務要等 0.R 通過。這個 Phase 只寫暫時的腳本，不進版控，結果寫回 spec。0.2 與 0.3 的輸出存進 scratchpad，保留到 0.R 完成。0.2 沒有通過時停止，先與 owner 討論，因為 D10 會影響後面的設計。

| 編號 | 任務 | 檔案範圍 | 驗收 |
| --- | --- | --- | --- |
| 0.1 | 安裝 Rust 的 stable 工具鏈與 Visual Studio Build Tools 的 C++ 工作負載。安裝前取得 owner 同意，需要系統管理員權限的步驟由 owner 執行 | 無 | 1. `cargo --version` 結束碼為 0。2. 在暫存資料夾執行 `cargo new probe`，再執行 `cargo run`，輸出 `Hello, world!` |
| 0.2 | 驗證 D10：以 `--disable-all-custom-nodes` 啟動 ComfyUI，用內建節點組成 Z-Image 的 workflow，經 API 畫一張圖。內容包含兩個串接的 `LoraLoaderModelOnly`，使用非人物的 LoRA | specs/studio/spec.md | 1. 得到一張 768 乘 960 的 PNG。2. ComfyUI 的輸出沒有錯誤。3. 結論寫進 D10 |
| 0.3 | 驗證 D7 與 D8：以只列出 Qwen4 的設定檔啟動 basalt v0.7.3，產生一則提示詞，再描述一張風景圖片 | specs/studio/spec.md | 1. `/health` 回傳 `"loaded": true`。2. 兩個請求都回 200，內容不含推理過程。3. 載入時間、剩餘 VRAM 與最低剩餘 RAM 記在 repo 以外（NFR-5）。與 FR-6 的門檻衝突時，更新 spec 的門檻 |
| 0.R | 審查 0.1 到 0.3 | 唯讀 | 1. D10 的結論與更新過的門檻，都能在 0.2 與 0.3 的輸出找到依據。2. spec 符合 NFR-5 |
| 0.4 | 驗證 D23：以內建節點組成雙採樣的 workflow，兩段使用不同的主模型與非人物的 LoRA，連續畫兩張圖。可以在 0.R 之後執行，但要在 2.4 之前完成 | specs/studio/spec.md | 1. 得到兩張 1536 乘 1920 的 PNG，ComfyUI 的輸出沒有錯誤。2. 每張圖的時間、最低剩餘 RAM 與 commit 記在 repo 以外（NFR-5）。低於 FR-6 的警戒值時，更新門檻，或改成整批先畫完第一段再畫第二段。3. 依結果在 FR-10.2 寫下最後圖片尺寸的上限 |

## Phase 1：server 與引擎管理

1.1 最先執行，可以在 0.2 之前完成。1.2 與 1.3 可以同時進行，1.4 要等這兩項完成。這個 Phase 結束時，owner 可以用 HTTP 請求啟動、停止與切換兩個引擎，還沒有介面。

| 編號 | 任務 | 檔案範圍 | 驗收 |
| --- | --- | --- | --- |
| 1.1 | 建立 crate。內容包含讀取與檢查 `studio.toml`（FR-5.12）、只監聽本機位址與來源檢查（D16、NFR-1）、執行紀錄，以及 spec 第 4 節的所有相依套件。建立 `src/lib.rs`，以 `pub mod` 列出後續任務的空模組，並定義 LoRA 套用結果的共用型別，讓平行的任務不必同時修改 `Cargo.toml` 與 `lib.rs`。設定 `default-run`，並先定義 `--print-resources` 與 `--fake-engines` 兩個參數。CI 新增 `windows-latest` 的 job，執行 AC-1 到 AC-3。`.gitignore` 加上 `target/` 與 `studio.toml` | packages/studio-server、.github/workflows/ci.yml、.gitignore | 1. AC-30、AC-32。2. `studio.example.toml` 不含本機路徑（NFR-5）。3. 分支 push 後 CI 全綠，log 裡有 Windows 的 job |
| 1.2 | 行程管理：在 Job Object 裡建立行程、結束行程樹、查詢行程數（D5）。另寫測試用的 `fake-engine` 執行檔，可以指定 port、產生多層子行程、延遲就緒、自行結束、拒絕健康檢查，以及就緒後改為回報 `"loaded": false` | packages/studio-server/src/process、packages/studio-server/src/bin/fake-engine | AC-9、AC-10 |
| 1.3 | 資源監控：每秒讀取 RAM、commit、VRAM、GPU 使用率與溫度（FR-6.1），每 5 秒寫入紀錄檔並清除 30 天以前的檔案（FR-6.2）。這是第一個寫入 `data_dir` 的任務，所以同時完成 D15：`data_dir` 的預設值與相對路徑、自動建立的 `.gitignore`、root 的忽略規則，以及 `data/README.md`。讀取功能以 trait 隔開（NFR-4）。引擎狀態與執行中的批次由外部傳入，這個任務先使用固定值 | packages/studio-server/src/monitor、packages/studio-server/src/store、packages/studio-server/src/main.rs、packages/studio-server/src/config.rs、packages/studio-server/studio.example.toml、packages/studio-server/data/README.md、.gitignore | 1. AC-16、AC-47。2. 在 `data/images/` 放一個檔案後，`git status --short -uall` 只列出 `data/README.md` 的變更，不列出該檔案。3. 在本機執行 `cargo run -- --print-resources`，VRAM 總量與 `nvidia-smi` 的輸出相同 |
| 1.4 | 引擎狀態：spec 第 5 節的停止、啟動與執行中檢查，啟動前檢查（FR-1.4、FR-1.5），兩個引擎的設定檔與啟動參數（D8、D10、FR-7.6），只結束自己啟動的行程（FR-1.6），引擎輸出寫入檔案（FR-1.7），API key 的產生與刪除（NFR-2），隨機 port（D17），危急值保護（FR-6.4）。提供啟動、停止、重試與查詢狀態的 API，並把引擎狀態接到資源紀錄。FR-1.4 檢查的 port 可以由測試指定，避免平行的測試或已開啟的 ComfyUI 互相影響 | packages/studio-server/src/engine、packages/studio-server/src/api、packages/studio-server/src/monitor、packages/studio-server/src/main.rs、packages/studio-server/src/config.rs、packages/studio-server/studio.example.toml | 1. AC-6、AC-7、AC-8、AC-11、AC-12、AC-33。2. AC-15 與 AC-52 的引擎部分。3. 測試檢查 ComfyUI 的啟動參數含有 `--disable-all-custom-nodes`、`--disable-metadata` 與 `data_dir` 之內的輸出資料夾，basalt 的設定檔符合 D8 |
| 1.5 | 寫 `smoke.ps1` 的切換測試，並在本機執行 | packages/studio-server/scripts/smoke.ps1 | AC-39 |
| 1.R | 審查 Phase 1 | 唯讀，暫時的破壞要還原 | 1. 重跑上面全部 AC 並附輸出。2. 分別移除「加入 Job」「等待行程數變成 0」與「檢查 port 8188」三段程式，對應的測試每次都失敗 |

## Phase 2：批次與生圖

2.1、2.2、2.3 可以同時進行，都不需要引擎。2.4 要使用 2.3 的資料格式，2.5 要等前四項完成。2.1、2.2 與 2.5 先以函式的回傳值驗收拒絕的情況，HTTP 狀態碼與回應內容由 2.6 驗收。

2.2 是沒有系統呼叫的純函式，適合 owner 練習 Rust。owner 想自己寫時，agent 只先寫好 AC-17 到 AC-21 的測試，並在完成後審查。

| 編號 | 任務 | 檔案範圍 | 驗收 |
| --- | --- | --- | --- |
| 2.1 | LoRA：掃描與路徑檢查（D14、FR-5.3、FR-5.4、FR-5.10），選單的儲存與修改（FR-5.1、FR-5.2），套用順序與抽選（FR-5.5 到 FR-5.9） | packages/studio-server/src/lora | 1. AC-22 到 AC-28。2. 測試儲存選單後重新載入，內容相同 |
| 2.2 | 動態提示詞：解析、展開、wildcard 與錯誤位置（FR-4.1、FR-4.2、FR-4.4、FR-4.6） | packages/studio-server/src/template | AC-17 到 AC-21 |
| 2.3 | 資料存取：不留下不完整檔案的寫入方式（NFR-3），提示詞範本（FR-2.1），提示詞文字檔（FR-2.4、FR-2.5），參考圖，以及帶有 `version` 的批次與圖片紀錄（FR-8.1 到 FR-8.3、FR-10.6）。批次的格式包含名稱、編輯中的設定、套用的選單，以及開始生圖時存下的選單內容（FR-9.1、FR-9.2、FR-9.5） | packages/studio-server/src/store | 1. 測試在改名之前中斷寫入，原本的檔案內容不變。2. `prompt_file_dirs` 以外的路徑被拒絕。3. 圖片移動之前中斷時，該筆紀錄顯示為未完成 |
| 2.4 | 引擎的 client：向 basalt 要求提示詞與圖片描述，並關閉 thinking（FR-2.6、FR-3.1、FR-3.2）；依模型組合產生 workflow，送到 ComfyUI，取得進度與結果（FR-7.1 到 FR-7.4）。Z-Image 的 workflow 依序使用 `UNETLoader`、`CLIPLoader`（`type` 是 `qwen_image`）、`VAELoader`、每個 LoRA 各一個 `LoraLoaderModelOnly`、兩個 `CLIPTextEncode`、`EmptyLatentImage`、`KSampler`、`VAEDecode` 與 `SaveImage`。雙採樣在 `KSampler` 之後加上 `LatentUpscaleBy`、第二組 `UNETLoader` 與 LoRA，以及第二個 `KSampler`（FR-10）。取樣進度要經 ComfyUI 的 WebSocket 取得，所以這個任務另外加入一個 WebSocket client 套件，並寫進 spec 第 4 節。`fake-engine` 加上產生提示詞、送出 workflow、回報進度與取得圖片的回應 | packages/studio-server/src/clients、packages/studio-server/src/bin/fake-engine、packages/studio-server/src/config.rs、packages/studio-server/studio.example.toml、packages/studio-server/Cargo.toml、packages/studio-server/Cargo.lock、specs/studio/spec.md | 1. AC-31。2. 測試檢查送給 basalt 的請求含有關閉 thinking 的欄位，而且系統提示詞空白時使用內建的系統提示詞。3. 測試檢查 workflow 的 LoRA 順序與權重和輸入相同 |
| 2.5 | 批次佇列：spec 第 5 節的批次狀態，自動切換引擎（FR-1.2、FR-1.3），兩種提示詞模式與展開時機（FR-2.2、FR-2.3、FR-4.3），警戒值暫停（FR-6.3），中斷、取消與重新啟動（FR-6.5、FR-7.5、FR-7.7），送出前的 LoRA 檢查（FR-5.11），重畫與載回設定（FR-8.5、FR-8.6、FR-9.7、FR-9.8），批次的新增、改名、修改與刪除（FR-9.1 到 FR-9.6）。切換引擎的 API 改為先檢查批次，並把執行中的批次接到資源紀錄 | packages/studio-server/src/batch、packages/studio-server/src/api、packages/studio-server/src/monitor、packages/studio-server/src/main.rs | 1. AC-13、AC-14、AC-15、AC-29、AC-34、AC-35、AC-36、AC-41、AC-42、AC-43、AC-44、AC-45、AC-46、AC-48、AC-49、AC-50、AC-51、AC-52、AC-53。2. 測試以「由 Qwen4 產生」模式執行 4 則提示詞，兩個假引擎各啟動一次。3. 測試在生圖途中手動切換引擎，請求被拒絕，回應指出該批次。4. 測試引擎沒有通過啟動前檢查時，批次是中斷；使用者停止引擎時，排隊的批次也都是中斷。5. 測試資源紀錄含有引擎狀態與執行中的批次。6. 測試載回設定建立的批次符合 FR-9.8 |
| 2.6 | HTTP API 與 SSE：提供介面需要的全部操作，包含動態提示詞預覽（FR-4.5）。資料格式以 `packages/studio/api/types.ts` 的型別為起點，欄位使用 camelCase。以 `API.md` 記錄每個端點的請求與回應範例。加入 `--fake-engines` 參數，以 `fake-engine` 代替真正的引擎，只在 debug build 提供 | packages/studio-server/src/api、packages/studio-server/API.md、packages/studio-server/src/main.rs | 1. AC-21、AC-27、AC-28、AC-29、AC-43、AC-50、AC-51、AC-53 以 HTTP 請求測試，並重跑 AC-33。2. 測試把 `API.md` 的每個 JSON 範例解析成對應的型別，全部成功。3. 以 `--fake-engines` 啟動後，用 curl 建立批次、確認提示詞並取得完成的圖片。4. release build 使用 `--fake-engines` 時，結束碼不是 0 |
| 2.R | 審查 Phase 2 | 唯讀，暫時的破壞要還原 | 1. 重跑上面全部 AC 並附輸出。2. 分別移除重畫、載回設定與繼續批次前的 LoRA 檢查，AC-29 每次都失敗。3. 把 `lora_exclude_dirs` 的比對改成只比對字串，AC-28 失敗 |

## Phase 3：介面

3.1 到 3.5 以瀏覽器裡的假資料開發，不需要 server，也不需要 GPU，所以可以在 1.1 之後就開始。3.1 最先執行，完成後由 owner 確認版面，再開始 3.2 到 3.5，這四項可以同時進行。3.6 把假資料換成真正的 server，要等 2.R、3.2 到 3.5 與 3.7 都完成。

版面依 spec 第 5 節的「介面版面」，只做深色模式（D22）。3.2 到 3.5 只使用 packages/ui 與 `packages/studio/components` 已有的元件，不自行製作共用元件。`packages/studio` 的 `api`、`state`、`lib` 與 `components` 由四項任務共用，3.2 到 3.5 不修改它們。需要修改，或發現缺少元件時，先回報，再由主線安排依序處理。

| 編號 | 任務 | 檔案範圍 | 驗收 |
| --- | --- | --- | --- |
| 3.1 | 建立介面的骨架，細項見表格下方的「任務 3.1 的內容」 | packages/studio、packages/ui、tsconfig.base.json、eslint.config.mjs、pnpm-lock.yaml、.github/workflows/ci.yml、.gitignore | 1. AC-5、AC-40。2. 啟動與停止引擎後，畫面顯示的引擎狀態跟著改變。3. `pnpm -F @tod-workspace/ui test` 結束碼為 0。4. 測試每一種批次狀態開啟的步驟與停用的步驟符合 spec。5. 測試修改設定後立即送出，儲存請求完成後才送出批次；儲存失敗時不送出。6. 直接開啟並重新整理 `/` 與 `/loras`，都回到同一個畫面、批次與步驟。7. 瀏覽器設定成淺色時，頁面與 toast 仍是深色。8. 建置後 `git status --short` 不含 `packages/studio/out` 與 `packages/studio/next-env.d.ts`。9. owner 確認版面 |
| 3.2 | 設定步驟的提示詞：兩種模式、兩種提示詞與範本、文字檔、參考圖、則數、動態提示詞開關與預覽，以及送出（FR-2.1、FR-2.2、FR-2.4、FR-3、FR-4、FR-9.4） | packages/studio/steps/settings/prompts | 測試包含：1. 動態提示詞預設關閉。2. 語法錯誤時顯示位置，並且不能送出。3. 「直接使用」模式的主要按鈕是「開始生圖」，步驟列停用確認提示詞。4. 待確認的批次重新產生整批，或改用「直接使用」模式送出前，都出現確認，取消時清單保留。5. 批次不能修改設定時，欄位停用，也沒有送出按鈕。6. 上傳參考圖或載入文字檔期間不能送出 |
| 3.3 | LoRA 選單庫，以及設定步驟的選單清單：選單的新增、改名、複製、排序與刪除，項目的搜尋、多選加入、開關與權重，抽選設定，重新掃描，選擇批次套用的選單，以及設定步驟的選單卡片（FR-5.1 到 FR-5.7、FR-5.9、FR-9.6） | packages/studio/app/loras、packages/studio/steps/settings/menus | 測試包含：1. 新增選單並加入兩個 LoRA 後，送出的儲存請求含有這兩個項目。2. 抽選數量預設為 0。3. 刪除前出現確認，取消時選單保留。4. 缺少檔案的項目有標示。5. 批次不能修改設定時，選單庫不顯示套用開關，選單卡片不能操作。6. 沒有任何批次時，仍可以管理選單 |
| 3.4 | 設定步驟的生圖參數、確認提示詞步驟與生圖步驟：模型組合與參數，提示詞清單的修改、刪除、重新產生、新增與確認，LoRA 抽選的 seed，進度、取消與中斷後繼續（FR-2.3、FR-5.8、FR-6.5、FR-7） | packages/studio/steps/settings/parameters、packages/studio/steps/confirm、packages/studio/steps/generate | 測試包含：1. 預設值與 FR-7.3 相同。2. CFG 為 1 時出現負面提示詞的說明。3. 修改與刪除提示詞後，送出的清單與畫面相同。4. 中斷的批次在確認提示詞與生圖兩個步驟，都出現「繼續批次」與「取消批次」。5. 按鈕旁的總張數等於則數乘以每則張數。6. 批次不能修改設定時，參數欄位停用。7. 切換模型組合後，參數改成該組合的預設值 |
| 3.5 | 結果步驟：縮圖、紀錄、重畫與載回設定（FR-8.3 到 FR-8.6、FR-9.7、FR-9.8） | packages/studio/steps/result | 測試包含：1. 顯示紀錄裡實際套用的 LoRA 與權重。2. 載回設定後開啟新批次的設定步驟。3. 未完成的紀錄有標示。4. 原批次的選單已刪除時，列出選單名稱 |
| 3.7 | 雙採樣的介面，在 3.5 之後、3.6 之前執行：設定步驟的開關、第二段的參數與選單，生圖步驟顯示目前在第幾段，結果步驟顯示兩段的紀錄（FR-10）。這個任務可以修改共用的資料夾 | packages/studio | 測試包含：1. 新批次預設開啟，第二段是另一個可以搭配的模型組合；沒有可以搭配的組合時預設關閉，並說明原因。關閉時保留第二段的值，但生圖與紀錄都不使用。2. 兩段可以套用不同的選單，也可以套用同一份。3. 第二段的模型組合只列出可以搭配的項目。4. 開始生圖前，兩段的選單都先完成儲存。5. 載回設定後，兩段的值都和紀錄相同。6. 批次不能修改設定時，第二段的欄位停用。7. 第一段換成不能搭配的組合時，第二段改用可以搭配的組合，或關閉雙採樣，並告知使用者。8. 最後的尺寸超過 FR-10.2 的上限時，介面說明原因，設定與確認提示詞兩個步驟都不能送出 |
| 3.6 | 把介面接上 server：以 HTTP 與 SSE 實作 `StudioClient`，取代假的 client。假的 client 與假資料移到 `packages/studio/test`，只有測試使用。型別與 `API.md` 不同時，以 `API.md` 為準修改介面。server 提供匯出的靜態檔（D18），資料夾由設定檔的 `ui_dir` 指定 | packages/studio、packages/studio-server/src/api、packages/studio-server/src/config.rs、packages/studio-server/src/main.rs、packages/studio-server/studio.example.toml | 1. AC-1 到 AC-5 與 AC-40。2. 以 `--fake-engines` 啟動 server 並開啟 `http://127.0.0.1:4600`，引擎狀態隨著啟動與停止改變。3. 直接開啟並重新整理 `/` 與 `/loras`，都回傳 200。4. server 停止後，介面顯示連線中斷，保留最後的資料與還沒儲存的修改；重新啟動後自動恢復。修改後立刻重新整理頁面，修改不會遺失。5. `packages/studio/test` 以外的程式與 `out` 不含假資料 |
| 3.R | 審查 Phase 3 | 唯讀 | 1. 重跑 AC-4、AC-5、AC-40 並附輸出。2. 以 `--fake-engines` 在瀏覽器走完「新增批次、產生提示詞、修改、選 LoRA、生圖、重畫」，每個步驟與 LoRA 選單庫各附一張深色截圖。另外確認重新整理後仍在同一個批次與步驟，LoRA 選單仍存在，以及載回設定後的值符合 FR-9.8。3. 截圖依 typography.md 與 NFR-6 逐項檢查，視窗是 1440 乘 900。4. `pnpm -F tod-blog build` 的 out 不含 Studio 的頁面 |

### 任務 3.1 的內容

1. 建立 `packages/studio`：Next.js 靜態匯出、packages/ui 接線、固定深色與測試環境。以 `StudioClient` 介面定義 3.1 到 3.5 需要的全部資料與操作，並以瀏覽器記憶體裡的假資料實作。所有寫入操作都在資料反映結果後才完成。假的 client 會改變引擎狀態，也會推進送出的批次。
2. 建立兩個畫面共用的頂端列：畫面切換、引擎狀態與操作、資源數值、警告，以及最後 200 行輸出（FR-1.1、FR-1.7、FR-6.1、FR-6.3）。測試包含暫停超過 60 秒時出現「停止引擎」與「仍要繼續」。
3. 建立批次畫面的骨架：批次清單、新增、改名與刪除（FR-9.1、FR-9.2），步驟列，以及以查詢參數選擇批次與步驟（D21）。設定步驟切成提示詞、選單與參數三個區塊，其他步驟各一個區塊，內容先以假資料顯示，由 3.2 到 3.5 各自取代。還沒有功能的按鈕，按下時顯示尚未完成的訊息。
4. 建立 LoRA 選單庫的骨架，以假資料顯示左右兩欄。切換畫面時保留網址的批次參數，並提供回到批次的按鈕。
5. 提供讀取與儲存批次的共用 hook。3.2 到 3.5 都經由它修改批次的設定與提示詞清單，它負責自動儲存，並在送出前先完成儲存（FR-9.2）。LoRA 選單另有一個共用 hook，設定步驟的卡片與選單庫都經由它讀寫選單。
6. 在 packages/ui 補上 ToggleGroup、Stepper 與 FileUpload 三個元件。每個元件依 ui-conventions.md 附測試與 story，並執行 `ui-component-review`。
7. 在 `packages/studio/components` 建立只有 Studio 使用的共用元件：縮圖格、資源數值列與數字欄位。縮圖格支援直向、橫向與正方形的圖片，假資料至少各有一個批次。
8. CI 加入 AC-5 與 AC-40。

版面與操作感由 owner 在 3.R 之後驗收（NFR-6）。

## Phase 4：整合與收尾

依序執行。

| 編號 | 任務 | 檔案範圍 | 驗收 |
| --- | --- | --- | --- |
| 4.1 | 補完 `smoke.ps1`，以真正的引擎執行整個流程。依 FR-6 的紀錄調整門檻，結果寫回 spec | packages/studio-server/scripts/smoke.ps1、packages/studio-server/studio.example.toml、specs/studio/spec.md | AC-37、AC-38、AC-39 |
| 4.2 | 文件：`packages/studio-server/README.md` 寫安裝、設定、啟動、常見的拒絕原因，以及異常關機後如何查看資源紀錄。AGENTS.md 加上兩個 package 的檢查指令。backend-roadmap.md 的狀態改成現況 | packages/studio-server/README.md、AGENTS.md、.agents/docs/backend-roadmap.md | 新的 context 只依 README，在另一個 clone 以 `--fake-engines` 啟動 server 並開啟介面 |
| 4.3 | owner 實際使用，完成至少一個 10 張以上的批次。這一步由 owner 執行 | 無 | owner 確認。發現的問題各自列成任務，處理完才進行 5.R |

## Phase 5：試用後的調整

4.3 的第一次試用提出的修改。依序執行。

| 編號 | 任務 | 檔案範圍 | 驗收 |
| --- | --- | --- | --- |
| 5.1 | server：刪除圖片，擴大可以刪除的批次狀態，讀取參考圖，重畫與載回設定保留參考圖，以及 `clear_on_exit`（FR-3.3、FR-8.7、FR-9.9、FR-9.10） | packages/studio-server | AC-54 到 AC-61。`API.md` 列出新的端點與欄位 |
| 5.2 | 介面：合併生圖與結果，以 Dialog 放大與下載圖片，顯示參考圖並可以並排比較，刪除圖片與批次，說明關閉時會清除（第 5 節的「介面版面」、FR-3.3、FR-8.4、FR-8.7、FR-9.9、FR-9.10） | packages/studio | 測試包含：1. 生圖途中自動顯示最新的圖片，選取後維持該張。2. 批次完成時留在同一個步驟。3. 刪除前出現確認，取消時保留。4. 刪除最後一張後，批次仍可以開啟。5. 沒有參考圖時不顯示並排的切換。另外以 `--fake-engines` 在瀏覽器走完這些操作，附 1440 乘 900 的深色截圖 |
| 5.3 | 代入 owner 現有 workflow 的模型名稱與 LoRA 選單。只修改本機的 `studio.toml` 與 `data_dir`，不進版控 | 無 | 介面列出模型組合與選單，排除的 LoRA 不在其中 |
| 5.4 | owner 再次試用 | 無 | owner 確認 |
| 5.R | 最後審查，並更新 spec 的狀態行 | specs/studio | AC-1 到 AC-61 逐條附輸出 |

## 里程碑與依賴

```text
0.1 工具鏈 ─> 0.2 ComfyUI 實測 ─> 0.3 Qwen4 實測 ─> 0.R
                                                     │
   ┌─────────────────────────────────────────────────┘
   └─> 1.1 crate ─┬─> 1.2 行程 ─┬─> 1.4 引擎狀態 ─> 1.5 實機切換 ─> 1.R
                  └─> 1.3 資源 ─┘                                   │
   ┌────────────────────────────────────────────────────────────────┘
   ├─> 2.1 LoRA ───────────────┐
   ├─> 2.2 動態提示詞 ─────────┼─> 2.5 批次 ─> 2.6 API ─> 2.R ─────────────┐
   └─> 2.3 資料 ─> 2.4 client ─┘                                            │
                                                                            │
1.1 ─> 3.1 版面 ─> owner 確認 ─┬─> 3.2 提示詞 ───────┐                      │
                               ├─> 3.3 LoRA ─────────┤                      │
                               ├─> 3.4 參數到生圖 ───┤                      │
                               └─> 3.5 結果 ─────────┴─> 3.7 雙採樣 ─> 3.6 接上 server
                                                                       │
                                                                       v
                                                              3.R ─> owner 驗收
                                                                      │
   ┌──────────────────────────────────────────────────────────────────┘
   └─> 4.1 實機整合 ─> 4.2 文件 ─> 4.3 owner 使用 ─> 5.1 ─> 5.2 ─> 5.3 ─> 5.4 ─> 5.R
```

可以平行的有三組：1.2 與 1.3；2.1、2.2 與 2.3；3.2 到 3.5。其餘依箭頭順序執行。

三個里程碑：1.R 通過後，兩個引擎可以安全切換；2.R 通過後，可以用 HTTP 請求完成整個生圖流程；3.R 通過後，可以在介面操作。
