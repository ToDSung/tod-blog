# 執行計畫: articles 內容遷入 tod-blog

對應 spec：[spec.md](spec.md)。任務裡的 C1 到 C9、FR、NFR 與「驗收第 n 條」都指 spec 的編號。

## 執行紀律

每個任務都適用：

- Phase 1 與 Phase 2 合成一個 PR，稱為 PR A。Phase 3 的 3.3 是另一個 PR，稱為 PR B。PR B 要等 3.1 與 3.2 完成才能合併，理由見 spec D15。
- 從 1.1 開始到 PR B 合併為止，不修改 packages/articles 的文章。3.3 刪除舊檔前會再比對一次，抓出這段期間的修改。
- 平行的任務各自使用獨立的 worktree，因為同一個 worktree 會共用 out 與 .next，故意弄壞內容的驗收也會影響別的任務。
- 新的 worktree 只會有已 commit 的檔案。所以每組平行任務完成後，主線先把結果合併到 PR A 的分支，經 owner 同意後 commit，下一組任務再從那個 commit 開始。合併點有三個：1.1 與 1.2 完成後、1.3 與 1.4 完成後、2.1 與 2.2 完成後。
- 每個任務只改自己「檔案範圍」內的檔案。
- 每個任務結束時，pnpm exec eslint . 沒有輸出。
- commit 與 push 依 AGENTS.md，由 owner 決定時機。subagent 不做 commit。
- 每個 Phase 的最後一列是審查，由新的 context 執行，只拿驗收標準與產出位置。

## 開工條件

全部符合才開始 1.1：

1. spec 的狀態是 Approved。
2. main 有 packages/ui/src/composed/MarkdownRenderer。
3. main 的 packages/tod-blog 用 MarkdownRenderer 顯示一段文字，淺色與深色主題的對比都不低於 4.5:1。

第 3 項由 packages/ui 的 Phase 6 處理。Phase 6 合併後仍不符合時，先回報 owner，不在本案裡自行修改。

## Phase 1：內容與基礎

1.1、1.2、1.3 可以同時進行。1.4 要讀 1.1 的內容，並使用 1.2 安裝的 vfile-matter，所以排在這兩項之後。

| 編號 | 任務 | 檔案範圍 | 驗收 |
| --- | --- | --- | --- |
| 1.1 | 轉換 40 篇文章，下載 41 張圖片，建立 articles-intro.md。另寫比對腳本 compare-articles.mjs，實作驗收第 5 條，遇到無法歸類的差異就以非 0 結束。腳本只用 Node 內建模組 | packages/tod-blog/content、packages/tod-blog/public/article-images、packages/tod-blog/scripts/compare-articles.mjs | 1. `git ls-files -co --exclude-standard packages/tod-blog/content/articles` 有 40 行，檔名等於 spec 第 3 節表格的 slug。2. article-images 底下有 41 個 png，每個檔案的前 8 bytes 是 PNG 檔頭。3. node packages/tod-blog/scripts/compare-articles.mjs 結束碼為 0，各類數量是 C1 40、C2 16、C3 27、C4 8、C5 19、C6 2、C7 41、C8 3、C9 3。4. 分別在一篇內文多加一個字、改掉一篇的 date，每次執行的結束碼都不是 0，之後還原 |
| 1.2 | lib/articles.ts：讀檔、以 vfile-matter 解析、驗證 frontmatter、依 spec 第 5 節處理類別、順序與標籤，匯出列表與單篇的讀取函式。內容資料夾以 process.cwd() 定位，因為建置時的工作目錄是 packages/tod-blog | packages/tod-blog/lib/articles.ts、packages/tod-blog/package.json、pnpm-lock.yaml | 1. `pnpm -F tod-blog exec tsc --noEmit` 結束碼為 0。2. `grep -n -e ': any' -e '<any>' -e ' as [A-Z{]' packages/tod-blog/lib/articles.ts` 沒有輸出，YAML 的結果先當 unknown 再驗證。FR6 與排序需要頁面才能驗，在 2.1 與 2.3 檢查 |
| 1.3 | 調整共用版面：Navbar 的站名改成非標題元素，「文章清單」改連 /articles/reflections，html 的 lang 改成 zh-Hant-TW，設定 metadataBase 與 scroll-padding-top，把 globals.css 的 a 規則移進 `@layer base`。Navbar 改掉後 /cv 會沒有 h1，所以把履歷頁的姓名改成 h1 | packages/tod-blog/app/layout.tsx、packages/tod-blog/app/components/Navbar.tsx、packages/tod-blog/components/Navbar、packages/tod-blog/styles/globals.css、packages/tod-blog/app/cv | 建置後：1. out/cv.html 剛好一個 h1，而且不在 nav 裡。2. out/index.html 與 out/cv.html 含 `<html lang="zh-Hant-TW"`。3. `grep -rl tod-blog-docusaurus packages/tod-blog/out --include=*.html` 沒有輸出。4. 在瀏覽器讀取 out/cv.html，html 的 scroll-padding-top 計算值大於 Navbar 的高度。5. `grep -n metadataBase packages/tod-blog/app/layout.tsx` 有輸出 |
| 1.4 | check-articles.mjs：實作驗收第 1 到 4 條，每個失敗印出檔名與不符的項目。腳本直接用 vfile-matter 讀 content，不 import lib/articles.ts，路徑以腳本所在位置推算，從 repo root 或套件目錄執行都可以 | packages/tod-blog/scripts/check-articles.mjs | 在還沒有文章頁的 out 上執行，結束碼不是 0，而且印出缺少的 40 個 slug。其餘規則在 2.R 以故意弄壞的方式驗證 |
| 1.R | 審查 1.1 到 1.4 | 唯讀 | 1. 重跑上面全部指令並附輸出。2. 抽 css-guildline-and-stylelint、dayjs-01、web-developer-roadmap-2020 三篇，用 `git diff --no-index` 對照原檔，逐行確認差異屬於 C1 到 C9。3. pnpm -F articles build 與 pnpm -F leetcode test 結束碼為 0 |

