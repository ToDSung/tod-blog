# 執行計畫: `packages/ui`

對應 spec：[spec.md](spec.md)。

難度定義：**低** = 機械性、有現成範本可照抄；**中** = 需要組裝與局部判斷、單一套件範圍；**高** = 跨套件接線或無現成範本、錯了會連鎖返工。

執行紀律（每個任務皆適用）：

- 委派 prompt 必含目標動機、機械可查驗收、報告格式。
- 每個 Phase 結束跑一次**新 context 審查**：審查者只拿驗收標準與產出位置。
- 驗證底線：`pnpm exec eslint .` 乾淨、相關 build/測試通過、Storybook story 可渲染；Phase 1.4 之後一律加 `pnpm -F @tod-workspace/ui test` 全綠。
- **測試紀律（spec D11）**：新增匯出元件的 commit 必同時帶 `<元件名>.test.tsx`（vitest + Testing Library）與 `<元件名>.stories.tsx`（至少一個 `Default`，只展示該元件自己的 props，不寫 play function）。委派 prompt 必須把「測試通過」寫進驗收，不接受「元件完成、測試待補」的回報。
- 產碼 skills 已安裝供所有 agent 使用（2026-07-14）：`vercel-react-best-practices`、`vercel-composition-patterns`（React/Next 模式）、`shadcn`（官方，讀 components.json 注入專案 context）。委派實作任務時在 prompt 中提示 agent 觸發對應 skill。
- 每個 Phase 的 .R 審查**必附迴歸快檢**：`pnpm -F @tod-workspace/leetcode test` 與 `pnpm -F articles build` 不退步 — 不要等到 Phase 6 才發現 root 層設定（tsconfig/eslint）壞了其他套件。
- commit 用 Conventional Commits，每個 Phase 至少一個 commit；不可 `--no-verify`。

## Phase 0 — 套件安全更新 ✅（2026-07-13 完成）

- 全 workspace 同 major 升到最新（React 19.2.7、Tailwind 4.3.2、Docusaurus 3.10.2、typescript-eslint 8.63、eslint 9.39、ts-jest 29.4、cypress 13 latest、lint-staged 15 latest、commitlint 19 latest、lodash 4.18 等）。
- 順帶修復 root `eslint.config.mjs` 既有問題（out/.docusaurus 未 ignore、disableTypeChecked 被 languageOptions 覆蓋、spec/test 檔 type-aware 解析失敗）。
- 驗證：eslint 乾淨、leetcode 72/72、tod-blog build + sitemap、articles build 全過。

## Phase 1 — 腳手架與跨套件接線（難度：高） ✅（2026-09-04 完成）

- 1.1 到 1.6 都已落地：套件骨架、tod-blog 接線、Storybook、主題系統與測試地基、CI、元件規範。
- 驗證：1.R 審查通過；審查發現 react-hooks 的 lint 規則沒有生效，已移到 root 設定。

> 高難度原因：tsconfig 專案參照、Tailwind `@source`、transpilePackages、兩份 components.json 的一致性 — 跨 3+ 檔案/套件的一致推理。

