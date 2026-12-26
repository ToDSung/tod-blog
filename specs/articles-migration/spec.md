# Spec: articles 內容遷入 tod-blog

Status: Approved（2026-12-23，實作中）
執行計畫：[plan.md](plan.md)

## 1. 目標與定位

把 packages/articles 的文章搬進 packages/tod-blog，讓讀者在同一個網站看到首頁、履歷與文章，之後只維護一套 Next.js 靜態站。

文章放在 packages/tod-blog/content，網址在 `https://tod-blog.vercel.app/articles` 底下。舊站指 Docusaurus 站 `https://tod-blog-docusaurus.vercel.app/`，原始碼是已刪除的 packages/articles，外觀、導覽與 SEO 設定都和主站分開。

三件事影響設計優先序：

- 文章搬完後關閉舊站，舊網址不轉址。新站不必為了相容舊網址而保留舊的路徑或設定。
- 文章內容要逐字保留。這次只改語法與連結，不改寫文章。
- 正確性由機器檢查。與 packages/ui 相同，這個 repo 的程式碼不做逐行人工審查，見 specs/ui-library/spec.md 第 1 節。

## 2. Decision Log

| # | 決策 | 理由 |
| --- | --- | --- |
| D1 | 新網址一律是 `/articles/<slug>`，不含分類。slug 等於舊網址的最後一段，大小寫不變 | 文章換類別時網址不會變。40 個 slug 目前沒有重複 |
| D2 | 舊網址不轉址，文章搬完後關閉舊站 | 舊站不再需要維護，Docusaurus 與它的 Vercel 專案可以整個移除。舊站 sitemap 裡的 57 個網址會失效，外部連結與搜尋結果不會帶讀者到新站 |
| D3 | 40 篇文章全部搬。docs/README.md 不是文章，不搬。「關於」頁的自我介紹另外寫在 content/articles-intro.md | README.md 是舊站首頁，沒有 title，也沒有日期 |
| D4 | 文章放在 packages/tod-blog/content/articles，檔名就是 slug，frontmatter 不寫 slug | 檔案系統保證 slug 不重複，也不會有檔名與 slug 不一致的情況 |
| D5 | frontmatter 固定五個欄位：title、description、date、tags、related，全部必填。欄位缺少或型別錯誤時，建置失敗並印出檔名 | 列表、SEO 與 sitemap 都依賴這些欄位。舊站允許缺漏，結果 8 篇沒有日期、6 篇的搜尋摘要只是一個小標題、2 篇的搜尋摘要只是一個日期 |
| D6 | 頁面用 title 產生唯一的 h1，內文不寫 H1。Navbar 的站名改成非標題元素 | 遷移前 41 個檔案中 16 個的內文有 H1、25 個沒有，css-guildline-and-stylelint 有 4 個；當時 Navbar 也是 h1。照原樣輸出時，每頁 h1 的數量從 1 到 5 不等 |
| D7 | 不相容的語法在內容端改掉，不擴充 MarkdownRenderer | 會掉的標籤只有 `<b>` 8 對與 `<a name>` 18 個，集中在 4 篇。開放 raw HTML 需要多一個 parser 與 sanitizer，而且違反 specs/ui-library/spec.md 的 FR1 |
| D8 | 41 張 imgur 圖片下載進 packages/tod-blog/public/article-images，以 slug 分資料夾 | 合計約 1.4 MB，最大一張 121 KB，放進 repo 的成本低，文章也不再依賴第三方圖床。不放在 public/articles，因為匯出時 Next.js 會在 out/articles 建立同名資料夾放 RSC 檔案 |
| D9 | MarkdownRenderer 只在 server component 裡使用 | HTML 註解在這個條件下不會進入匯出檔。改由 client component 傳入字串時，原始 Markdown 會連同註解送到瀏覽器，2023-result 的註解裡有沒公開的段落 |
| D10 | frontmatter 用 vfile-matter 解析 | 它以 yaml 2 解析，與 react-markdown 同屬 unified 生態。gray-matter 停在 4.0.3，依賴舊版 js-yaml |
| D11 | sitemap 改用 app/sitemap.ts，移除 next-sitemap、它的設定檔與 postbuild | next-sitemap 在 out 產生之後才寫進 public，所以乾淨建置的 out 沒有 sitemap，正式站的 /sitemap.xml 是 404。兩者並存時還會互相覆蓋 |
| D12 | 標籤用 query string 過濾：/articles/tech?tag=css 在類別頁上只留下有這個標籤的文章。頁面上只有連結，沒有另外的 Filter 控制項。標籤的顯示名稱與 slug 寫在 content/articles-index.json | 讀者看完一篇，點標籤就能找到類似的文章，網址也能直接分享。靜態匯出在建置時讀不到 query string，所以由瀏覽器端的 JavaScript 過濾，HTML 本身永遠含有整個類別的文章。slug 用英文，網址就不含中文 |
| D13 | 沿用舊站的 Google Analytics ID G-XZM21RRKT4，用 next/script 掛在 app/articles/layout.tsx | 流量資料可以前後連續比較，直接進入首頁或履歷頁時不載入追蹤碼。next/script 是 Next.js 內建，不必新增套件 |
| D14 | 關閉舊站後刪除整個 packages/articles | 舊站關閉後沒有任何東西使用它，同一份文章留兩份會各自被修改 |
| D15 | 新站先上線並驗證，再關閉舊站、刪除 packages/articles，分成兩個 PR | 兩個站都從 main 部署（2026-12-23 查 GitHub deployments）。先關舊站會有一段時間讀不到文章 |
| D16 | 文章區域在 app/articles/layout.tsx 設定自己的字型與靠左對齊，不沿用 root layout 的 Caveat 與 text-justify | 手寫字型會套到內文，左右對齊會套到內文與程式碼。只改文章區域時，首頁與履歷頁的字型與對齊不變 |
| D17 | 文章分成「有感而發」與「技術筆記」兩類，各有一頁：/articles/reflections 與 /articles/tech。分頁籤依序是「有感而發」「技術筆記」「AI 小說」「關於」。「AI 小說」/articles/novels 不屬於本案的 40 篇文章，內容由 import-novels.mjs 匯入。自我介紹放在「關於」頁 /articles/about。/articles 沒有頁面，由 repo 根目錄的 vercel.json 永久轉址到 /articles/reflections。兩個類別頁都依日期從新到舊排序。文章屬於哪一類寫在 content/articles-index.json | 兩類文章的讀者不同，分開後每頁更短，也能各自分享。文章清單直接連到類別頁，讀者不必多點一次就看得到文章。靜態匯出不套用 next.config.js 的 redirects，所以轉址寫在 vercel.json。類別集中在一個檔案，漏列文章時建置就會失敗 |
| D18 | 兩類用不同的版面：技術筆記只列標題，有感而發附上開頭文字 | 查技術的人看標題就能判斷，讀隨筆的人要先看到語氣 |
| D19 | 文章的關聯由寫作者讀過內文後寫在 frontmatter 的 related，只寫在較新的那一篇，兩篇的頁面都顯示對方。沒有相關文章時寫空陣列 | 標籤相同的文章不一定談同一件事，用標籤推算會連到不相關的文章。只寫一邊時，新增文章不必修改舊文章，兩邊也不會不一致。欄位必填，漏寫時建置就會失敗 |

