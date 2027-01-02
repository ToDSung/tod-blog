# HTTP API of studio-server

Every endpoint that the Studio UI uses. [Files of the UI](#files-of-the-ui) describes the static files. JSON fields use camelCase, and the formats match the types in `packages/studio/api/types.ts`. A test parses every JSON example in this document, so change the example together with the format. The server writes its messages in Chinese, because the UI shows them to the user.

## Common rules

### Origin check

The server listens only on `127.0.0.1`. The default port is 4600.

- `Host` must be `127.0.0.1:<port>` or `localhost:<port>`. Otherwise the server returns 403.
- Every request except `GET` and `HEAD` needs an `Origin` of `http://127.0.0.1:<port>` or `http://localhost:<port>`. Otherwise the server returns 403. Browsers add it by themselves.

### Requests and responses

- A JSON request needs `Content-Type: application/json`. Its body can have up to 2 MiB.
- Encode every id in a path with `encodeURIComponent`.
- A response without content has the status code 204.

### Errors

All errors have the same format. The UI can show `message` to the user as it is.

Response:

```json
{ "message": "找不到這個批次。" }
```

| Status code | Meaning |
| --- | --- |
| 400 | The content is wrong or did not pass a check, for example because a LoRA file is missing |
| 403 | The request did not pass the origin check |
| 404 | The item or the endpoint does not exist |
| 405 | The endpoint does not accept this method |
| 409 | The current state does not allow the operation, for example because the batch is in the queue |
| 413 | The content is too large |
| 500 | The server cannot read or write a file. Its log has the reason |

### Data after a write

Every response has a `studio-revision` header with an integer, except the responses to `GET` and `HEAD`. The only other exception is the 403 of the origin check, because the server has then written nothing. The messages of `GET /api/events` have a `revision` with the same meaning. Once a message arrives whose `revision` is greater than or equal to the header, the data of the UI includes the result of the write.

After a restart of the server, `revision` is still greater than before, so the same rule holds after a reconnection. `revision` also grows after every engine request, even when the state is the same as before, so the rule holds for the engine endpoints too. When an engine changes its state by itself, for example when it is ready, `revision` does not grow. The `engine` field then carries the new state.

## Live data

### `GET /api/events`

Sends all data that the UI needs as Server-Sent Events. The browser receives them with `EventSource`. The `data` of each message is one line of JSON, without an event name.

- The first message after a connection has every field. The same is true after a reconnection.
- Later messages have only `revision` and the top-level fields that changed. Each field is the complete new value and replaces the old one.
- The server merges the changes within 100 milliseconds into one message. A client that reads slowly skips the states in between and receives the newest data.
- The server sends a comment every 5 seconds to keep the connection open. It closes the connection when it ends, and `EventSource` then tries again every second.
- Every open tab uses one connection. A browser allows only about 6 connections to one host, so with too many open tabs every operation waits until the user closes some of them.

The first message after a connection:

```json
{
  "revision": 1769821500041,
  "clearsOnExit": false,
  "batches": [
    {
      "id": "5f0c1b7a9e3d4c2f8a6b0d1e2f3a4b5c",
      "name": "Misty lake",
      "createdAt": "2026-01-31T09:05:00.042+08:00",
      "status": { "kind": "generating", "samplingStep": 0, "stage": "first" },
      "settings": {
        "promptMode": "generate",
        "systemPrompt": "",
        "userPrompt": "{a lake|a valley} at dawn",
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
          "name": "Soft light",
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
            "template": "{a lake|a valley} at dawn",
            "negativePrompt": "",
            "modelSetId": "soft",
            "modelSetName": "Soft set",
            "steps": 5,
            "cfg": 1.0,
            "sampler": "euler",
            "scheduler": "simple",
            "loras": [{ "lora": "light\\morning-mist.safetensors", "weight": 0.8, "drawn": false }],
            "secondStage": {
              "modelSetId": "crisp",
              "modelSetName": "Sharp set",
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
      "name": "Soft light",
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
      "name": "Soft set",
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
      "name": "Lake",
      "text": "A lake at dawn with a fallen tree on the shore."
    }
  ]
}
```

Later messages:

```json
{
  "revision": 1769821500042,
  "progress": { "batchId": "5f0c1b7a9e3d4c2f8a6b0d1e2f3a4b5c", "samplingStep": 4, "stage": "first" }
}
```

These fields need special care:

- `settings` of a prompt: the prompt's own settings, with the model sets, menu ids and parameters of both stages. The fields are the image settings in the `settings` of the batch. `null` follows the settings of the batch.
- `round`: the last round of images, or `null` before the first one. `groups` lists the prompts to draw and their number of images, in the order of drawing. In the `direct` mode there is only one group, and its `promptId` is `null`. `round` stays the same when the user edits or deletes a prompt later. The progress of the round is the number of `images` whose `round` equals `number` and whose `state` is `complete`, divided by the sum of `imageCount`.
- `images`: sorted by round, group and image number, so new images come last. `promptId` is the prompt that the image was drawn with, which may no longer be in `prompts`. It is `null` in the `direct` mode.
- `appliedMenus`: all menus that the groups of this round use, in the order of the library. Each stage uses those in its `menuIds`. When `drawAfterPrompts` is `true`, the field has its value from the start of prompt generation.
- `progress`: the current sampling progress of the batch that is drawing, or `null` when no batch is drawing. In the `status` of a batch, `samplingStep` is always 0 and `stage` is always `first`, so show the values of `progress` instead. The sampling progress changes often. Sending it separately avoids sending all batches again at every step.
- `clearsOnExit`: `clear_on_exit` of the config file. When it is `true`, ending the server with Ctrl+C or by closing the terminal window permanently deletes all batches, images and reference images. Logging off or shutting down deletes nothing. The value does not change while the server runs.
- `resources`: a value that the server cannot read is `null`. This includes values that the GPU does not report.
- `loras`: paths relative to `lora_dirs` of the config file, with `\` between folders and with the file extension.

## Engine

`engine` is `basalt` or `comfyUi`.

### `GET /api/engine`

The current engine state, the same as `engine` in `GET /api/events`.

Response:

```json
{ "state": "failed", "engine": "basalt", "reason": "basalt 在 120 秒內沒有就緒" }
```

### `POST /api/engine/start`

Starts the engine, or switches to it. Returns 409 when a batch is using the other engine. The response is the state that the engine enters first. `GET /api/events` sends the state once the engine is ready.

Request:

```json
{ "engine": "basalt" }
```

Response:

```json
{ "state": "starting", "engine": "basalt" }
```

### `POST /api/engine/stop`

Stops the engine and interrupts every batch in the queue. The request has no body.

Response:

```json
{ "state": "stopping", "engine": "basalt" }
```

### `POST /api/engine/retry`

Starts a failed engine again. Returns 409 when the engine has not failed. The request has no body.

Response:

```json
{ "state": "starting", "engine": "basalt" }
```

### `GET /api/engine/output`

The last 200 lines of output of the engine that was started last. The array is empty before the first start of an engine.

Response:

```json
["loading the model", "ready"]
```

## Batches

### `POST /api/batches`

Adds a batch in the `draft` status with the default values. Its image settings are the base that the server remembered at the last submission, with both seeds random. Before the first submission, they are the defaults of the first model set in the config file. The request has no body. The response is the id of the new batch.

Response:

```json
{ "id": "5f0c1b7a9e3d4c2f8a6b0d1e2f3a4b5c" }
```

### `PUT /api/batches/{batchId}`

Saves the prompts and the settings. Returns 204. Returns 409 and changes nothing when the status does not allow the edit:

- `draft` and `review`: everything can change.
- `done` and `cancelled`: when `promptMode` is `generate`, `prompts` can change, including the `settings` of each prompt. The `settings` of the batch must be the same as the current ones.
- Other statuses: nothing can change.

Returns 400 when a value of any group is out of range, and names the number of the prompt.

Request:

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
    "userPrompt": "a lighthouse on the coast",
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

Permanently deletes the batch, all of its images and image records, and the reference image unless another batch uses it. Nothing goes into the recycle bin. Only `draft`, `review`, `interrupted`, `done` and `cancelled` batches can be deleted. For any other status the server returns 409, and the user must cancel the batch first. Returns 204 on success.

Returns 500 and keeps the batch when the file of an image or of the batch cannot be deleted. A batch with images then becomes `interrupted`, and `reason` says that the deletion is not finished. Deleting it again deletes the remaining files.

These files stay on the disk. The server still returns 204, and its log names them:

- An unreadable image record and its image, because the server cannot tell which batch it belongs to.
- A reference image that cannot be deleted.

### `PUT /api/batches/{batchId}/name`

Renames a batch of any status. Returns 400 when the name is blank. Returns 204 on success.

Request:

```json
{ "name": "Lighthouse" }
```

### `POST /api/batches/{batchId}/duplicate`

Copies a batch of any status. The original batch does not change. The name of the copy is the time of copying, as for a new batch. The copy has the settings, the reference image and the own settings of each prompt, but no images. When the original has prompts and its `promptMode` is `generate`, the copy is in the `review` status and has the prompts. Otherwise it is a `draft`. `deletedMenuNames` are the menus that the original used and that no longer exist. The request has no body.

Response:

```json
{ "batchId": "3a4b5c6d7e8f90a1b2c3d4e5f6071829", "deletedMenuNames": ["Soft light"] }
```

### `POST /api/batches/{batchId}/submit`

Submits the batch and puts it into the queue. With `prompts` as `work`, the server writes the prompts. With `images`, it starts a new round of images. `done` and `cancelled` batches can draw again too, but cannot write prompts. Returns 409 for other statuses and for work that the status does not allow.

After a successful submission of a batch whose base can be edited, the server remembers its image settings, except both seeds, as the defaults for new batches.

`promptIds` are the prompts to draw in this round, in the order of the list. When the value is `null` or the field is missing, the round draws every prompt. Returns 400 when the array is empty, when it has an unknown id, when `work` is `prompts`, or when `promptMode` is `direct`.

When `drawAfterPrompts` of the batch is `true`, drawing starts as soon as all prompts are written. The submission of `prompts` then already checks what drawing needs, and saves the menus.

Returns 400 when a check fails. For an error in the dynamic prompts, the message gives the position. For missing LoRA files, it lists all of them. A menu file can have a weight or a multiplier that is out of range, for example after an edit by hand. A batch that uses such a menu gets a 400 with the name of the menu. The server checks only the groups that this round draws. When the reason comes from the own settings of a prompt, `message` starts with a text such as 「第 2 則：」 (prompt 2). Returns 204 on success.

Request:

```json
{ "work": "images", "promptIds": ["prompt-2"] }
```

### `POST /api/batches/{batchId}/prompts/{promptId}/regenerate`

Writes one prompt again. Returns 409 when the status of the batch is not `review`. The request has no body. Returns 204 on success.

### `POST /api/batches/{batchId}/cancel`

Cancels a batch that is writing prompts, waiting in the queue, drawing, paused or interrupted. When the batch has a finished image from any round, its status becomes `cancelled` and all images stay. The request has no body. Returns 204 on success.

### `POST /api/batches/{batchId}/resume`

Resumes an interrupted batch. The checks are the same as for a submission. The request has no body. Returns 204 on success.

### `POST /api/batches/{batchId}/continue`

Lets a paused batch go on although the memory is below the warning values. The request has no body. Returns 204 on success.

## Prompts

### `POST /api/prompts/preview`

Expands the dynamic prompt 5 times without starting an engine. A syntax error also returns 200. `kind` tells the two apart.

Request:

```json
{ "dynamicSeed": { "mode": "random" }, "userPrompt": "{a lake|a valley} at dawn" }
```

The response after a successful expansion:

```json
{
  "kind": "expanded",
  "texts": ["a lake at dawn", "a valley at dawn", "a lake at dawn", "a lake at dawn", "a valley at dawn"]
}
```

The response for a syntax error. `position` is the UTF-16 index of the first wrong character, counted from 0:

```json
{ "kind": "invalid", "message": "找不到 wildcard 檔案「season」", "position": 3 }
```

### `PUT /api/templates`

Saves a template and replaces the one with the same `kind` and `name`. `kind` is `system` or `user`. Returns 400 when the name is blank. Returns 204 on success.

Request:

```json
{ "kind": "user", "name": "Lake", "text": "A lake at dawn with a fallen tree on the shore." }
```

### `POST /api/references`

Uploads a reference image. The body is the bytes of the image, neither JSON nor a form. The file name goes into the query, for example `/api/references?fileName=lake.png`, and is only for display.

- The format must be PNG, JPEG or WebP. The server decides by the content and returns 400 for any other format.
- The limit is 20 MiB. Above it, the server returns 413.

This endpoint only stores the image. A batch uses it after the response is saved as `reference` in the settings of the batch.

Response:

```json
{ "id": "0a1b2c3d4e5f60718293a4b5c6d7e8f9", "fileName": "lake.png" }
```

### `GET /api/references/{referenceId}`

The reference image as it was uploaded. `Content-Type` is `image/png`, `image/jpeg` or `image/webp`. Returns 404 when the id does not exist or has a wrong format. The response has `Cache-Control: no-store`, so deleted images do not stay in the cache of the browser.

## LoRA menus

### `POST /api/menus`

Adds an empty menu at the end. The request has no body. The response is the id of the new menu.

Response:

```json
{ "id": "c3d4e5f60718293a4b5c6d7e8f90a1b2" }
```

### `PUT /api/menus/order`

Changes the order of the menus. Returns 409 unless `menuIds` has the id of every menu. Returns 204 on success.

Request:

```json
{ "menuIds": ["c3d4e5f60718293a4b5c6d7e8f90a1b2", "0718293a4b5c6d7e8f90a1b2c3d4e5f6"] }
```

### `PUT /api/menus/{menuId}`

Saves the content of a menu. Returns 400 when a new item is not in `loras`, which includes files in excluded folders and absolute paths. Also returns 400 when `weight`, `minMultiplier` or `maxMultiplier` is not between -10 and 10, and `message` names the LoRA or the field. Returns 204 on success.

Request:

```json
{
  "draw": { "count": 1, "minMultiplier": 0.6, "maxMultiplier": 1.0, "scope": "own" },
  "items": [
    { "id": "item-1", "enabled": true, "lora": "light\\morning-mist.safetensors", "weight": 0.8 }
  ]
}
```

### `DELETE /api/menus/{menuId}`

Deletes a menu, and removes it from every batch that has not saved the content of its menus yet. Returns 204 on success.

### `PUT /api/menus/{menuId}/name`

Renames a menu. Returns 400 when the name is blank. Returns 204 on success.

Request:

```json
{ "name": "Evening light" }
```

### `POST /api/menus/{menuId}/duplicate`

Copies a menu and puts the copy after the original. The request has no body. The response is the id of the copy.

Response:

```json
{ "id": "0718293a4b5c6d7e8f90a1b2c3d4e5f6" }
```

### `POST /api/loras/rescan`

Scans the LoRA folders again. The request has no body. Returns 204, and `GET /api/events` sends the new list.

## Images

### `GET /api/images/{imageId}`

The PNG image, with `image/png` as `Content-Type`. Returns 404 for an image that is not finished. The response has `Cache-Control: no-store`, so deleted images do not stay in the cache of the browser.

### `DELETE /api/images/{imageId}`

Permanently deletes one image and its record. Nothing goes into the recycle bin. Returns 409 unless the batch is `done` or `cancelled`. The batch stays after its last image is deleted. Returns 500 when a file cannot be deleted, and deleting the image again deletes the remaining files. Returns 204 on success.

### `POST /api/images/{imageId}/redraw`

Draws an image again from its record, as a new batch with one image that goes into the queue. The new batch keeps the reference image of the original batch. The request has no body. The response is the id of the new batch.

Response:

```json
{ "id": "18293a4b5c6d7e8f90a1b2c3d4e5f607" }
```

### `POST /api/images/{imageId}/restore`

Creates a new `draft` batch with the settings that the image was drawn with and the reference image of the original batch. `loraSeed` and `samplingSeed` are random. `deletedMenuNames` are the menus that the image used and that no longer exist. The request has no body.

Response:

```json
{ "batchId": "293a4b5c6d7e8f90a1b2c3d4e5f60718", "deletedMenuNames": ["Soft light"] }
```

## Server status

### `GET /api/health`

Always returns this content when the server can answer.

Response:

```json
{ "status": "ok" }
```

## Files of the UI

`ui_dir` in the config file names the folder that `packages/studio` exports, and the server serves the UI from it. Without it, the server has only `/api`, and `/` returns 404.

- `/` is `index.html`, `/loras` is `loras.html`, and every other path is the file of the same name. A missing file returns 404 without content.
- The origin check applies to these files too.
- No web page can show these files in a `frame`.
- The file names in `/_next/static/` change with their content, so the browser can keep them in its cache for good. It asks the server about every other file each time.
- The server does not start when `ui_dir` has no `index.html`. Run `pnpm -F studio build` first. Building the UI again later needs no restart of the server.

To develop the UI, start the server, run `pnpm -F studio dev` and open `http://127.0.0.1:4601`. `next dev` forwards `/api` to port 4600 and checks `Host` and `Origin` itself, so the origin check of the server stays the same.

## Fake engines

Without a GPU or the models, start the server with `--fake-engines`. This option replaces basalt and ComfyUI with `fake-engine`. Only a debug build has it.

```powershell
cargo build
cargo run -- --fake-engines --config <config-path>
```

- Run `cargo build` first, because `cargo run` does not build `fake-engine`.
- The config file does not need `[basalt]` and `[comfyui]`, but it still needs `lora_exclude_dirs` and at least one of `model_sets`.
- The fake engines use free ports, so they can run next to a ComfyUI that the user has opened.
- Low memory neither refuses the start of an engine, pauses the queue nor ends an engine. The UI still shows the real values.
- The LoRA checks are the same as with the real engines.
- Set `data_dir` to a folder for tests, so that test data does not mix with your own images.