| # | 任務 | 驗收 |
| --- | --- | --- |
| 1.1 | 建 `packages/ui` 骨架：package.json（name、subpath exports、**`typecheck` script = `tsc --noEmit`**）、tsconfig（**明確 `composite: false`**）、**root `tsconfig.base.json` references 加入 `packages/ui`**、eslint.config.mjs（比照 leetcode 模式，**含 `.storybook/**`/vitest setup 的 `disableTypeChecked` carve-out**）、`shadcn init -b radix`（或手動 components.json）、globals.css theme、`cn()`、安裝 spec §3 依賴 | `pnpm install` 成功；`pnpm -F @tod-workspace/ui typecheck` 過；`pnpm exec eslint .` 乾淨 |
| 1.2 | tod-blog 接線：transpilePackages、app 端 components.json、`@source` 接線、首個 Button import 進一個頁面 | `pnpm -F tod-blog build` 成功且頁面 HTML 含 button 樣式 |
| 1.3 | Storybook 進駐 `packages/ui`：react-vite、preview 載入 globals.css、**`storybook:build` script**、Button story | `pnpm -F @tod-workspace/ui storybook:build` 成功；Button story 渲染；`pnpm exec eslint .` 乾淨（`.storybook/*.ts` 落在 carve-out 內） |
| 1.4 | **主題系統 + 測試地基**（spec D9/D10/D11）：globals.css 依 spec §4.1 token 層結構建 `professional`（預設，tweakcn 中性 preset 起點）與對照主題 × 亮/暗；`ThemeProvider`/`ThemeToggle`（`src/theme/`）；Storybook globalTypes toolbar（theme + mode 兩個切換器，decorator 掛到 preview）；vitest 三個 project（unit/dom/browser）與 Testing Library 地基、**`test` script**；`ThemeToggle.test.tsx` 與 `theme-tokens.browser.test.tsx` | `pnpm -F @tod-workspace/ui test` 全綠；theme × mode 四種組合下 primary token 的 computed color 各不相同；vitest 版本相容結論回寫 spec §3/§10 |
| 1.5 | **CI workflow**（spec D12）：`.github/workflows/ci.yml` — push/PR 觸發，跑 `pnpm exec eslint .`、ui typecheck、ui test（含 Playwright chromium 安裝）、`storybook:build`、`pnpm -F tod-blog build`、leetcode test、articles build；pnpm + Playwright 快取 | 分支上 CI 全綠；故意弄壞一個 story 驗證 CI 會紅（驗證閘門真的有牙齒後還原） |
| 1.6 | **元件規範落地**（spec D13）：寫 `.agents/docs/ui-conventions.md` + AGENTS.md 路由列；`packages/ui/eslint.config.mjs` 加 `react/function-component-definition`；既有 Button/DropdownMenu/ThemeProvider/ThemeToggle 遷成資料夾結構並改 arrow + `export default`；package.json exports 改指 `*/index.ts` | `pnpm exec eslint .` 乾淨；ui typecheck 過；`pnpm -F @tod-workspace/ui test` 全綠；`pnpm -F tod-blog build` 成功 |
| 1.R | 審查（新 context）：逐條驗收 1.1–1.6 | 每條附實跑證據 |

## Phase 2 — Tier 1 primitives 批次進場（難度：低） ✅（2026-12-22 完成）

- 四批共 30 個元件進場，另加 `IconButton`；`table`、`breadcrumb`、`pagination` 暫緩。Tier 2 的 `TextField` 也已完成。
- 2.R 驗證：109 個 story 在 theme × mode 四種組合下都能渲染，靜態文字對比都在 4.5:1 以上；ui 測試 324 個全過，leetcode 72/72，articles build 通過。
- 測試品質只用 probe 抽查了 Select、Slider、DropdownMenu、Popover、Tabs、Toaster。34 個 probe 漏接 24 個，缺口已補；其餘 25 個元件家族與 `TextField` 還沒驗過。

> 模式已被 Phase 1 驗證後，屬「已解模式批次複製」，可分批執行。每批一個 subagent、一個 commit。

| 批次 | 元件 | 驗收（每批相同） |
| --- | --- | --- |
| 2.a 表單 | button* input label textarea checkbox radio-group select switch slider field input-group | CLI 加入成功；**檔案佈局與匯出形式符合 D13（見 ui-conventions.md §三 後處理步驟）**；每元件 1 個 `<元件名>.test.tsx`（互動元件另測互動行為）與 1 個 `<元件名>.stories.tsx`（至少一個 `Default`）；`pnpm -F @tod-workspace/ui test` 全綠；eslint 乾淨；storybook build 過 |
| 2.b Overlay | dialog sheet popover tooltip dropdown-menu alert-dialog | 同上 |
| 2.c 展示 | card badge avatar alert separator skeleton table（暫緩）accordion tabs progress scroll-area | 同上 |
| 2.d 回饋/導航 | sonner breadcrumb（暫緩）pagination（暫緩）command spinner | 同上 |
| 2.R | 審查（新 context）：抽查 stories 實際渲染與測試涵蓋的行為；**抽 2 元件在對照主題 × dark 下目視/測試檢查 token 覆蓋完整**（新主題最常漏 chart/sidebar 類次要 token） | 附測試輸出 + 主題抽查證據 |