## 3. 遷移前的盤點

本節記錄遷移前的 packages/articles 與 tod-blog，用來核對內容修改。原始檔已從 repo 刪除，要看時執行 `git show a41633c:packages/articles/<原始檔路徑>`，a41633c 是刪除前的最後一個 commit。

以下數字在 2026-12-25 以腳本掃過全部 Markdown 檔取得，檔案清單與 `git ls-files 'blog/*.md' 'docs/*.md'` 一致，共 41 個。舊網址與線上 sitemap 比對，41 個全部相符。

### 舊網址的產生規則

- docs 的 routeBasePath 是 `/`（docusaurus.config.mjs:47），所以網址是 `/<資料夾>/<檔名或 slug>`。檔名開頭的數字會被去掉：docs/css/30-css-best-practice.md 的網址是 `/css/css-best-practice`。frontmatter 有寫 slug 時以 slug 為準。
- blog 的網址是 `/blog/<slug>`，不含資料夾名稱。three-years.md 的 slug 自己寫了 experience/，所以網址是 `/blog/experience/three-years`。
- sidebars.js 只設定自動產生側欄，不影響網址。
- 線上 sitemap 有 57 個網址：41 個內容頁、5 個 blog 與標籤索引頁、11 個標籤頁。索引頁是 /blog、/blog/page/2、/blog/archive、/blog/tags、/tags。標籤頁是 /blog/tags/experience、/blog/tags/murmur，以及 `/tags/` 底下的 bath、component、css、experience、frontend、心理學、情感、療癒、阿德勒。

### 文章清單與新舊對照

原始檔路徑省略 packages/articles/。日期欄標 git 的 8 篇，原本沒有 date，填的是檔案首次 commit 的日期。「修改」欄的代號見下一小節，C1 每篇都有，不重複列出。