## Phase 2：頁面與檢查

2.1 與 2.2 可以同時進行。2.3 要等這兩項完成，因為檢查腳本需要文章頁與 sitemap 都存在。

| 編號 | 任務 | 檔案範圍 | 驗收 |
| --- | --- | --- | --- |
| 2.1 | 「關於」頁、兩個類別頁、文章頁與 articles 的 layout。文章頁在 server component 裡使用 MarkdownRenderer，由 generateMetadata 輸出 FR3 的欄位；layout 依 D13 與 D16 掛上 Google Analytics、設定字型與對齊 | packages/tod-blog/app/articles、packages/tod-blog/components/SectionArticles、packages/tod-blog/components/ArticleTabs、packages/tod-blog/lib/metadata.ts、packages/tod-blog/vercel.json | 1. pnpm -F tod-blog build 結束碼為 0，out/articles 有 43 個 html 檔。2. 依序刪掉一篇的 date、把 title 改成數字，每次建置都失敗，錯誤訊息含檔名與欄位名稱。再從 articles-index.json 刪掉一個 slug、在一篇加上標籤表沒有的標籤，每次建置都失敗，並印出該 slug 或標籤。之後全部還原。3. out/articles/reflections.html 含 G-XZM21RRKT4，out/index.html 不含。4. `grep -rn "use client" packages/tod-blog/app/articles` 沒有輸出，因為讀取 ?tag= 的列表放在 packages/tod-blog/components |
| 2.2 | 新增 app/sitemap.ts，移除 next-sitemap、next-sitemap.config.js 與 postbuild，並刪除 .gitignore 裡 public/sitemap.xml 與 public/sitemap-0.xml 兩行。public/robots.txt 保留，內容不變 | packages/tod-blog/app/sitemap.ts、packages/tod-blog/next-sitemap.config.js、packages/tod-blog/package.json、pnpm-lock.yaml、.gitignore | 1. 刪除 out 與 public 裡的 sitemap 檔後建置，out/sitemap.xml 含 45 個 `<loc>`。2. `git grep -n next-sitemap -- . ':!specs' ':!pnpm-lock.yaml' ':!.agents' ':!packages/articles' ':!packages/tod-blog/content'` 沒有輸出。3. out/robots.txt 的 Sitemap 行是 `https://tod-blog.vercel.app/sitemap.xml` |
| 2.3 | 合併 2.1 與 2.2，在 CI 的 tod-blog 建置步驟後面加上 check-articles.mjs | .github/workflows/ci.yml | 1. 本機先建置再執行 node packages/tod-blog/scripts/check-articles.mjs，結束碼為 0。2. 分支 push 後 CI 全綠，log 裡有這個步驟 |
| 2.R | 審查 Phase 2 | 唯讀，暫時的破壞要還原 | 1. 驗收第 1 到 5 條逐條附輸出。2. 分別弄壞一個頁內連結、刪掉一張圖片、在內文加入第二個 H1、在段落加入不成對的 `**`、把 2023-result 改由 client component 渲染，check-articles.mjs 每次都以非 0 結束。3. 用 Playwright 開啟 dayjs-01 與 css-guildline-and-stylelint 的匯出頁，淺色與深色主題的內文對比都不低於 4.5:1。4. 在 css-guildline-and-stylelint 點「OOCSS 和 BEM」連結，標題上緣的 y 座標大於 Navbar 底部。5. 停用 JavaScript 後，頁面文字仍含每個程式碼區塊的內容。6. 在 dayjs-01 與 css-guildline-and-stylelint 讀取段落與程式碼的計算值：font-family 不含 Caveat，text-align 是 start 或 left，內文連結的 text-decoration-line 是 underline |