*button 已在 1.2 進場，此處補齊 variant 展示。

## Phase 3 — Markdown 管線（難度：高，本專案核心） ✅（2026-12-23 完成）

- `CopyButton`、`CodeBlock`、`Callout`、`MarkdownRenderer` 都已進場，設計見 spec §5 Tier 2。
- 3.R 驗證：ui 測試 403 個全過，leetcode 72/72，articles 與 tod-blog build 通過。Storybook 的 assets 共 3.4M，沒有 `onig` 或 `.wasm`。靜態匯出的測試頁不執行 JavaScript 也有全文與上色，hydration 沒有警告。
- 只在 Chromium 驗過。複製成功的狀態沒有用螢幕閱讀器實測。
- 遷移 `packages/articles` 時要處理：28 篇都有 front matter，要先拿掉；`css-guildline-and-stylelint.md` 的 `<a name>` 會被略過，頁內連結要改。
- 外觀待 owner 在 Storybook 驗收。

| # | 任務 | 驗收 |
| --- | --- | --- |
| 3.1 | `CopyButton`（中） | `CopyButton.test.tsx`：點擊後 clipboard 內容正確、視覺回饋出現 |
| 3.2 | `CodeBlock`：Shiki fine-grained（`shiki/core` + JS engine + 常用語言：ts/tsx/js/css/html/json/bash/python + 主題亮暗各一）+ CopyButton + 語言標籤（高） | story 含各語言範例；bundle 檢查（Git Bash）：`storybook:build` 後 `ls storybook-static/assets \| grep -i onig` 無結果（未拖入 WASM/Oniguruma），並記錄 `du -sh storybook-static/assets` 於報告 |
| 3.3 | `Callout`：Alert 基底 4 variants（中） | story 含 4 variants；`Callout.test.tsx` 斷言每個 variant 的角色與樣式落點 |
| 3.4 | `MarkdownRenderer`：`Markdown` + remark-gfm + rehype-slug/autolink + `typeset` 樣式 + code→CodeBlock、GitHub alert→Callout 映射（高） | `MarkdownRenderer.test.tsx` 對固定測試文件斷言：`<table>` 存在且列數正確、中文標題元素有 `id` 且錨點 `<a>` 存在、每個 code fence 交給 `CodeBlock` 且語言正確；上色與載入前的純文字由 `CodeBlock.test.tsx` 斷言；grep 確認 `src/composed` 沒有 `dangerouslySetInnerHTML` |
| 3.5 | 遷移煙霧測試：取 `packages/articles/docs/openSource/dayjs-01.md` 原文餵入 MarkdownRenderer story，`blog/` 的文章沒有程式碼區塊 | 渲染無錯、錨點/表格/程式碼正確（為未來 Docusaurus 遷移鋪路） |
| 3.R | 審查（新 context）+ 實際 `pnpm -F tod-blog build` | 逐條附證據 |

## Phase 4 — 已取消（原 Auth 元件，spec D8）

本階段不做登入功能。原任務內容（zod schemas、PasswordInput、Login/Register/Otp 表單、AuthCard）與 RHF+zod+useMutation 模式保留在 research-ui-tooling.md §2/§4，復啟時以該研究 + spec §9 的版本標註直接開新 Phase，毋須重新研究。編號保留不重排，避免既有引用失效。

## Phase 5 — Motion 展示元件（難度：高） ✅（2026-12-22 完成）

- `FadeIn`、`Stagger`、`MotionTabs`、`MotionDialog`、`MotionToast` 都已進場。
- 5.R 驗證：Playwright 實測 toast 連續開關都會自動關閉，焦點會回到觸發按鈕，console 無錯誤。觸控滑動與 Chromium 以外的瀏覽器沒有測。
- 動畫觀感待 owner 在 Storybook 驗收。