| 原始檔 | 舊網址 | 新網址 | 標籤 | date | 修改 |
| --- | --- | --- | --- | --- | --- |
| blog/experience/back-to-work.md | /blog/back-to-work | /articles/back-to-work | 職涯、人際關係 | 2024-10-23 | 無 |
| blog/experience/career-shift-2026.md | /blog/career-shift-2026 | /articles/career-shift-2026 | AI、職涯 | 2026-02-01 | 無 |
| blog/experience/talk-to-myself.md | /blog/talk-to-myself | /articles/talk-to-myself | 職涯、自我對話 | 2023-08-09 | 無 |
| blog/experience/three-years.md | /blog/experience/three-years | /articles/three-years | 職涯、面試 | 2022-08-21 | C2 C6 C8 |
| blog/experience/workspace-and-interpersonal.md | /blog/workspace-and-interpersonal | /articles/workspace-and-interpersonal | 職涯、團隊合作、人際關係、情緒 | 2023-05-05 | 無 |
| blog/memory/mother.md | /blog/mother | /articles/mother | 家人 | 2023-10-09 | 無 |
| blog/murmur/2023-result.md | /blog/2023-result | /articles/2023-result | 年度回顧、家人、職涯、自我對話 | 2023-10-22 | 無 |
| blog/murmur/2024-result.md | /blog/2024-result | /articles/2024-result | 年度回顧、職涯、自我對話 | 2025-02-03 | 無 |
| blog/murmur/ai-anxiety-2026.md | /blog/ai-anxiety-2026 | /articles/ai-anxiety-2026 | AI、職涯、情緒 | 2026-01-25 | 無 |
| blog/murmur/fourth-starter-and-haters.md | /blog/fourth-starter-and-haters | /articles/fourth-starter-and-haters | 觀賽心得、情緒 | 2026-03-08 | 無 |
| blog/murmur/people-who-left.md | /blog/people-who-left | /articles/people-who-left | 人際關係、情緒 | 2025-08-03 | 無 |
| blog/murmur/second-adulthood.md | /blog/second-adulthood | /articles/second-adulthood | 自我對話 | 2025-01-23 | 無 |
| blog/murmur/thirty-not-yet-established.md | /blog/thirty-not-yet-established | /articles/thirty-not-yet-established | 職涯、人際關係、自我對話 | 2025-08-31 | 無 |
| blog/murmur/thoughts-on-championship.md | /blog/thoughts-on-championship | /articles/thoughts-on-championship | 觀賽心得、自我對話 | 2025-11-16 | 無 |
| blog/murmur/untitled-20260301.md | /blog/untitled-20260301 | /articles/untitled-20260301 | 家人、職涯、自我對話 | 2026-03-01 | 無 |
| blog/murmur/want-or-need.md | /blog/want-or-need | /articles/want-or-need | 自我對話 | 2024-03-15 | 無 |
| blog/murmur/who-am-i-in-ai-era.md | /blog/who-am-i-in-ai-era | /articles/who-am-i-in-ai-era | AI、職涯、自我對話 | 2026-04-05 | 無 |
| docs/bath-thinking/001-what-is-purpose-in-my-life.md | /bath-thinking/001-what-is-purpose-in-my-life | /articles/001-what-is-purpose-in-my-life | 洗澡隨筆、自我對話 | 2022-03-27 | 無 |
| docs/bath-thinking/002-plz-stop-tasking-salary.md | /bath-thinking/002-plz-stop-tasking-salary | /articles/002-plz-stop-tasking-salary | 洗澡隨筆、職涯、人際關係 | 2022-09-12 | 無 |
| docs/bath-thinking/003-do-not-eager-to-do-something.md | /bath-thinking/003-do-not-eager-to-do-something | /articles/003-do-not-eager-to-do-something | 洗澡隨筆、職涯、情緒、團隊合作 | 2023-02-11 | 無 |
| docs/bath-thinking/004-avoid-complain.md | /bath-thinking/004-avoid-complain | /articles/004-avoid-complain | 洗澡隨筆、情緒、人際關係 | 2023-03-05 | 無 |
| docs/bath-thinking/005-age-and-ability.md | /bath-thinking/005-age-and-ability | /articles/005-age-and-ability | 洗澡隨筆、團隊合作、自我對話 | 2023-03-13 | 無 |
| docs/bath-thinking/006-what-is-the-target.md | /bath-thinking/006-what-is-the-target | /articles/006-what-is-the-target | 洗澡隨筆、職涯、自我對話 | 2024-05-08 | 無 |
| docs/books/adeler-in-life.md | /books/adeler-in-life | /articles/adeler-in-life | 閱讀心得、人際關係、自我對話 | 2025-02-17 | C2 |
| docs/books/the-season-of-blooming-youth.md | /books/the-season-of-blooming-youth | /articles/the-season-of-blooming-youth | 閱讀心得、人際關係 | 2025-03-23 | C2 |
| docs/books/there-is-a-kind-of-work-called-life.md | /books/there-is-a-kind-of-work-called-life | /articles/there-is-a-kind-of-work-called-life | 閱讀心得、職涯、自我對話 | 2023-09-04（git） | C2 C4 |
| docs/common/mental-model.md | /common/mental-model | /articles/mental-model | 程式碼品質 | 2024-06-30 | C2 |
| docs/common/scrum.md | /common/scrum | /articles/scrum | 團隊合作 | 2024-09-30 | C2 |
| docs/common/web-developer-roadmap-2020.md | /common/web-developer-roadmap-2020 | /articles/web-developer-roadmap-2020 | 翻譯筆記 | 2021-01-01 | C2 C7 C9 |
| docs/css/30-css-best-practice.md | /css/css-best-practice | /articles/css-best-practice | CSS、程式碼品質、翻譯筆記 | 2022-01-13（git） | C2 |
| docs/css/css-guildline-and-stylelint.md | /css/css-guildline-and-stylelint | /articles/css-guildline-and-stylelint | CSS、程式碼品質、翻譯筆記 | 2022-01-13（git） | C2 C3 C5 |
| docs/css/css-in-js-through-analysis.md | /css/css-in-js-through-analysis | /articles/css-in-js-through-analysis | CSS、元件、翻譯筆記 | 2022-01-13（git） | C2 C7 |
| docs/experience/code-review.md | /experience/code-review | /articles/code-review | 團隊合作、程式碼品質 | 2024-01-31 | 無 |
| docs/experience/component-development.md | /experience/component-development | /articles/component-development | 元件、CSS、團隊合作 | 2024-01-31 | C2 |
| docs/interview/interview-2022.md | /interview/interview-2022 | /articles/interview-2022 | 職涯、面試 | 2022-08-28 | C2 C6 C8 |
| docs/interview/interview-2024.md | /interview/interview-2024 | /articles/interview-2024 | 職涯、面試 | 2024-09-24 | 無 |
| docs/openSource/dayjs-01.md | /openSource/dayjs-01 | /articles/dayjs-01 | 原始碼閱讀 | 2022-01-13（git） | C2 C4 C7 |
| docs/openSource/lodash-IsEmpty.md | /openSource/lodash-IsEmpty | /articles/lodash-IsEmpty | 原始碼閱讀 | 2022-05-24（git） | C2 C4 |
| docs/seo/google-console.md | /seo/google-console | /articles/google-console | SEO | 2022-04-29（git） | C2 C7 C8 |
| docs/seo/seo-basic.md | /seo/seo-basic | /articles/seo-basic | SEO | 2022-01-13（git） | C2 C9 |
| docs/README.md | / | /articles/about | 無 | 無 | 內文不搬，「關於」頁的自我介紹另外寫 |

