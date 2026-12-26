# 新增與修改文章

適用 packages/tod-blog/content/articles 底下的文章。欄位格式與建置檢查的完整規則見 [specs/articles-migration/spec.md](../../specs/articles-migration/spec.md) 第 5 節。

owner 給的文章照原文放，不改語氣與用詞。只處理下面列出的項目，看到錯字或語意不清的地方就列出來問 owner。

## 新增一篇文章

1. 建立 `<slug>.md`，填好 title、description、date、tags、related。
2. 把 slug 加進 content/articles-index.json 裡所屬的類別。
3. 標籤從 articles-index.json 的標籤表挑。
4. 照下一節填 related，不必等 owner 開口。
5. 英文專有名詞用官方的大小寫，例如 GitHub、TypeScript、Next.js。程式碼、引用文章的標題與 react-aria 這類套件名照原樣。
6. 執行 `pnpm -F tod-blog build`，再執行 `node packages/tod-blog/scripts/check-articles.mjs`。
7. 回報時列出選了哪些相關文章，每篇用一句話說明理由，讓 owner 可以調整。

## 建立文章的關聯

related 寫在較新的那一篇，只列較舊文章的 slug。兩篇的頁面都會顯示對方，所以不必回頭改舊文章。

1. 先看全部文章的 title、description 與 tags，挑出可能相關的文章：

   ```bash
   grep -nE '^(title|description|tags):' packages/tod-blog/content/articles/*.md
   ```

2. 讀過候選文章的內文再決定。符合下列任一項才算相關：
   - 內文提到另一篇，或接著另一篇往下談。
   - 談同一件事或同一段經歷，例如同一次求職、同一份工作。
   - 回答同一個問題，讀者看完一篇會想知道另一篇的看法。
3. 只有標籤相同不算相關，因為標籤頁已經列出那些文章。
4. 兩個類別的文章可以互相關聯。
5. 一篇列 1 到 3 篇。找不到相關的文章就寫 `related: []`，不要湊數。

修改既有文章後，主題如果變了，重新檢查它的 related。

## 匯入小說

「AI 小說」放在 content/novels，不列進 articles-index.json。每本書一個資料夾，`index.md` 是手寫的簡介，`001.md` 這類章節檔由腳本從小說 repo 的 `reader/` 產生。

```bash
node packages/tod-blog/scripts/import-novels.mjs
```

1. 每本書預設匯入到小說 repo 最新的一章。只想放到某一章時加 `--to <章號>`，兩本書共用同一個章號。腳本只留正文，不會改簡介。
2. 不要手動改章節檔，要改就回小說 repo 改完再重新匯入。
3. 作者說明只寫在每本書的簡介，章節頁不重複。寫作的模型有更換時，改簡介裡的說明。
4. 匯入後照「新增一篇文章」第 6 步建置與檢查。