| # | 任務 | 驗收 |
| --- | --- | --- |
| 5.1 | `FadeIn` / `Stagger` 輔助 + LazyMotion 評估 | story 渲染；`'use client'` 邊界正確 |
| 5.2 | `MotionTabs`（motion.dev 指南有完整範例） | `MotionTabs.test.tsx`：鍵盤方向鍵切換後 `data-state="active"` 落在正確 tab、focus 不丟失、console 無錯誤；動畫視覺品質由 owner 於 Storybook 驗收（主觀項不由 agent 自評） |
| 5.3 | `MotionDialog` / `MotionToast`：受控 open + `AnimatePresence` + `forceMount`；確認未與 tw-animate-css 雙軌（D7） | 測試斷言關閉後元素**延遲卸載**（exit 動畫生效的機械證據：close 觸發後元素仍在 DOM，動畫結束後移除）；D7 檢查 = 該元素 className 無 `animate-in/out` 系列 |
| 5.R | 審查（新 context）：重點查雙軌動畫與 focus 管理 | 逐條附證據 |

## Phase 6 — 整合驗收（難度：中）

進度：尚未開始，是主線的下一步。第 1 項已有部分內容：`/ui-showcase` 掛了 ThemeToggle，但只展示 `Button` 與 `IconButton`；root layout 還沒掛 `MotionConfig`。`packages/tod-blog` 的 `globals.css` 把頁面底色與文字寫死成深色，亮色模式下 Outline 與 Link 按鈕的字、以及 `MarkdownRenderer` 的內文幾乎看不見，要在這個 Phase 改成跟著主題 token。同檔的 `a { text-decoration: none }` 不在任何 layer 裡，會蓋掉內文連結的底線；`app/layout.tsx` 的手寫字型與 `text-justify` 也會套到內文與程式碼，要一起處理。

1. `/ui-showcase` 頁完整化：分區展示 Tier 1/2/3，**頁首掛 ThemeToggle**，root layout 掛 `MotionConfig reducedMotion='user'`（spec §5 Tier 3）。驗收：頁面包含 spec §5 三個 Tier 各至少 3 個元件實例；`pnpm -F tod-blog build` 過且輸出 HTML 含對應區塊；靜態輸出頁上實際切換主題無 FOUC、token 生效（FR4）。
2. `storybook:build` 產物供 owner 逐元件驗收；owner 簽核清單 = spec §5 全元件 + **professional 主題觀感簽核（D10 微調在此收斂）**（主觀視覺品質在此關把守）。
3. 全套驗證：spec §8 八條全跑，含 CI 綠。
4. 收尾：`/code-review` 跑本分支；更新 AGENTS.md 路由表加入 specs/ 一行（**需 owner 同意**）。

## Phase D — 延後的 major 升級（獨立任務池，與主線解耦）

依風險由低到高，每項獨立 branch + 獨立驗證：

| 項目 | 現況 → 目標 | 風險備註 |
| --- | --- | --- |
| `packages/ui` 的 TypeScript 5.7→6 | 與根層的 6.0.3 對齊 | 低；`packages/ui/tsconfig.json` 的 `baseUrl` 要刪，TypeScript 6 已棄用 |
| `@types/node` 24→26 | 跟著 `.node-version` 的 major 走 | 低 |
| ESLint 9→10 + `@eslint/js` 10 | 等 `eslint-plugin-react`、`eslint-plugin-import`、`eslint-plugin-jsx-a11y` 的 peer 範圍納入 10 | 中；config lookup 改成 from-file |
| TypeScript 6→7（Go 原生） | 等 `typescript-eslint`（目前上限 `<6.1.0`）與 `ts-jest`（目前上限 `<7`）支援 | 高 |
| typed.js 2→3 | 3.0.0 改為 GPL 或商用授權，本 repo 是 MIT | 高；授權問題，不是技術問題 |

## 里程碑與依賴

```
Phase 1 ──> Phase 2 ──> Phase 3 ──┬──> Phase 6
                       Phase 5 ──┘        Phase D（隨時可插隊，獨立 branch）
```

Phase 3/5 在 Phase 2 完成後可**平行**派給不同 subagent（各自獨立目錄，衝突面小；merge 順序 3→5）。Phase 4（Auth）已取消。