舊網址欄用來核對文章是否都搬到，不是轉址表。其餘 16 個舊網址是 5 個索引頁與 11 個標籤頁，新站沒有對應的頁面。舊站另有 /blog/rss.xml 與 /blog/atom.xml，不在 sitemap 裡。

### 遷移前的 frontmatter

- title：40 篇都有，README.md 沒有。interview-2024.md 的 title 結尾多一個空白。
- date：32 篇有，8 篇沒有。
- tags：31 篇有，值共 10 種。
- slug：26 篇有。
- sidebar_position：只有 README.md 有。
- description：沒有任何檔案有。舊站取內文第一段當摘要，因此 three-years、workspace-and-interpersonal、adeler-in-life、there-is-a-kind-of-work-called-life、dayjs-01、seo-basic 的摘要分別是「起源」「原文」「觀瞻」「觀瞻」「筆者小牢騷」「Origin」，back-to-work 與 want-or-need 的摘要是內文開頭的日期。

### 內容修改清單

除了下列修改，文章內容必須與原檔逐字相同。行號是 packages/articles 裡原始檔的行號。

| 代號 | 修改 | 數量與位置 |
| --- | --- | --- |
| C1 | frontmatter 改寫成第 5 節的格式 | 40 篇 |
| C2 | 刪除內文第一個 H1，標題改由 title 提供。three-years、interview-2022 與 books 三篇的 H1 與 title 用字不同，以 title 為準 | 16 篇各 1 行 |
| C3 | 從第 19 行起，每個標題降一級 | css-guildline-and-stylelint.md 27 行 |
| C4 | `<b>文字</b>` 改成 `**文字**` | 8 對：dayjs-01.md:37、38、39、56、143；lodash-IsEmpty.md:70、166；there-is-a-kind-of-work-called-life.md:16 |
| C5 | 刪除 `<a name="…"></a>`，第 81 行的連結改成 `#oocss-和-bem` | css-guildline-and-stylelint.md 18 個標籤、1 個連結 |
| C6 | 刪除 `<!--truncate-->` | 2 個：three-years.md:18、interview-2022.md:11 |
| C7 | 圖片網址改成 `/article-images/<slug>/<原檔名>` | 41 張：web-developer-roadmap-2020 29、google-console 7、dayjs-01 4、css-in-js-through-analysis 1 |
| C8 | 站內連結改成新網址 | 3 個：three-years.md:21、interview-2022.md:15、google-console.md:13 |
| C9 | 修正原本就顯示錯誤的語法 | 3 處，修改後的文字見下方 |
| C10 | 英文專有名詞改用官方的大小寫與拼法，例如 github 改成 GitHub、NextJs 改成 Next.js。程式碼、引用文章的標題、react-aria 與 dayjs 這類套件名，以及 podcast 這類普通名詞不改 | 21 篇 154 處，包含 title 與 description |

C9 修改後的文字：