「關於」頁、類別頁與文章頁的視覺由 owner 在分支的 Preview 部署上驗收，通過後才合併 PR A。

## Phase 3：上線與關閉舊站

這個 Phase 依序執行。3.2 與 3.3 刪除後舊站不再提供服務，執行前都要取得 owner 同意。

| 編號 | 任務 | 檔案範圍 | 驗收 |
| --- | --- | --- | --- |
| 3.1 | PR A 合併後，確認正式站已經更新 | 唯讀 | 1. 40 個文章網址、/articles/about 與兩個類別頁在正式站都回 200，/articles 回 308。2. `https://tod-blog.vercel.app/sitemap.xml` 回 200，含 45 個 `<loc>`。3. 41 張圖片在正式站都回 200 |
| 3.2 | owner 在 Vercel 後台刪除 tod-blog-docusaurus 專案。這一步需要 owner 的帳號，agent 不代做 | 無 | `curl -s -o /dev/null -w '%{http_code}' https://tod-blog-docusaurus.vercel.app/` 輸出 404 |
| 3.3 | 再跑一次 compare-articles.mjs，結束碼為 0 之後，刪除 packages/articles 與 compare-articles.mjs，並清掉其他引用：CI 的 Build articles 步驟、eslint 的忽略路徑、tsconfig.base.json 的 reference、.claude/settings.json 的兩條 deny、MarkdownRenderer.stories.tsx 註解裡的來源路徑。兩處要改成新位置，不能只刪除：writing-standards.md 的排除範圍改成 packages/tod-blog/content，AGENTS.md 的文章檢查改成建置 tod-blog 後執行 check-articles.mjs。specs/ui-library 裡要求 articles build 的驗收，以及把遷移寫成未來工作的段落，改成現況 | 左列檔案與 pnpm-lock.yaml | 1. packages/articles 資料夾不存在，包含未進版控的 build 與 .docusaurus。2. `git grep -nIi -e docusaurus -e packages/articles -e '-F articles' -- . ':!specs' ':!.agents/research' ':!.agents/skills' ':!pnpm-lock.yaml' ':!packages/tod-blog/scripts/check-articles.mjs'` 沒有輸出。3. `git grep -n "articles build" -- specs/ui-library/spec.md` 沒有輸出，specs/ui-library/plan.md 的執行紀律也不再要求 articles build。4. `grep -c packages/tod-blog/content .agents/docs/writing-standards.md` 與 `grep -c check-articles.mjs AGENTS.md` 都不是 0。5. pnpm install --frozen-lockfile 結束碼為 0。6. 分支 push 後 CI 全綠 |
| 3.4 | owner 在 Google Search Console 提交新的 sitemap。這一步需要 owner 的帳號，agent 不代做 | 無 | Search Console 的 sitemap 狀態顯示成功，已發現 45 個網址 |
| 3.R | 審查 Phase 3，並更新 spec 的狀態行 | specs/articles-migration | 驗收第 1 到 9 條逐條附輸出。第 5 條引用 3.3 刪檔前的執行結果 |

3.4 只依賴 3.1，可以與 3.2、3.3 同時進行。3.2 之前發現新站有問題時，舊站仍在運作，直接修正新站即可。3.2 之後需要恢復舊站時，要在 Vercel 重新建立專案，並從 git 取回 packages/articles。

## 里程碑與依賴

```text
開工條件（packages/ui Phase 3 與 Phase 6 的配色）
   │
   ├─> 1.1 內容 ─┬─> 1.4 檢查腳本 ─┐
   ├─> 1.2 資料 ─┘                 ├─> 1.R ─┬─> 2.1 頁面 ────┬─> 2.3 CI ─> 2.R ─> owner 視覺驗收 ─> PR A
   └─> 1.3 版面 ───────────────────┘        └─> 2.2 sitemap ─┘                                       │
                                                                                                     v
                                                   3.R <─┬─ PR B <─ 3.3 刪除 <─ 3.2 關閉舊站 <─┬─ 3.1 正式站
                                                         └─ 3.4 Search Console <───────────────┘
```

可以平行的有三組：1.1、1.2、1.3；2.1、2.2；3.4 與 3.2、3.3。其餘依箭頭順序執行。
