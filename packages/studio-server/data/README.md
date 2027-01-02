# Studio 的資料夾

Studio 把圖片、提示詞、LoRA 選單與紀錄存在這裡。git 只追蹤這份說明，其他檔案只存在你的電腦上，git 無法還原。

`studio.toml` 的 `clear_on_exit` 是 `true` 時，以 Ctrl+C 或關閉終端機視窗結束 server，會永久刪除 `batches/`、`images/`、`references/` 與 `comfyui-output/` 裡由 server 建立的檔案。要留下的圖片先從介面下載。

資料夾的位置由 `studio.toml` 的 `data_dir` 決定，沒有設定時就是這裡。

## 內容

server 在需要時建立下列資料夾與檔案：

| 名稱 | 內容 |
| --- | --- |
| `prompts/` | 系統提示詞與使用者提示詞的範本 |
| `lora-menus/` | LoRA 選單，一份選單一個檔案 |
| `new-batch.json` | 新批次的預設值，第一次送出修改過設定的批次後才會出現 |
| `batches/` | 每個批次的設定與狀態 |
| `images/` | 圖片，以及同名的 JSON 紀錄 |
| `references/` | 參考圖 |
| `logs/` | 資源紀錄與引擎輸出。資源紀錄保留 30 天，引擎輸出只保留最近兩次啟動 |
| `engines/` | server 每次啟動引擎時重新產生的設定檔，不需要備份 |
| `comfyui-output/` | ComfyUI 剛畫好的圖片，完成後移到 `images/`，不需要備份。引擎在存檔前結束時，圖片會留在這裡，停止 server 後可以刪除 |

server 執行時以 `server.lock` 防止第二個 server 使用同一個資料夾。這個檔案不需要備份。

server 也會在這裡建立內容為 `*` 的 `.gitignore`。請保留這個檔案，因為切換到沒有忽略規則的舊分支時，它能避免資料被 `git add -A` 加入。

## 會刪除或複製資料的 git 指令

忽略規則不能防止資料被刪除。執行下列指令前，先備份這個資料夾：

| 指令 | 結果 |
| --- | --- |
| `git worktree remove <path>` | 直接刪除該 worktree 的資料，不出現警告 |
| `git clean -fdx` 或 `git clean -fdX` | 刪除所有被忽略的檔案，包含這裡的資料 |
| `git stash push -a` | 把資料寫進 git 的物件，並從資料夾移除 |

實際使用時，從主 checkout 執行 server。其他 worktree 只用來測試。

## 備份

1. 停止 server，避免複製到寫入中的檔案。
2. 把整個資料夾複製到 repo 以外的位置。

還原時，先停止 server，再把備份複製回 `data_dir` 指定的位置。
