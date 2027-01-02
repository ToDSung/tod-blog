# studio-server 的 HTTP API

Studio 介面使用的全部端點。介面的靜態檔見[介面的檔案](#介面的檔案)。JSON 的欄位使用 camelCase，格式與 `packages/studio/api/types.ts` 的型別對應。測試會解析這份文件的每個 JSON 範例，所以改變格式時要一起修改範例。

## 共通規則

### 來源檢查

server 只監聽 `127.0.0.1`，預設的 port 是 4600。

- `Host` 必須是 `127.0.0.1:<port>` 或 `localhost:<port>`，否則回傳 403。
- `GET` 與 `HEAD` 以外的請求必須有 `Origin`，值是 `http://127.0.0.1:<port>` 或 `http://localhost:<port>`，否則回傳 403。瀏覽器會自動加上。

### 請求與回應

- JSON 請求要有 `Content-Type: application/json`，內容最多 2 MiB。
- 路徑裡的編號要先經 `encodeURIComponent` 編碼。
- 沒有內容要回傳時，狀態碼是 204。

### 錯誤

所有錯誤使用同一個格式，`message` 可以直接顯示給使用者。

回應：

```json
{ "message": "找不到這個批次。" }
```

| 狀態碼 | 意思 |
| --- | --- |
| 400 | 內容不正確，或沒有通過檢查，例如缺少 LoRA 檔案 |
| 403 | 沒有通過來源檢查 |
| 404 | 找不到指定的項目或端點 |
| 405 | 端點不接受這種請求方法 |
| 409 | 目前的狀態不允許這個操作，例如批次正在排隊 |
| 413 | 內容太大 |
| 500 | server 無法讀寫檔案，原因寫在 server 的紀錄 |

### 寫入後的資料

`GET` 與 `HEAD` 以外的回應都有 `studio-revision` 標頭，值是整數。唯一的例外是沒有通過來源檢查的 403，這時 server 沒有寫入任何資料。`GET /api/events` 的訊息有同樣意義的 `revision`。收到 `revision` 大於或等於標頭的訊息後，介面的資料就包含這次寫入的結果。

server 重新啟動後，`revision` 仍然比之前大，所以重新連線後也使用同一個規則。引擎的請求完成後，`revision` 也會變大，即使狀態和請求前相同，所以引擎端點適用同一個規則。引擎自行改變狀態時，例如就緒，`revision` 不會變大，新的狀態由 `engine` 欄位傳送。

## 即時資料

### `GET /api/events`

以 Server-Sent Events 傳送介面需要的全部資料，瀏覽器使用 `EventSource` 接收。每則訊息的 `data` 是一行 JSON，沒有事件名稱。

- 連線後的第一則包含全部欄位。中斷後重新連線時也一樣。
- 之後的訊息只有 `revision` 與改變的最上層欄位。每個欄位都是完整的新值，直接取代舊值。
- 100 毫秒內的改變合併成一則。讀取較慢的 client 會略過中間的狀態，直接收到最新的資料。
- server 每 5 秒傳送一次註解，讓連線保持開啟。server 結束時會關閉連線，`EventSource` 每秒重試一次。
- 每個開啟的分頁都佔用一條連線。瀏覽器對同一個主機大約只允許 6 條，所以開啟太多分頁時，操作會一直等待，直到關閉其中一些分頁。

連線後的第一則：

```json
{
  "revision": 1769821500041,
  "clearsOnExit": false,
  "batches": [
    {
      "id": "5f0c1b7a9e3d4c2f8a6b0d1e2f3a4b5c",
      "name": "晨霧湖畔",
      "createdAt": "2026-01-31T09:05:00.042+08:00",
      "status": { "kind": "generating", "samplingStep": 0, "stage": "first" },
      "settings": {
        "promptMode": "generate",
        "systemPrompt": "",
        "userPrompt": "清晨的{湖泊|谷地}",
        "reference": { "id": "0a1b2c3d4e5f60718293a4b5c6d7e8f9", "fileName": "lake.png" },
        "promptCount": 1,
        "dynamicPrompts": true,
        "dynamicSeed": { "mode": "random" },
        "drawAfterPrompts": false,
        "modelSetId": "soft",
        "menuIds": ["c3d4e5f60718293a4b5c6d7e8f90a1b2"],
        "steps": 5,
        "cfg": 1.0,
        "sampler": "euler",
        "scheduler": "simple",
        "secondStage": {
          "enabled": true,
          "modelSetId": "crisp",
          "menuIds": [],
          "steps": 5,
          "cfg": 1.0,
          "sampler": "euler",
          "scheduler": "simple",
          "upscale": 2.0,
          "denoise": 0.5
        },
        "loraSeed": { "mode": "random" },
        "negativePrompt": "",
        "width": 768,
        "height": 960,
        "samplingSeed": { "mode": "fixed", "value": 7 },
        "imagesPerPrompt": 2
      },
      "prompts": [
        {
          "id": "d4e5f60718293a4b5c6d7e8f90a1b2c3",
          "text": "A mountain lake at sunrise, mist over the water",
          "settings": null
        }
      ],
      "appliedMenus": [
        {
          "id": "c3d4e5f60718293a4b5c6d7e8f90a1b2",
          "name": "柔和光線",
          "draw": { "count": 0, "minMultiplier": 1.0, "maxMultiplier": 1.0, "scope": "own" },
          "items": [
            {
              "id": "item-1",
              "enabled": true,
              "lora": "light\\morning-mist.safetensors",
              "weight": 0.8,
              "fileMissing": false
            }
          ]
        }
      ],
      "round": {
        "number": 1,
        "groups": [{ "promptId": "d4e5f60718293a4b5c6d7e8f90a1b2c3", "imageCount": 2 }]
      },
      "images": [
        {
          "id": "e5f60718293a4b5c6d7e8f90a1b2c3d4",
          "promptId": "d4e5f60718293a4b5c6d7e8f90a1b2c3",
          "round": 1,
          "record": {
            "prompt": "A mountain lake at sunrise, mist over the water",
            "template": "清晨的{湖泊|谷地}",
            "negativePrompt": "",
            "modelSetId": "soft",
            "modelSetName": "柔和組合",
            "steps": 5,
            "cfg": 1.0,
            "sampler": "euler",
            "scheduler": "simple",
            "loras": [{ "lora": "light\\morning-mist.safetensors", "weight": 0.8, "drawn": false }],
            "secondStage": {
              "modelSetId": "crisp",
              "modelSetName": "清晰組合",
              "steps": 5,
              "cfg": 1.0,
              "sampler": "euler",
              "scheduler": "simple",
              "loras": [],
              "upscale": 2.0,
              "denoise": 0.5
            },
            "width": 768,
            "height": 960,
            "dynamicSeed": 81,
            "loraSeed": 3021,
            "samplingSeed": 7
          },
          "state": "complete"
        }
      ]
    }
  ],
  "engine": { "state": "running", "engine": "comfyUi" },
  "loras": ["light\\morning-mist.safetensors", "snow-field.safetensors"],
  "menus": [
    {
      "id": "c3d4e5f60718293a4b5c6d7e8f90a1b2",
      "name": "柔和光線",
      "draw": { "count": 1, "minMultiplier": 0.6, "maxMultiplier": 1.0, "scope": "ownAndPrevious" },
      "items": [
        {
          "id": "item-1",
          "enabled": true,
          "lora": "light\\morning-mist.safetensors",
          "weight": 0.8,
          "fileMissing": false
        },
        {
          "id": "item-2",
          "enabled": false,
          "lora": "autumn-forest.safetensors",
          "weight": 1.0,
          "fileMissing": true
        }
      ]
    }
  ],
  "modelSets": [
    {
      "id": "soft",
      "name": "柔和組合",
      "textEncoder": "example-text-encoder.safetensors",
      "vae": "example-vae.safetensors",
      "defaults": {
        "width": 768,
        "height": 960,
        "steps": 5,
        "cfg": 1.0,
        "sampler": "euler",
        "scheduler": "simple"
      }
    }
  ],
  "progress": { "batchId": "5f0c1b7a9e3d4c2f8a6b0d1e2f3a4b5c", "samplingStep": 3, "stage": "first" },
  "queue": ["5f0c1b7a9e3d4c2f8a6b0d1e2f3a4b5c"],
  "resources": {
    "ram": { "availableMib": 6349, "warnBelowMib": 1280 },
    "commit": { "availableMib": 15155, "warnBelowMib": 2048 },
    "vram": { "availableMib": null },
    "gpu": { "usagePercent": 87, "temperatureC": null }
  },
  "samplers": ["euler", "heun"],
  "schedulers": ["simple", "beta"],
  "templates": [
    {
      "id": "f60718293a4b5c6d7e8f90a1b2c3d4e5",
      "kind": "user",
      "name": "湖泊",
      "text": "清晨的湖泊，岸邊有倒木。"
    }
  ]
}
```

之後的訊息：

```json
{
  "revision": 1769821500042,
  "progress": { "batchId": "5f0c1b7a9e3d4c2f8a6b0d1e2f3a4b5c", "samplingStep": 4, "stage": "first" }
}
```

下列欄位需要特別處理：

- 提示詞的 `settings`：這一組的獨立設定，欄位與 `save-as-defaults` 儲存的生圖設定相同。`null` 表示跟隨批次的設定。
- `round`：最近一輪生圖，還沒有開始生圖時是 `null`。`groups` 依生圖的順序列出這一輪要畫的組與張數，「直接使用」模式只有一組，`promptId` 是 `null`。之後修改或刪除提示詞時，`round` 不變。這一輪的進度是 `images` 裡 `round` 等於 `number`，而且 `state` 是 `complete` 的張數，除以 `imageCount` 的總和。
- `images`：依輪次、組與張數排序，所以新的圖片接在後面。`promptId` 是畫這張圖的提示詞，可能已經不在 `prompts` 裡。「直接使用」模式是 `null`。
- `appliedMenus`：這一輪的每一組套用的全部選單，依選單庫的順序排列。每一段套用的是 `menuIds` 包含的那些。`drawAfterPrompts` 是 `true` 時，從產生提示詞開始就有內容。
- `progress`：正在生圖的批次目前的取樣進度，沒有批次在生圖時是 `null`。批次 `status` 裡的 `samplingStep` 一律是 0、`stage` 一律是 `first`，所以顯示時要以 `progress` 的值取代。取樣進度經常改變，分開傳送可以避免每一步都重送全部批次。
- `clearsOnExit`：設定檔的 `clear_on_exit`。值是 `true` 時，使用者以 Ctrl+C 或關閉終端機視窗結束 server 後，全部批次、圖片與參考圖都會永久刪除。登出或關機時不會刪除。server 執行期間不會改變。
- `resources`：讀不到的數值是 `null`，包含 GPU 不提供的數值。
- `loras`：相對於設定檔 `lora_dirs` 的路徑，以 `\` 分隔資料夾，包含副檔名。

## 引擎

`engine` 的值是 `basalt` 或 `comfyUi`。

### `GET /api/engine`

目前的引擎狀態，與 `GET /api/events` 的 `engine` 相同。

回應：

```json
{ "state": "failed", "engine": "basalt", "reason": "basalt 在 120 秒內沒有就緒" }
```

### `POST /api/engine/start`

啟動引擎，或切換到這個引擎。其他批次正在使用另一個引擎時，回傳 409。回應是引擎先進入的狀態，就緒後的狀態由 `GET /api/events` 傳送。

請求：

```json
{ "engine": "basalt" }
```

回應：

```json
{ "state": "starting", "engine": "basalt" }
```

### `POST /api/engine/stop`

停止引擎，並中斷佇列裡的全部批次。沒有請求內容。

回應：

```json
{ "state": "stopping", "engine": "basalt" }
```

### `POST /api/engine/retry`

重新啟動失敗的引擎。引擎沒有失敗時，回傳 409。沒有請求內容。

回應：

```json
{ "state": "starting", "engine": "basalt" }
```

### `GET /api/engine/output`

最近啟動的引擎的最後 200 行輸出。還沒有啟動過引擎時是空陣列。

回應：

```json
["loading the model", "ready"]
```

## 批次

### `POST /api/batches`

以預設值新增編輯中的批次。生圖設定使用 `save-as-defaults` 儲存的預設值，沒有時使用設定檔裡第一個模型組合的預設值。沒有請求內容。回應是新批次的編號。

回應：

```json
{ "id": "5f0c1b7a9e3d4c2f8a6b0d1e2f3a4b5c" }
```

### `PUT /api/batches/{batchId}`

儲存提示詞清單與設定。成功時回傳 204，不能修改時回傳 409，內容不變：

- 編輯中與待確認：可以修改全部內容。
- 完成與取消：`promptMode` 是 `generate` 時，可以修改 `prompts`，包含每一則的 `settings`。批次的 `settings` 必須和目前的相同。
- 其他狀態：不能修改。

任何一組的數值超出範圍時回傳 400，並寫出是第幾則。

請求：

```json
{
  "prompts": [
    {
      "id": "prompt-1",
      "text": "A lighthouse on a rocky coast under dark clouds",
      "settings": null
    },
    {
      "id": "prompt-2",
      "text": "A lighthouse at night, long exposure",
      "settings": {
        "modelSetId": "soft",
        "menuIds": [],
        "steps": 8,
        "cfg": 1.0,
        "sampler": "euler",
        "scheduler": "simple",
        "secondStage": {
          "enabled": false,
          "modelSetId": "soft",
          "menuIds": [],
          "steps": 5,
          "cfg": 1.0,
          "sampler": "euler",
          "scheduler": "simple",
          "upscale": 1.5,
          "denoise": 0.5
        },
        "loraSeed": { "mode": "random" },
        "negativePrompt": "",
        "width": 1024,
        "height": 768,
        "samplingSeed": { "mode": "fixed", "value": 7 },
        "imagesPerPrompt": 1
      }
    }
  ],
  "settings": {
    "promptMode": "generate",
    "systemPrompt": "",
    "userPrompt": "海岸的燈塔",
    "reference": null,
    "promptCount": 4,
    "dynamicPrompts": false,
    "dynamicSeed": { "mode": "random" },
    "drawAfterPrompts": false,
    "modelSetId": "soft",
    "menuIds": [],
    "steps": 5,
    "cfg": 1.0,
    "sampler": "euler",
    "scheduler": "simple",
    "secondStage": {
      "enabled": false,
      "modelSetId": "soft",
      "menuIds": [],
      "steps": 5,
      "cfg": 1.0,
      "sampler": "euler",
      "scheduler": "simple",
      "upscale": 1.5,
      "denoise": 0.5
    },
    "loraSeed": { "mode": "fixed", "value": 12 },
    "negativePrompt": "",
    "width": 768,
    "height": 960,
    "samplingSeed": { "mode": "random" },
    "imagesPerPrompt": 3
  }
}
```

### `DELETE /api/batches/{batchId}`

永久刪除批次、它的全部圖片與圖片紀錄，以及沒有其他批次使用的參考圖，不進資源回收筒。只接受編輯中、待確認、中斷、完成或取消的批次，其他狀態回傳 409，要先取消。成功時回傳 204。

圖片或批次的檔案無法刪除時回傳 500，批次會保留。這時有圖片的批次會變成中斷，`reason` 說明刪除沒有完成，再刪除一次就會刪除其餘的檔案。

下列檔案會留在磁碟，這時仍然回傳 204，server 的紀錄會寫出檔名：

- 無法讀取的圖片紀錄與它的圖片，因為 server 無法判斷它屬於哪個批次。
- 無法刪除的參考圖。

### `PUT /api/batches/{batchId}/name`

改名，任何狀態都可以使用。名稱是空白時回傳 400。成功時回傳 204。

請求：

```json
{ "name": "海岸燈塔" }
```

### `POST /api/batches/{batchId}/duplicate`

複製批次，任何狀態都可以使用，原本的批次不變。複本的名稱是原本的名稱加上「 複本」，包含設定、參考圖與每一則提示詞的獨立設定，不包含圖片。原本有提示詞清單，而且 `promptMode` 是 `generate` 時，複本是待確認並包含清單，否則是編輯中。`deletedMenuNames` 是原批次套用過，但已經刪除的選單。沒有請求內容。

回應：

```json
{ "batchId": "3a4b5c6d7e8f90a1b2c3d4e5f6071829", "deletedMenuNames": ["柔和光線"] }
```

### `POST /api/batches/{batchId}/save-as-defaults`

把批次的生圖設定存成新批次的預設值，任何狀態都可以使用。內容包含兩段的模型組合、選單編號與參數，不包含提示詞、參考圖、則數與動態提示詞。數值超出範圍，或模型組合不能使用時回傳 400，原本的預設值不變。沒有請求內容。成功時回傳 204。

### `POST /api/batches/{batchId}/submit`

送出批次並排隊。`work` 是 `prompts` 時產生提示詞，是 `images` 時開始新的一輪生圖。完成與取消的批次也可以再次生圖，但不能產生提示詞。其他狀態與不允許的工作回傳 409。

`promptIds` 是這一輪要畫的提示詞，依清單的順序畫。值是 `null` 或沒有這個欄位時，畫每一則。下列情況回傳 400：陣列是空的、包含不存在的編號、`work` 是 `prompts`，或 `promptMode` 是 `direct`。

批次的 `drawAfterPrompts` 是 `true` 時，整批提示詞完成後直接開始生圖。送出 `prompts` 時就檢查生圖需要的條件，並存下選單。

沒有通過檢查時回傳 400，動態提示詞的錯誤會寫出位置，缺少的 LoRA 檔案會全部列出。選單檔裡的權重或倍率可能超出範圍，例如手動修改過，套用這種選單時也回傳 400，並寫出選單名稱。只檢查這一輪要畫的組，原因來自某一組的獨立設定時，`message` 以「第 2 則：」這樣的文字開頭。成功時回傳 204。

請求：

```json
{ "work": "images", "promptIds": ["prompt-2"] }
```

### `POST /api/batches/{batchId}/prompts/{promptId}/regenerate`

重新產生一則提示詞。批次的狀態不是待確認時，回傳 409。沒有請求內容。成功時回傳 204。

### `POST /api/batches/{batchId}/cancel`

取消產生提示詞、排隊、生圖、暫停或中斷的批次。批次有任何一輪完成的圖片時，狀態改為取消，圖片全部保留。沒有請求內容。成功時回傳 204。

### `POST /api/batches/{batchId}/resume`

繼續中斷的批次，檢查與送出時相同。沒有請求內容。成功時回傳 204。

### `POST /api/batches/{batchId}/continue`

讓暫停的批次在記憶體低於警戒值時仍然繼續。沒有請求內容。成功時回傳 204。

## 提示詞

### `POST /api/prompts/preview`

展開動態提示詞 5 次，不啟動引擎。語法錯誤也回傳 200，由 `kind` 區分。

請求：

```json
{ "dynamicSeed": { "mode": "random" }, "userPrompt": "清晨的{湖泊|谷地}" }
```

展開成功的回應：

```json
{
  "kind": "expanded",
  "texts": ["清晨的湖泊", "清晨的谷地", "清晨的湖泊", "清晨的湖泊", "清晨的谷地"]
}
```

語法錯誤的回應，`position` 是第一個錯誤字元的 UTF-16 索引，從 0 開始：

```json
{ "kind": "invalid", "message": "找不到 wildcard 檔案「season」", "position": 3 }
```

### `PUT /api/templates`

儲存範本，並取代 `kind` 與 `name` 都相同的範本。`kind` 是 `system` 或 `user`。名稱是空白時回傳 400。成功時回傳 204。

請求：

```json
{ "kind": "user", "name": "湖泊", "text": "清晨的湖泊，岸邊有倒木。" }
```

### `POST /api/references`

上傳參考圖。請求內容直接是圖片的位元組，不是 JSON，也不是表單。檔名放在查詢參數，例如 `/api/references?fileName=lake.png`，只用來顯示。

- 格式必須是 PNG、JPEG 或 WebP，依內容判斷，其他格式回傳 400。
- 最多 20 MiB，超過時回傳 413。

這個端點只儲存圖片。把回應放進批次設定的 `reference` 並儲存後，批次才會使用。

回應：

```json
{ "id": "0a1b2c3d4e5f60718293a4b5c6d7e8f9", "fileName": "lake.png" }
```

### `GET /api/references/{referenceId}`

參考圖，內容與上傳時相同，`Content-Type` 是 `image/png`、`image/jpeg` 或 `image/webp`。編號不存在或格式不正確時回傳 404。回應有 `Cache-Control: no-store`，所以刪除的圖片不會留在瀏覽器的快取裡。

## LoRA 選單

### `POST /api/menus`

在最後新增一份空的選單。沒有請求內容。回應是新選單的編號。

回應：

```json
{ "id": "c3d4e5f60718293a4b5c6d7e8f90a1b2" }
```

### `PUT /api/menus/order`

改變選單的順序。`menuIds` 必須包含每份選單的編號，否則回傳 409。成功時回傳 204。

請求：

```json
{ "menuIds": ["c3d4e5f60718293a4b5c6d7e8f90a1b2", "0718293a4b5c6d7e8f90a1b2c3d4e5f6"] }
```

### `PUT /api/menus/{menuId}`

儲存選單的內容。新增的項目不在 `loras` 清單裡時，回傳 400，包含排除資料夾的檔案與絕對路徑。`weight`、`minMultiplier` 或 `maxMultiplier` 不在 -10 到 10 之間時，也回傳 400，`message` 會寫出是哪個 LoRA 或欄位。成功時回傳 204。

請求：

```json
{
  "draw": { "count": 1, "minMultiplier": 0.6, "maxMultiplier": 1.0, "scope": "own" },
  "items": [
    { "id": "item-1", "enabled": true, "lora": "light\\morning-mist.safetensors", "weight": 0.8 }
  ]
}
```

### `DELETE /api/menus/{menuId}`

刪除選單，並從還沒有存下選單內容的批次移除。成功時回傳 204。

### `PUT /api/menus/{menuId}/name`

改名。名稱是空白時回傳 400。成功時回傳 204。

請求：

```json
{ "name": "黃昏光線" }
```

### `POST /api/menus/{menuId}/duplicate`

複製選單，放在原本的選單後面。沒有請求內容。回應是複本的編號。

回應：

```json
{ "id": "0718293a4b5c6d7e8f90a1b2c3d4e5f6" }
```

### `POST /api/loras/rescan`

重新掃描 LoRA 資料夾。沒有請求內容。成功時回傳 204，新的清單由 `GET /api/events` 傳送。

## 圖片

### `GET /api/images/{imageId}`

PNG 圖片，`Content-Type` 是 `image/png`。未完成的圖片回傳 404。回應有 `Cache-Control: no-store`，所以刪除的圖片不會留在瀏覽器的快取裡。

### `DELETE /api/images/{imageId}`

永久刪除一張圖片與它的紀錄，不進資源回收筒。只接受完成或取消的批次，其他狀態回傳 409。刪除最後一張圖片後，批次仍然保留。檔案無法刪除時回傳 500，再刪除一次就會刪除其餘的檔案。成功時回傳 204。

### `POST /api/images/{imageId}/redraw`

以圖片的紀錄重畫，建立只有一張圖的新批次並排隊。新批次保留原批次的參考圖。沒有請求內容。回應是新批次的編號。

回應：

```json
{ "id": "18293a4b5c6d7e8f90a1b2c3d4e5f607" }
```

### `POST /api/images/{imageId}/restore`

以畫這張圖時的設定建立編輯中的新批次，包含原批次的參考圖。`deletedMenuNames` 是這張圖套用過，但已經刪除的選單。沒有請求內容。

回應：

```json
{ "batchId": "293a4b5c6d7e8f90a1b2c3d4e5f60718", "deletedMenuNames": ["柔和光線"] }
```

## server 狀態

### `GET /api/health`

server 可以回應時，一律是下列內容。

回應：

```json
{ "status": "ok" }
```

## 介面的檔案

設定檔的 `ui_dir` 指定 `packages/studio` 匯出的資料夾，server 由這裡提供介面。沒有設定時，只提供 `/api`，`/` 回傳 404。

- `/` 是 `index.html`，`/loras` 是 `loras.html`，其他路徑是同名的檔案。沒有檔案時回傳 404，沒有內容。
- 來源檢查也適用於這些檔案。
- 檔案不能放進任何網頁的 `frame`。
- `/_next/static/` 的檔名會隨內容改變，所以瀏覽器可以一直使用快取。其他檔案每次都向 server 確認。
- `ui_dir` 裡沒有 `index.html` 時，server 不會啟動。先執行 `pnpm -F studio build`。之後重新建置介面時，不需要重新啟動 server。

開發介面時，先啟動 server，再執行 `pnpm -F studio dev` 並開啟 `http://127.0.0.1:4601`。`next dev` 把 `/api` 轉送到 port 4600，並且自己檢查 `Host` 與 `Origin`，所以 server 的來源檢查不變。

## 假的引擎

沒有 GPU 或模型時，可以用 `--fake-engines` 啟動 server。這個參數以 `fake-engine` 代替 basalt 與 ComfyUI，只有 debug build 可以使用。

```powershell
cargo build
cargo run -- --fake-engines --config <config-path>
```

- 先執行 `cargo build`，因為 `cargo run` 不會建置 `fake-engine`。
- 設定檔不需要 `[basalt]` 與 `[comfyui]`，但仍然需要 `lora_exclude_dirs` 與至少一組 `model_sets`。
- 假的引擎使用可用的 port，所以可以和使用者自己開啟的 ComfyUI 同時執行。
- 可用記憶體不足時，不會拒絕啟動引擎，也不會暫停佇列或結束引擎。介面仍然顯示實際的數值。
- LoRA 的檢查與真正的引擎相同。
- 把 `data_dir` 設為測試用的資料夾，避免測試資料和自己的圖片混在一起。
