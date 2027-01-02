# The data folder of Studio

Studio keeps its images, prompts, LoRA menus and logs here. Git tracks only this file. Everything else exists only on your computer, and git cannot restore it.

When `clear_on_exit` in `studio.toml` is `true`, ending the server with Ctrl+C or by closing the terminal window permanently deletes the files that the server made in `batches/`, `images/`, `references/` and `comfyui-output/`. Download the images that you want to keep from the UI first.

`data_dir` in `studio.toml` sets the location of the folder. Without it, the folder is this one.

## Contents

The server creates these folders and files when it needs them:

| Name | Contents |
| --- | --- |
| `prompts/` | Templates of system prompts and user prompts |
| `lora-menus/` | LoRA menus, one file for each menu |
| `new-batch.json` | The defaults for new batches. It appears after the first submission of a batch with changed settings |
| `batches/` | The settings and the status of each batch |
| `images/` | The images, each with a JSON record of the same name |
| `references/` | Reference images |
| `logs/` | Resource records and engine output. Resource records stay for 30 days, and engine output only for the last two starts |
| `engines/` | Config files that the server writes again at every start of an engine. They need no backup |
| `comfyui-output/` | Images that ComfyUI has just drawn. The server moves them to `images/`, so they need no backup. When the engine ends before an image is saved, the image stays here. You can delete it after you stop the server |

While the server runs, `server.lock` keeps a second server from using the same folder. This file needs no backup.

The server also creates a `.gitignore` here with the content `*`. Keep it. When you switch to an old branch without the ignore rule, it keeps `git add -A` from adding your data.

## Git commands that delete or copy the data

The ignore rules do not protect the data from deletion. Back up this folder before you run one of these commands:

| Command | Result |
| --- | --- |
| `git worktree remove <path>` | Deletes the data of that worktree without a warning |
| `git clean -fdx` or `git clean -fdX` | Deletes all ignored files, and the data here with them |
| `git stash push -a` | Writes the data into git objects and removes it from the folder |

For real use, run the server from the main checkout. Use other worktrees only for tests.

## Backup

1. Stop the server, so that you do not copy a file while it is being written.
2. Copy the whole folder to a place outside the repo.

To restore the data, stop the server first, and then copy the backup to the location that `data_dir` names.