```text
web-developer-roadmap-2020.md:28   語意化版本：<https://semver.org/lang/zh-TW/>，
web-developer-roadmap-2020.md:128  樣板字面值 Template literals `` `${}` ``
seo-basic.md:45                    ```html
```

第 28 行原本把全形逗號吃進連結，第 128 行的反引號不成對，htmlembedded 不是 CodeBlock 支援的語言。行首的縮排與清單符號不變。

google-console.md:13 指向更早的網域 tod-blog-wlunareve.vercel.app 的 seo_basic，改指 /articles/seo-basic。

其餘 7 個 HTML 註解原樣保留：web-developer-roadmap-2020.md 5 個、2023-result.md 2 個。依 D9，它們不會出現在匯出檔。

41 個檔案都沒有 admonition、import、JSX 元件、mermaid、自訂標題 id、表格、註腳、任務清單與數學式。程式碼以外的大括號只出現在 lodash-IsEmpty.md:60 與 web-developer-roadmap-2020.md:128，舊站的 MDX 會把它們當成運算式而不顯示，MarkdownRenderer 會照原字顯示。

### MarkdownRenderer 實測

2026-12-23 在 commit f65f485 加上 Phase 3 未提交檔案的複本裡，用真的元件把當時的 28 個檔案匯出成靜態頁，再與原始檔比對。其餘 13 篇沒有原始 HTML、圖片與程式碼區塊，由驗收第 2 條檢查。實測結果：

- 可見文字、41 張圖片與 53 個程式碼區塊全部保留，內文沒有殘留的 `**`。
- 行內 HTML 標籤會被移除，標籤之間的文字保留。獨立成塊的 HTML 會連同文字一起消失，例如 `<div>文字</div>` 輸出空字串。這 28 個檔案裡獨立成塊的 HTML 只有註解與空的 `<a name>`，所以目前沒有遺失文字。
- css-guildline-and-stylelint.md:81 的 `#oocss-and-bem` 確實失效。它指向第 132 行的 `<a name>`，這個標籤被移除，而第 134 行標題的 id 是 oocss-和-bem。這是 28 個檔案裡唯一失效的頁內連結。
- 169 個標題裡，h2 到 h6 的 150 個 id 與 Docusaurus 相同，內文的 H1 在 Docusaurus 沒有 id。C3 只改層級，不影響 id。
- 「```javascript=」這類帶等號的語言標記會正確上色，不必修改。

### tod-blog 現有版面的影響

同一次實測裡，現有的版面有五個問題：

- 系統設為淺色時，內文對比只有 1.07，幾乎看不見，因為頁面底色固定是深色，文字顏色卻跟著主題變。
- 英數字套用手寫字型 Caveat。
- 內文與程式碼都繼承 text-justify。
- 點擊頁內連結後，標題會被 52px 高的固定 Navbar 蓋住。
- styles/globals.css 的 `a { text-decoration: none }` 不在任何 layer 裡，會蓋掉內文連結的底線。

第一項由 packages/ui 的 Phase 6 處理，本案的開工條件會檢查它是否已經修好。其餘四項由本案處理。

## 4. 技術棧與版本

| 用途 | 套件 | 版本 | 備註 |
| --- | --- | --- | --- |
| 網站 | next | 16.5.3 | 2026-12-23 實測安裝版本，output 是 export |
| Markdown | @tod-workspace/ui 的 MarkdownRenderer | workspace | 內含 react-markdown ^10.1.0 與 remark-gfm ^4.0.1 |
| frontmatter | vfile-matter | 5.0.1 | 2026-12-23 查 npm，新增的相依套件 |
| frontmatter | vfile | 6.0.3 | vfile-matter 要傳入 VFile 物件，所以列為直接相依 |
| 檢查腳本 | node-html-parser | 見 package.json | devDependency，check-articles.mjs 用它解析匯出的 HTML |
| 檢查腳本 | marked | 見 package.json | devDependency，check-articles.mjs 用它取出來源的文字，與 MarkdownRenderer 的 parser 互相獨立 |
| sitemap | Next.js 內建的 app/sitemap.ts | 隨 next | 取代 next-sitemap 4.2.3 |
| 移除 | Docusaurus 相關套件 | ^3.10.2 | 隨 packages/articles 一起刪除 |

## 5. 架構

### 目錄

只列文章用到的檔案，小說的檔案見 .agents/docs/writing-articles.md。

```text
packages/tod-blog/
├── app/
│   ├── articles/
│   │   ├── layout.tsx          # Google Analytics、字型、對齊與總寬
│   │   ├── about/page.tsx      # 關於
│   │   ├── tech/page.tsx       # 類別頁：技術筆記
│   │   ├── reflections/page.tsx # 類別頁：有感而發
│   │   ├── [slug]/page.tsx     # 文章
│   │   └── components/
│   │       ├── ArticleGrid.tsx # 文章頁與小說頁共用的兩欄版面
│   │       └── SectionPage.tsx # 兩個類別頁共用
│   └── sitemap.ts
├── content/
│   ├── articles-index.json     # 類別與標籤表
│   ├── articles-intro.md       # 「關於」頁的自我介紹
│   └── articles/<slug>.md      # 40 個檔案
├── components/
│   ├── ArticleTabs/            # 類別、小說與「關於」頁共用的分頁籤
│   └── SectionArticles/        # 讀取 ?tag= 的列表，client component
├── lib/articles.ts             # 文章的讀取、驗證與排序
├── lib/frontmatter.ts          # 解析 Markdown 檔，文章與小說共用
├── lib/metadata.ts             # 「關於」頁與類別頁的 metadata
├── public/article-images/<slug>/
└── scripts/check-articles.mjs  # 檢查 out，CI 會執行
```

### frontmatter

```yaml
---
title: 簡單閱讀 dayjs
description: 內文第一段文字，最多 120 個字元
date: '2022-01-13'
tags: ['原始碼閱讀']
related: []
---
```

- description 由遷移腳本產生：取第一個不是標題、圖片、引言、清單、HTML 註解，也不是只有日期的段落，去掉 Markdown 語法、把換行換成空格，再截到 120 個字元。例如 web-developer-roadmap-2020.md 要跳過第 8 行的註解，從第 10 行開始取。code-review.md 的內文是一整個編號清單，所以 description 用第一項的第一行。who-am-i-in-ai-era.md 的第一段停在冒號，看不出主題，所以改用內文「其實我是誰的這個議題」那一句的開頭。
- title 沿用舊值，去掉前後空白。
- date 是加引號的 YYYY-MM-DD 字串，讓 YAML parser 不會轉成日期物件。
- tags 寫顯示名稱，至少一個，而且要在標籤表裡。舊站的標籤只有 31 篇有值，bath、Frontend、Experience、Murmur 又看不出內容，所以重新標過，對照見第 3 節。
- related 寫相關文章的 slug，可以是空陣列。挑選的準則見 [.agents/docs/writing-articles.md](../../.agents/docs/writing-articles.md)。
- 類別不寫在 frontmatter，見下一小節。

### 類別與標籤

content/articles-index.json 有兩個部分：

- sections：兩個類別，順序就是頁面上的順序，各自列出文章的 slug。頁面依日期從新到舊排序，日期相同的文章依這裡的先後排列。有感而發（reflections）28 篇，技術筆記（tech）12 篇。
- tags：標籤表，每一筆是英文 slug 與顯示名稱，順序就是頁面上的順序。

標籤共 18 個：CSS、元件、程式碼品質、翻譯筆記、原始碼閱讀、SEO、洗澡隨筆、閱讀心得、觀賽心得、AI、職涯、面試、團隊合作、人際關係、自我對話、情緒、家人、年度回顧。每個標籤至少有兩篇文章，因為只有一篇的標籤找不到類似文章。這一點由寫作者維持，建置不檢查。

以下情況建置失敗，並印出 slug 或標籤名稱：文章沒有列入類別、重複列出、沒有對應的檔案、使用標籤表沒有的標籤、同一篇重複寫一個標籤、標籤表的 slug 或名稱重複，標籤表裡的標籤沒有任何文章，或 related 重複、指向自己、指向不存在的文章。類別與文章共用 /articles/ 底下的網址，所以文章的 slug 不能是分頁籤的 id，也就是 reflections、tech、novels 與 about，違反時建置也會失敗。

讀取 query string 的列表是 client component，只接收標題、slug、日期、摘要與標籤，不接收內文，因為傳給它的資料都會出現在瀏覽器收到的檔案裡，內文含有不公開的 HTML 註解。

lib/articles.ts 是唯一讀取文章的地方，小說由 lib/novels.ts 讀取。「關於」頁、類別頁、文章頁與 sitemap 都從它取得資料，不各自讀檔。

### 靜態匯出的限制

以下都在 2026-12-23 以 Next.js 16.5.3 實測：

- `[slug]` 路由必須有 generateStaticParams，而且不能回傳空陣列，否則建置失敗。dynamicParams 不能設成 true。
- app/sitemap.ts 必須寫 `export const dynamic = 'force-static'`，否則建置失敗。
- 文章輸出成 `out/articles/<slug>.html`，「關於」頁輸出成 out/articles/about.html。沒有 out/articles.html。
- 每篇可以有自己的 generateMetadata，輸出包含 title、description、canonical 與 Open Graph。
- next.config.js 的 redirects 不會套用，但建置只印警告，仍然成功。因此日後需要站內轉址時，不能用建置結果判斷是否有效。
- 不執行 JavaScript 時，HTML 就有全文與程式碼。大部分程式碼的顏色由行內 script 換上。

### 導覽

- Navbar 的「文章清單」連到 /articles/reflections。
- 類別頁、「AI 小說」頁與「關於」頁最上方有四個分頁籤，aria-label 是「文章分頁」：「有感而發」「技術筆記」「AI 小說」「關於」，目前所在的頁面有 aria-current。「關於」頁 /articles/about 的 h1 是「關於」，內容是 articles-intro.md 的全文。
- 類別頁的 h1 是類別名稱，旁邊是篇數，標題下方是「全部」與這個類別用到的標籤，每一個都附上篇數。目前套用的標籤有 aria-current。套用標籤後，篇數與列表一起更新；另一個類別也有這個標籤時，切換類別的連結會帶上同一個 ?tag=。
- ?tag= 的值不在這個類別的標籤裡時，顯示全部文章。
- 技術筆記顯示標題、日期與標籤；有感而發另外顯示 description 的開頭。標題開頭的「<洗澡隨筆>」「<閱讀心得>」與標籤重複，列表上不顯示，文章頁照原樣顯示。
- 日期一律顯示成 YYYY-MM-DD。
- 文章頁顯示標題、日期、標籤，並有一個回到所屬類別頁的連結。每個標籤連到所屬類別頁，並套用該標籤。
- 文章頁列出相關文章的標題與日期，依日期從新到舊排序，不分類別。沒有相關文章時不顯示這一區。
- 文章區域、履歷頁與 Navbar 的內容總寬上限都是 64rem，視窗寬度達到 640px 時左右邊緣對齊。類別頁在桌面版把文章排成兩欄。文章頁在桌面版分成左右兩欄：左欄是標題與內文，右欄是回到類別頁的連結、日期、標籤與相關文章，捲動時固定在 Navbar 下方；手機版的相關文章排在內文之後。
- html 的 scroll-padding-top 大於 Navbar 高度，頁內連結跳轉後標題不會被蓋住。

### 關閉舊站

- 舊站與新站是兩個 Vercel 專案，都連到這個 repo。關閉舊站是在 Vercel 後台刪除 tod-blog-docusaurus 專案，由 owner 操作。
- 新站上線到舊站關閉之間，同一篇文章會在兩個網域各有一份。新站的 canonical 指向自己，搜尋引擎可能暫時收錄兩份，所以兩個步驟之間不要拖長。
- 舊文章的完整歷史留在 git，可以用 `git log -- packages/articles` 查詢。

## 6. 需求

### 功能需求

- FR1：兩個類別頁合計列出 40 篇文章，網址帶有 ?tag= 時，只顯示該類別中有這個標籤的文章。/articles/about 顯示 articles-intro.md 的全文。
- FR2：`/articles/<slug>` 顯示文章全文，標題、內文、圖片與程式碼都與原文一致，只有第 3 節的 C1 到 C10 除外。
- FR3：每個文章頁有自己的 title、description、canonical、og:title、og:description、og:url、`og:type=article` 與 article:published_time。
- FR4：正式站的 /sitemap.xml 列出 `/`、/cv、/articles/about、兩個類別頁與 40 篇文章，共 45 個網址，另外列出 /articles/novels、每本小說與每一章。帶有 ?tag= 的網址不列入，canonical 也指向不帶參數的類別頁，因為內容重複。/survey/react-live 是實驗頁，也不列入。
- FR5：舊站關閉後，repo 裡沒有 packages/articles，CI 與工具設定也不再引用它。
- FR6：frontmatter 不符合第 5 節格式時，pnpm -F tod-blog build 失敗，錯誤訊息包含檔名與欄位名稱。
- FR7：Navbar 的「文章清單」連到 /articles/reflections，正式站的 /articles 永久轉址到同一頁，全站不再有指向 tod-blog-docusaurus.vercel.app 的連結。
- FR8：文章頁列出它的 related，以及 related 裡有它的文章，不重複。

### 非功能需求

- NFR1：不執行 JavaScript 也能讀到文章全文，類別頁則列出該類別的全部文章。
- NFR2：內文在淺色與深色主題的對比都不低於 4.5:1。
- NFR3：頁面語言標示為 zh-Hant-TW，因為 `<html lang='en'>` 與內容不符。瀏覽器會依語言挑選系統的繁體中文字型，所以首頁與履歷頁的中文字型與標點位置也會改變。
- NFR4：匯出檔不包含內容檔裡的 HTML 註解文字。
- NFR5：文章內文與程式碼不使用 Caveat 字型，靠左對齊，內文連結有底線。

## 7. 驗收標準

第 1 到 4 條由 packages/tod-blog/scripts/check-articles.mjs 檢查。執行方式是先跑 pnpm -F tod-blog build，再跑 node packages/tod-blog/scripts/check-articles.mjs，任何一條不符就以非 0 結束。腳本從 content 推算應有的文章、圖片與 sitemap 網址，所以之後新增文章不必改腳本；40 篇與 41 張這兩個固定數字已在刪除舊檔前由第 5 條的比對腳本檢查。檢查「內文」時，只看 MarkdownRenderer 輸出的段落、清單、標題與引言，不看程式碼區塊、script 與 Suspense 用的隱藏 div，因為程式碼裡本來就有 `/**` 這類文字。

第 5 條在刪除舊檔前由 compare-articles.mjs 檢查。它需要原始檔才能比對，所以和 packages/articles 一起刪除。刪除前在 a41633c 執行（2026-12-25），結束碼為 0，C1 到 C9 的數量依序是 40、16、27、8、19、2、41、3、3。C10 在刪除舊檔後才修改，不在這次比對的範圍。

1. 不計 AI 小說的頁面，out/articles 底下剛好有第 3 節表格的 40 個文章頁、兩個類別頁與「關於」頁，而且沒有 out/articles.html。「關於」頁與類別頁各有剛好一個 h1，也都有四個分頁籤的連結。Navbar 的「文章清單」連到 /articles/reflections，vercel.json 只有 /articles 到 /articles/reflections 這一條永久轉址。每個類別頁列出的文章和 articles-index.json 相同，不多也不少，並依日期從新到舊排序。類別頁的 canonical 不帶參數。類別頁與文章頁的標籤連結，等於從 frontmatter 算出的清單，類別頁的標籤連結也含有正確的篇數。「關於」頁含有 articles-intro.md 的全部文字。檢查腳本直接讀索引檔，不使用 lib/articles.ts 的結果。
2. 每個文章頁符合以下各項：
   - 剛好一個 h1，文字等於 title。
   - 每個 `href="#…"` 都有對應的 id。
   - 相關文章的連結等於從 frontmatter 算出的清單。
   - 每個 src 是 /article-images/ 的圖片都存在於 out，全部文章合計 41 張。
   - 不含 i.imgur.com、tod-blog-docusaurus.vercel.app 與 tod-blog-wlunareve.vercel.app。
   - 內文沒有殘留的 `**`。
   - 去掉空白後，頁面文字與來源的全文完全相同，每個程式碼區塊逐行相同，只有 HTML 註解可以不出現。來源有註解以外的原始 HTML 時失敗，因為 MarkdownRenderer 會略過它。
   - 有 FR3 列出的全部 metadata，canonical 是 `https://tod-blog.vercel.app/articles/<slug>`。
3. out/sitemap.xml 剛好有 FR4 列出的網址。
4. content 裡 HTML 註解的每一行非空白文字，在 out 的 html 與 txt 檔都搜尋不到。要逐行搜尋，並先還原 HTML 與 JSON 的跳脫字元，因為跨行的註解在 RSC 資料裡會變成帶 `\n` 的一行。
5. 內容比對腳本列出的內文差異全部屬於 C2 到 C9，每一類的數量等於第 3 節的數字。每篇的 title 等於原檔去掉前後空白後的值。每篇的 date 等於第 3 節的對照表，description 等於依第 5 節規則算出的值。
6. 正式站：`curl -s -o /dev/null -w '%{http_code}' https://tod-blog.vercel.app/sitemap.xml` 輸出 200。同一個指令改查 https://tod-blog.vercel.app/articles 輸出 308。
7. 舊站：`curl -s -o /dev/null -w '%{http_code}' https://tod-blog-docusaurus.vercel.app/` 輸出 404，packages/articles 資料夾不存在。
8. pnpm exec eslint . 沒有輸出，CI 全綠。
9. 在瀏覽器開啟兩個類別頁的每一個 ?tag=，列出的文章等於從 frontmatter 算出的結果。上一頁與下一頁會回到對應的過濾狀態。
10. 「關於」頁、類別頁與文章頁的視覺由 owner 驗收。

## 8. 範圍外

- 側欄、上一篇與下一篇、文章目錄、閱讀時間、編輯連結與站內搜尋。舊站有前五項，由 Docusaurus 主題提供。
- 舊網址轉址。日後要補時，舊網域必須重新掛到一個 Vercel 專案，再用 vercel.json 的 redirects 設定；對照表見第 3 節。
- RSS 與 Atom。舊站的 /blog/rss.xml 與 /blog/atom.xml 會隨舊站關閉。
- 從文章頁用站內連結換到 /cv 時，追蹤碼仍在頁面上，GA4 可能記錄這次換頁。本案不另外阻擋。
- 圖片的 alt。41 張圖的 alt 現在全部空白，補寫需要逐張理解內容，屬於內容編輯。
- 改寫文章、修正錯字，包含 slug 裡的 guildline。
- 自訂網域。
- 同時套用多個標籤。

### 已評估不採用

- 沿用舊路徑，文章直接放在網站 root：`[...slug]` 會與 /cv 等頁面共用第一層網址，新增頁面時要檢查是否與文章分類同名。
- next-sitemap 改輸出到 out：實測會寫入索引檔，並蓋掉 app/sitemap.ts 的結果。
- 在 next.config.js 寫 redirects 接住舊網址：靜態匯出不套用，而且舊網域屬於另一個部署，tod-blog 收不到那些請求。

## 9. 未決事項

- 8 篇補上的日期。其中 5 篇是 2022-01-13，很可能是整批匯入 repo 的日期，實際寫作時間會更早。owner 記得正確日期時，修改該篇 frontmatter 的 date 與第 3 節的對照表。
