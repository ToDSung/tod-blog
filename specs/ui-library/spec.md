# Spec: `packages/ui` — 共用 UI Library（@tod-workspace/ui）

Status: Phase 1（腳手架、跨套件接線、主題系統、測試地基、CI、元件規範）已完成並通過審查。Phase 2 的四批元件都已進場（`table`、`breadcrumb`、`pagination` 暫緩），並通過 2.R 審查；Tier 2 的 `TextField` 已提前完成。Phase 5 的五個 motion 元件已完成並通過 5.R 審查，動畫觀感待 owner 在 Storybook 確認。Phase 3 的 Markdown 管線（`CopyButton`、`CodeBlock`、`Callout`、`MarkdownRenderer`）已完成並通過 3.R 審查，外觀待 owner 在 Storybook 確認。主線的下一步是 Phase 6。
研究依據：[.agents/research/research-ui-stack.md](../../.agents/research/research-ui-stack.md)、[.agents/research/research-ui-tooling.md](../../.agents/research/research-ui-tooling.md)
執行計畫：[plan.md](plan.md)

## 1. 目標與定位

建立一個 shadcn/ui + Tailwind v4 + motion 的共用元件庫，作為此 monorepo 未來擴展的基礎設施。這是一個**技術展示**專案：每個元件都必須能在 Storybook 中被逐一檢視與驗收。

長期方向（影響設計優先序）：

1. **tod-blog 的文章由 `MarkdownRenderer` 顯示**（見 [specs/articles-migration](../articles-migration/spec.md)）。它不只是展示元件，必須完整支援中文內容、文章裡的程式碼區塊與標題錨點，以及 GFM。
2. 服務對象：**Next.js apps**（tod-blog 與未來新增的 app）。
3. **品質防線是自動化測試，不是人工 review** — 此專案的程式碼不會被逐行人工 review。因此每個元件的正確性必須由機器可跑的測試證明（render 與互動），review 只看驗收證據。這影響所有 Phase 的驗收設計（見 D11/D12）。

## 2. 決策（Decision Log）

| # | 決策 | 理由 |
| --- | --- | --- |
| D1 | 套件升級採「安全更新」：同 major 升到最新（已完成）；major 升級列入獨立任務（見 plan.md Phase D） | 降低與 UI library 主線互相干擾的風險 |
| D2 | Primitive 底層用 **Radix**（shadcn CLI `-b radix`；統一包 `radix-ui`，非舊式 `@radix-ui/react-*`） | motion 官方有 Radix 整合指南；生態與範例最成熟；React 19 相容已驗證 |
| D3 | Storybook **放在 `packages/ui` 內**（`.storybook/` + stories 與元件同目錄） | 單一元件庫不需要獨立殼；官方無「獨立 package」建議 |
| D4 | Markdown 範圍：**GFM + Shiki 語法高亮 + 複製按鈕 + 標題錨點 + Callout**；KaTeX / mermaid 列為未來擴充 | 先做核心、用現成套件組裝 |
| D5 | 套件名 `@tod-workspace/ui`，跟隨 `@tod-workspace/leetcode` 慣例 | monorepo 命名一致性 |
| D6 | 樣式基準：`new-york` style、`cssVariables: true`、OKLCH、`tw-animate-css` | shadcn Tailwind v4 現行預設 |
| D7 | 動畫所有權規則：每個元件**只選一種**進出場機制 —— 一般 overlay（tooltip/popover/dropdown）用 `tw-animate-css` 的 `data-state` CSS；`src/motion/` 的展示型元件用 motion，有退場動畫的（MotionDialog、MotionToast）以 `AnimatePresence` 包住 `open` 時才渲染的內容，MotionDialog 的 Portal 與 MotionToast 的 Root 另加 `forceMount`。禁止同一元素雙軌動畫 | 研究確認兩機制無官方共用指南，混用會雙重動畫 |
| D8 | **Auth 元件本階段取消**（LoginForm/RegisterForm/OtpForm/AuthCard/PasswordInput、input-otp，及其依賴 react-hook-form/zod/resolvers/TanStack Query 一併延後） | 本階段不做登入功能，這些元件與其相依套件都沒有消費者；研究結論（research-ui-tooling.md §2/§4）保留，復啟時直接沿用 |
| D9 | **主題系統**：token 全走 CSS variables 單一機制；多主題以 `[data-theme="<name>"]` 屬性選擇器覆蓋 `:root` token 區塊；dark mode 維持 `.dark` class，與主題**正交**（theme × mode 矩陣，任一主題皆有亮暗兩態）。App 端用 `next-themes`（attribute 模式）掛切換；ui 匯出 `ThemeProvider` 薄包裝 + `ThemeToggle`。Storybook 用 globalTypes toolbar 切換 theme 與 mode | shadcn 官方 theming 模式（cssVariables: true）天然支援多主題覆蓋；next-themes 是 shadcn 官方 dark mode 建議且支援任意 attribute 值、無 FOUC |
| D10 | **預設主題 = `professional`**：低飽和中性色（graphite/slate 系）、OKLCH、克制的 radius 與陰影、明確 foreground/background 對比。以 tweakcn 的中性系 preset（如 Graphite）為起點微調；另附至少一個對照主題（名稱實作時定）證明切換機制成立 | tweakcn 產出即為 `:root` / `.dark` 變數塊，與 D9 架構零轉換成本；中性系起點對內容型網站的長文閱讀最不干擾 |
| D11 | **測試與展示分家**：測試一律寫成 vitest + Testing Library 的測試檔，Storybook 只做元件展示。(a) 元件測試放 `<元件名>.test.tsx`，與元件同目錄，React Testing Library 跑在 jsdom；(b) 需要真實 CSS 的測試（主題 token 矩陣）另存 `*.browser.test.tsx`，跑在 vitest browser mode（Playwright）；(c) 純邏輯（markdown 元件映射等）用 node 環境的單元測試；(d) 每個元件都有 story 且至少含一個 `Default`，展示範圍限於該元件自己的 props，沒有畫面的 provider 類元件除外；story 不寫 play function、不承擔斷言，也不自動變成 render 測試；(e) 不做自動化 a11y 檢查，`@storybook/addon-a11y` 已移除；(f) 統一入口 `pnpm -F @tod-workspace/ui test`，三個 vitest project 一次跑完。視覺回歸（Chromatic / storybook-addon-vis）本階段不做，列未來擴充（§9） | play function 會隨元件與互動情境持續膨脹，且把斷言綁死在展示層，改動 story 就會動到測試。斷言留在 vitest、Storybook 專心當元件目錄之後，兩邊可以各自改而不互相牽動 |
| D12 | **CI 品質閘門**：GitHub Actions workflow（push + PR）跑 eslint / ui typecheck / ui test / storybook build / tod-blog build / leetcode test。CI 是**獨立於產碼 agent 的確定性驗證**，與 plan 的新 context 審查（.R）互補 | 2026 業界對 agent 產碼的共識：驗證者必須與產碼者分離、閘門必須確定性；目前 repo 只有 local hooks，agent 可繞過的面太大 |
| D13 | **元件檔案佈局與撰寫格式**：一個元件一個 PascalCase 資料夾（`Button/Button.tsx` + `Button.stories.tsx` + `index.ts`）；元件、hook、工具函式一律 arrow function；React API 一條一條具名匯入（禁止 `import * as React` 與 `React.` 前綴）；匯出就地寫，主元件 `export default`、其餘 `export const`，禁止檔尾 `export { … };` 區塊；props 型別用 `interface <元件名>Props` 具名宣告並匯出（不寫行內型別、不用 `type`）；props 一律 a-z 排序、事件處理器（`on` 開頭）排在其後，型別宣告、解構參數、JSX 傳值三處同序；複合元件的子元件也是一元件一資料夾，巢狀在家族主元件資料夾底下（`DropdownMenu/DropdownMenuItem/`），家族主元件的 `index.ts` 兼當該家族的 barrel，子元件的 default 與 props 型別都由它轉出，story 與測試則整族共用主元件資料夾裡的那一份。細則與 shadcn 後處理步驟見 [.agents/docs/ui-conventions.md](../../.agents/docs/ui-conventions.md) | shadcn CLI 產出的是 kebab-case 平鋪檔加宣告式 function，兩者都要後處理，所以規範必須連同後處理步驟一起寫下來，否則 Phase 2 批次會照 CLI 原樣進倉。子元件同樣一檔一元件：一個檔塞十五個元件在 review 與定位上都吃虧 |
| D14 | **按鈕 API**：`Button` 的 size 收斂為 `sm` / `md` / `lg`，預設 `md`（移除 `xs`）；icon-only 按鈕獨立成 `IconButton`，`size` 同三階、`aria-label` 型別上必填，內部組合 `Button` 並以 `size-*` + `p-0` 覆蓋高度與內距，variant 沿用 `buttonVariants` | `default` 沒說出大小，`xs` 在 8px 級距上沒有實際用途，icon 尺寸與文字尺寸擠在同一個 union 讓型別無法表達「圖示按鈕必須有可及名稱」。`IconButton` 組合 `Button` 而不另開一套 cva，按鈕外觀維持單一來源 |
| D15 | **RadioGroupItem 的選取樣式不跟 nova preset**：選取時不填底色，用 `data-checked:border-primary` 加一顆 `bg-primary` 圓點；`aria-invalid` 在選取態維持 destructive 邊框，不回 primary | nova 的 radio 是填滿整顆圓再挖一個前景色的洞，跟同一張表單裡的 Checkbox（填滿方塊）在視覺重量上太接近；radio 是使用者靠形狀認出來的控制項，為辨識度偏離 preset 划算 |
| D16 | **模態 overlay 的層次不跟 nova preset**：遮罩用 `bg-black/50`，不加 `backdrop-blur`；內容框在 `ring-1 ring-foreground/10` 之外加 `shadow-lg`。`Dialog`、`AlertDialog`、`Sheet` 共用這組數值 | nova 的遮罩是 `bg-black/10`、內容框沒有陰影；在 professional 亮色主題下 `--popover` 與 `--background` 的亮度只差 1.6%，框與頁面幾乎分不開。模態元件要讓人一眼看出「現在只能處理這個框」，層次必須明顯 |

## 3. 技術棧與版本（研究驗證，2026-07-13）

| 類別 | 套件 | 版本 | 備註 |
| --- | --- | --- | --- |
| 樣式 | `tailwindcss`（含 `@tailwindcss/node`、`@tailwindcss/postcss`） | ^4.3.2 | CSS-first，無 tailwind.config |
| 類名合併 | `cn` | ^0.2.6 | shadcn 官方套件，取代 `clsx` + `tailwind-merge`；元件比照上游 registry 寫 `import { cn } from 'cn'`，不自建 wrapper |
| 元件 | `shadcn`（CLI） | 4.13.0 | `init -b radix` 需可偵測的 framework，bare source package 會失敗（實測 2026-07-14）→ 手動寫 components.json 後 `add` 正常。CLI 4.x style 改為 preset 制（`radix-nova`，取代 new-york）；`shadcn` 須列 **runtime dependency**（元件 CSS import `shadcn/tailwind.css`） |
| Primitive | `radix-ui` | ^1.6.2 | 統一包；React 19 OK |
| 命令面板 | `cmdk` | ^1.1.1 | `command` 的底層；peer 支援 React 19（`pnpm view cmdk peerDependencies` 實測 2026-10-02） |
| 動畫 | `motion` | ^12.42.2 | import 自 `motion/react`；client-only |
| 動畫(CSS) | `tw-animate-css` | ^1.4.0 | 取代 tailwindcss-animate |
| 展示 | `storybook` + `@storybook/react-vite` | 10.5.x | essentials/docs/interactions 已內建 core，勿另裝 |
| Markdown | `react-markdown` | ^10.1.0 | 用同步的 `Markdown`，不用 `MarkdownHooks`（見 §9.1） |
| Markdown | `remark-gfm` | ^4.0.1 | 表格/任務清單/刪除線/footnotes |
| Markdown | `rehype-slug` + `rehype-autolink-headings` | ^6.0.0 / ^7.1.0 | 標題錨點 |
| Markdown | `hast-util-to-string` + `unist-util-visit` | ^3.0.1 / ^5.2.0 | 取程式碼與標題的純文字、改寫 GitHub alert |
| 高亮 | `shiki` | ^4.8.2 | **必須用 fine-grained import**（`shiki/core` + JS engine + 個別語言/主題），否則 bundle 過大 |
| 排版 | shadcn `typeset` | 無套件 | 原始碼放在 `src/styles/typeset.css`，與上游不同的地方在檔內標 `Local:` |
| Icons | `lucide-react` | ^1.24.0 | CLI 4.13 nova preset 實際產出（實測回寫 2026-07-14；注意已進 1.x，非舊 0.x 系列） |
| 主題 | `next-themes` | ^0.4.6 | attribute 模式掛 `data-theme` + class 模式掛 `.dark`；無 FOUC script；client-only |
| 測試 | `vitest` + `jsdom` + `@testing-library/react` + `@testing-library/user-event` + `@testing-library/jest-dom` + `@testing-library/dom` | vitest ^4.1.10、jsdom ^30.0.1、RTL ^16.3.2、user-event ^14.6.7、jest-dom ^7.0.1、dom ^10.4.1（安裝實測 2026-09-03） | 元件測試主力；jest-dom 的 matcher 型別靠 `src/vitest.d.ts` 讓 `tsc` 認得 |
| 測試（browser） | `@vitest/browser` + `@vitest/browser-playwright` + `playwright` | ^4.1.10 / ^4.1.10 / ^1.61.1 | 只服務 `*.browser.test.tsx`（需要真實 CSS 的斷言）；Windows 上需 `npx playwright install chromium` |

## 4. 架構

### 4.1 目錄結構

```
packages/ui/                        # @tod-workspace/ui
├── package.json                    # subpath exports 指向各元件的 index.ts（無套件級 barrel，利 tree-shaking）
├── tsconfig.json                   # extends ../../tsconfig.base.json
├── eslint.config.mjs               # extends root（比照 leetcode 模式）
├── components.json                 # style: new-york, cssVariables: true, base: radix
├── .storybook/                     # main.ts (react-vite), preview.ts (載入 globals.css)
├── vitest.config.ts                # 三個 project：unit(node) / dom(jsdom) / browser(playwright)
├── vitest.setup.dom.ts             # jest-dom matchers + jsdom 缺的 API（Pointer Events、matchMedia、ResizeObserver、IntersectionObserver）
├── vitest.setup.browser.ts         # jest-dom matchers + globals.css
└── src/
    ├── components/                 # shadcn primitives，一元件一資料夾（Button/Button.tsx + Button.test.tsx + Button.stories.tsx + index.ts，見 D13）；複合元件的子元件巢狀在家族資料夾底下（DropdownMenu/DropdownMenuItem/）
    ├── composed/                   # 自組元件（TextField、CodeBlock、MarkdownRenderer…）
    ├── motion/                     # motion 展示元件（MotionDialog…）
    ├── theme/                      # ThemeProvider（next-themes 薄包裝）、ThemeToggle
    ├── styles/                     # globals.css（token 層，見下）+ typeset.css（內文樣式）+ theme-tokens.browser.test.tsx
    └── vitest.d.ts                  # 只為 tsc 註冊 jest-dom matcher 型別
```

Token 層結構（D9/D10，全部集中在 `globals.css`，單一來源）：

```css
:root { --background: …; }              /* professional 主題（預設）亮色 */
.dark { --background: …; }              /* professional 暗色 */
[data-theme='<alt>'] { … }              /* 對照主題亮色（覆蓋同名 tokens） */
[data-theme='<alt>'].dark { … }         /* 對照主題暗色 */
@theme inline { --color-background: var(--background); … }
```

### 4.2 跨套件接線（關鍵約束）

- **原始碼直接消費**：ui 不做 build，tod-blog 以 `transpilePackages: ['@tod-workspace/ui']` 直接吃 TS 原始碼（shadcn monorepo 官方模式）。
- **Tailwind 掃描**：`@source` 的相對路徑基準是**宣告它的 stylesheet**。tod-blog 的 `styles/globals.css` 用 `@source "../../ui/src";` 並 import ui 的共用 stylesheet — theme tokens 單一來源在 ui。`pnpm -F tod-blog build` 實測輸出含 ui 元件 utilities（2026-07-14）。
- **shadcn CLI 用法**：元件一律 `shadcn add -c packages/ui`（實測正常）；aliases 用套件名（`@tod-workspace/ui/*`）配 tsconfig paths 解析，產出直接落在 `src/components/`。
- **兩份 `components.json`**：ui 與 tod-blog 各一份，`style`/`baseColor`/`iconLibrary` 必須一致；app 端 alias 指向 `@tod-workspace/ui/components`。
- **TypeScript**：ui 的 tsconfig extends base 後需**明確覆寫 `"composite": false`**（`tsconfig.base.json` 預設 `true`，不覆寫就會與本條設計矛盾）；root `tsconfig.base.json` 的 `references` 陣列需加入 `packages/ui` — eslint 的 `packages/*/tsconfig.json` glob 與 TS 專案參照圖是兩套機制，都要接上。驗證用 `tsc --noEmit`（包成 `typecheck` script，見 §8.2）。
- **ESLint**：ui 的 `eslint.config.mjs` 比照 leetcode 模式 extends root，且**必須**為 tsconfig include 之外的檔案（`.storybook/*.ts`、vitest setup 等）加 `disableTypeChecked` carve-out — Phase 0 已在 leetcode 的 `jest.config.ts` 修過同類 bug；缺這條會從 Phase 1.3 起讓 `pnpm exec eslint .` 與 pre-commit hook 全數卡死。
- **Workspace 解析**：以 `pnpm-workspace.yaml` 為準；root `package.json` 的 `workspaces` 欄位是 npm 式遺留欄位，pnpm 會忽略，勿以它為依據。
- **static export 安全**：禁用 Server Actions / Route Handlers / next/image 預設 loader；互動元件一律 `'use client'`。研究已確認 shadcn + motion 在 `output: 'export'` 下天然安全。

## 5. 元件清單（三層）

### Tier 1 — shadcn primitives（CLI 直接加，低難度）

表單類：`button` `input` `label` `textarea` `checkbox` `radio-group` `select` `switch` `slider` `field` `input-group` `toggle-group`
Overlay 類：`dialog` `sheet` `popover` `tooltip` `dropdown-menu` `alert-dialog`
展示類：`card` `badge` `avatar` `alert` `separator` `skeleton` `table` `accordion` `tabs` `progress` `scroll-area`
回饋/導航：`sonner`（toast）`breadcrumb` `pagination` `command` `spinner`

複合元件的子元件有使用情境才收：出現在該家族的 story 裡、被另一個保留的子元件在內部渲染，或被 `packages/ui` 以外及 `src/composed/` 的元件使用，三者符合其一。上游其餘子元件在出現使用情境前不收。

`IconButton` 不是 CLI 產出，而是 `Button` 的 icon-only 包裝（D14），但它是按鈕面的一部分，所以同樣放 `src/components/`，不進 `composed/`。

`field` 只收 `Field`、`FieldLabel`、`FieldDescription`、`FieldError` 四個；上游其餘子元件（`FieldSet`、`FieldLegend`、`FieldGroup`、`FieldContent`、`FieldTitle`、`FieldSeparator`）與 `responsive` 排列、選項卡片樣式，在出現使用情境前不收。`FieldError` 只吃 `children`，不收上游的 `errors` 陣列。

`input-group` 不收 `InputGroupTextarea`、`InputGroupText` 與 `block-start`、`block-end` 排列；框內的文字直接放進 `InputGroupAddon`。尺寸由外框 `InputGroup` 的 `size`（`sm` / `md` / `lg`，高度與 Input 相同）決定，框內輸入文字與按鈕跟著縮放；只有圖示的框內按鈕用另加的 `InputGroupIconButton`（`aria-label` 必填）。focus、無效、停用、唯讀四種狀態都畫在外框上，樣子和單獨的 Input 相同。

`dialog` 收上游全部子元件，但不收 `DialogFooter` 的 `showCloseButton`：footer 要關閉鈕就自己放 `DialogClose`。`DialogContent` 右上角的關閉鈕改用 `IconButton`（`sm`、`ghost`，`aria-label="Close"`），不沿用上游的 `Button` 加 `sr-only` 文字。`DialogFooter` 不加上游的 `bg-muted/50` 底色，與內容框同色，只用 `border-t` 分隔。

`alert-dialog` 收上游 `AlertDialogMedia` 以外的子元件，遮罩、陰影與 footer 同 `dialog`（D16）。`AlertDialogContent` 的 `size` 是寬度，只有 `sm` / `md` 兩階，預設 `md`：`md` 在 `sm` 斷點以上放寬到 `max-w-sm`，`sm` 維持 `max-w-xs` 並把 footer 按鈕排成兩欄；視窗比上限窄時，內容框左右各留 16px。`AlertDialogHeader` 比照 `DialogHeader` 一律靠左，不照上游在手機寬度與 `sm` 尺寸置中。`AlertDialogAction` 與 `AlertDialogCancel` 的 `size` 跟 `Button` 同為 `sm` / `md` / `lg`。

`sheet` 收上游全部子元件，另外比照 `dialog` 匯出 `SheetOverlay` 與 `SheetPortal`。遮罩與陰影同 `dialog`（D16），關閉鈕同 `DialogContent` 改用 `IconButton`，位置也相同（`top-2 right-2`）。內容框的動畫維持上游的 `duration-200`，比其他模態框的 `duration-100` 長，因為滑入的距離比淡入縮放遠。`SheetContent` 的 `side` 決定從哪一邊滑入（`top` / `right` / `bottom` / `left`，預設 `right`）。`SheetFooter` 比照 `DialogFooter` 加 `border-t` 分隔，並保留上游的 `mt-auto` 貼齊底部；按鈕不照上游直排，改成橫排平分寬度，主要動作放最右側。

`popover` 收上游 `PopoverAnchor` 以外的子元件。`PopoverTitle` 照上游渲染 `div`，props 型別跟著改成 `ComponentProps<'div'>`，不沿用上游寫的 `'h2'`；字級比照 `DialogTitle` 加 `text-base`，與 `text-sm` 的 `PopoverDescription` 分出層次。`PopoverContent` 的 `p-2.5`、`gap-2.5` 與固定寬度 `w-72` 照上游：popover 比模態框輕，不對齊模態內容框的 `p-4`、`gap-4`；寬度也不像選單跟著 trigger 走，所以不設 `min-w-*`。對齊維持上游的 `center`，不跟選單的 `start`：popover 寬度固定，常掛在比它窄的圖示按鈕下方。

`tooltip` 收上游全部子元件。`TooltipContent` 拿掉上游為 `Kbd` 元件寫的 `data-[slot=kbd]` 選擇器（本 repo 沒有 `Kbd`），箭頭另加 `data-slot='tooltip-arrow'`。開關動畫比照其他浮出內容框補上 `duration-100`；進場只留 `data-[state=delayed-open]:*`，上游並列的 `data-open:*` 對不上 Radix tooltip 的狀態值（`delayed-open` / `instant-open`），不會生效。圓角維持上游的 `rounded-md`，不跟 Popover 等內容框的 `rounded-lg`：tooltip 只有一行字，大圓角會變成膠囊形。也不加 `ring-1 ring-foreground/10` 與陰影：反色底（`bg-foreground`）上的同色框線看不見，與頁面的對比也已經足夠。

`card` 收上游全部子元件，不收 `size`（沒有需要精簡版卡片的地方），也不收圖片貼齊卡片邊緣的樣式（`has-[>img:first-child]` 那一組）。少了 `size`，上游的 `--card-spacing` 變數只剩一個值，間距直接寫 `4`。`CardFooter` 比照 `DialogFooter` 不加 `bg-muted/50`，只用 `border-t` 分隔，按鈕間距同為 `gap-2`。`CardTitle` 維持上游的 `leading-snug`：卡片標題常換行，`leading-none` 會讓兩行疊在一起。`CardTitle` 拿掉上游的 `cn-font-heading`，本 repo 沒有定義這個 class。

`badge` 只收 `default`、`secondary`、`destructive`、`outline` 四個 variant，不收 `ghost` 與 `link`。badge 不是表單控制項，不收 `aria-invalid` 樣式。`destructive` 聚焦時的邊框與 Button 相同，用 `border-destructive/40`，讓邊框與外圈同色系。圓角維持上游的膠囊形 `rounded-4xl`。

`avatar` 只收 `Avatar`、`AvatarImage`、`AvatarFallback`；`AvatarBadge`、`AvatarGroup`、`AvatarGroupCount` 在出現使用情境前不收。`size` 照第六節改成 `sm` / `md` / `lg`，用 cva 加 `data-size`，與 Checkbox、Switch 相同。`AvatarFallback` 只在 `sm` 縮成 `text-xs`，`lg` 維持 `text-sm`，縮寫字母在 40px 內已經夠大。

`alert` 不收 `AlertAction`。根元素比照 Button、Badge 輸出 `data-variant`。`role='alert'` 可由呼叫端覆寫，不緊急的內容改傳 `role='note'` 之類的值。`AlertTitle` 維持 `text-sm`，不比照其他 Title 放大到 `text-base`；`destructive` 只改文字色，不加底色。Alert 是精簡的行內提示，也是 Callout 的基底，層次交給 Callout 的 variant 處理。圓角 `rounded-lg`、內距 `px-2.5 py-2`、標題到說明 `gap-0.5` 也照上游的精簡尺寸，不比照 Card。標題與說明裡的連結、段落樣式保留給 Callout 用。

`accordion` 收上游全部子元件，展開圖示用 lucide 的 `ChevronDownIcon` / `ChevronUpIcon`。`AccordionProps` 用 `type` 宣告：Radix Root 的 props 是 single / multiple 聯集，interface 無法 `extends`。`AccordionContent` 的 `className` 落在內層的 div，不在帶 `data-slot` 的外層：外層負責高度動畫，內距加在它身上會讓收合時留下一截。

`tabs` 收上游全部子元件。`orientation` 交給 Radix 處理，`Tabs` 不自己設 `data-orientation`。`TabsTrigger` 的 focus 樣式比照 `Button`，用 `outline-none`，不加上游的 `focus-visible:outline-1`。`TabsList` 的 `p-[3px]` 與 `TabsTrigger` 選中態的 `shadow-sm` 維持上游，這組數值構成分段控制項的外觀，不對齊選單或按鈕。上游靠 `data-icon` 縮小圖示側內距的 class 不收：本 repo 的元件都不標 `data-icon`。

`toggle-group` 收 `ToggleGroup` 與 `ToggleGroupItem`，不收上游的 `spacing`、直向樣式與獨立的 `Toggle`。`variant` 與 `size` 只設在 `ToggleGroup`，以 `group/toggle-group` 加 data 屬性傳給項目，單一項目不能覆寫。`ToggleGroupProps` 用 `type` 宣告，理由同 `accordion`。

- `default` 是分段控制項，用在兩三個短選項選一個。軌道與選中態的數值同 `TabsList` 與 `TabsTrigger`，三種尺寸的軌道圓角都是 `rounded-lg`，讓外圓角大於項目的 `rounded-md`。
- `outline` 是各自分開、可以換行的標籤，用在多個獨立的開關。未選時同 `Button` 的 `outline`，選中時以 `bg-primary` 填滿，間距 `gap-2`。上游的選中態是 `bg-muted`，和 hover 同色，看不出是否選中。
- 不加 `aria-invalid` 樣式，因為目前沒有需要驗證的用法。
- 單選模式再按一次已選的項目會清空，`onValueChange` 收到空字串，這是 Radix 的行為。必選的欄位由呼叫端忽略空字串。

`scroll-area` 收 `ScrollArea` 與 `ScrollBar`；`ScrollArea` 內建一條垂直捲軸，要水平捲動時在 children 裡另放 `<ScrollBar orientation='horizontal' />`。viewport 沒有邊框，focus 只畫 `ring-2`，不搭 `focus-visible:border-ring`。

`progress` 收上游，軌道比照 Slider 用 `overflow-hidden`。`skeleton` 收上游，圓角 `rounded-md`。

`table` 暫緩，Phase 2.c 先不做。

`sonner` 的元件名與資料夾是 `Toaster`，同一個模組轉出 `sonner` 的 `toast()`：sonner 的 toast 狀態存在模組層，呼叫端自己裝一份 `sonner` 就會和 `Toaster` 訂閱到不同份，toast 不會出現。sonner 自己注入一份不在 layer 裡的樣式表，Tailwind class 蓋不過它，所以外觀只透過它的 CSS 變數調整：底色與文字用 `--popover` 一組，外框 `--normal-border` 設成 `color-mix(in oklab, var(--foreground) 10%, transparent)`，等同其他面板的 `ring-1 ring-foreground/10`，圓角 `var(--radius)` 等同浮出內容框的 `rounded-lg`。description 比照其他 Description 用 `text-muted-foreground`，但 sonner 把它寫死成 `#3f3f3f`（暗色主題 `hsl(0 0% 91%)`），沒有 CSS 變數可改，所以經 `toastOptions.classNames` 加 `text-muted-foreground!`；在 layer 裡的 important 宣告才蓋得過沒進 layer 的一般宣告。陰影、內距、字級與 focus ring 沒有對應的 CSS 變數，沿用 sonner 自己的值，不為了對齊其他面板再加 important class。不收上游的 `cn-toast` class 與 `toaster group` className，本 repo 沒有對應的樣式。

`command` 底層是 `cmdk`，收 `Command`、`CommandDialog`、`CommandInput`、`CommandList`、`CommandEmpty`、`CommandGroup`、`CommandItem`、`CommandSeparator`。不收 `CommandShortcut`，也不收 `CommandItem` 尾端的勾選圖示（`data-checked`）：前者沒有快捷鍵要顯示，後者是 combobox 用法才需要。`Command` 外框照 ui-conventions 第六節第 6 條加 `ring-1 ring-foreground/10`；放進 `CommandDialog` 時這圈 ring 被 `DialogContent` 的 `overflow-hidden` 裁掉，不會疊成兩圈。列、群組標題與分隔線比照選單面板，不照上游另一組數值：`CommandItem` 用 `rounded-md px-1.5 py-1 gap-1.5`，選取態 `bg-accent text-accent-foreground`，在 dialog 裡也不放大圓角；群組標題 `px-1.5 py-1 text-xs`，不加粗；`CommandSeparator` 帶 `pointer-events-none`，但不加 `my-1`，上下間距由 `CommandGroup` 的 `p-1` 提供。`Command` 與 `CommandGroup` 各有一層 `p-1`，所以列離面板邊緣 8px，比選單的 4px 寬；這是上游的結構，拿掉 `CommandGroup` 那一層，分隔線就沒有上下間距。`CommandList` 的 `no-scrollbar` 與 `max-h-72` 照上游。

`CommandInput` 把 `cmdk` 的輸入框放進 `md` 的 `InputGroup`，外框用 `border-input/30 bg-input/30`；前置圖示的內距改成 `pl-1.5`，讓搜尋圖示對齊下方各列的圖示。輸入框聚焦時不畫 focus ring：面板開著的時候焦點一直在輸入框，使用者要看的是哪一列被選到，那由列的底色表示。字級照第六節第 11 條用 `text-base md:text-sm`，placeholder 比照 Input 用 `text-muted-foreground`，右側內距補 `px-2.5`，長字串才不會貼到邊框。

`CommandDialog` 不收 `showCloseButton`，固定不顯示關閉鈕，靠 Escape 或點遮罩關閉；也不收 `className`，寬度沿用 `DialogContent` 的 `sm:max-w-sm`，出現要調整內容框的使用情境再加。`title` 與 `description` 只給螢幕閱讀器，包在 `sr-only` 的 `DialogHeader` 裡並放進 `DialogContent`；上游放在 `DialogContent` 外面，dialog 關著時標題仍留在頁面上。內容框上緣固定在視窗三分之一處（`top-1/3 translate-y-0`），清單隨搜尋變長變短時輸入框不會跟著移動；`p-0` 讓 `Command` 貼滿內容框。

`spinner` 收上游，圖示用 lucide 的 `Loader2Icon`。`role='status'` 與 `aria-label='Loading'` 是預設值，呼叫端可覆寫。沒有 `size` prop：預設 `size-4`，要改大小由呼叫端傳 `size-*` class。它自己帶著 `size-4`，所以父層替圖示定尺寸的 `:not([class*='size-'])` 選擇器不會套到它身上，放進 `sm` 的 Button 時要自己傳 `size-3.5`。

`breadcrumb` 與 `pagination` 暫緩，Phase 2.d 先不做。

### Tier 2 — 自組元件（中～高難度）

| 元件 | 組裝方式 | 難度 |
| --- | --- | --- |
| `TextField` | Field + FieldLabel + Input + FieldDescription + FieldError；以 `useId` 自動接上 `htmlFor`、`aria-describedby`、`aria-invalid`，對外只給 `label`、`description`、`error`；`error` 出現時取代 `description`，輸入框下方固定保留一行高度，避免錯誤出現或消失時版面跳動 | 低 |
| `CopyButton` | IconButton + `navigator.clipboard` + 成功狀態回饋 | 中 |
| `CodeBlock` | Shiki（fine-grained）輸出 + CopyButton + 語言標籤 | 高 |
| `Callout` | Alert 為基底，info/warning/danger/tip variants | 中 |
| `MarkdownRenderer` | `Markdown` + remark-gfm + rehype-slug/autolink + `typeset` 樣式 + 元件映射（code→CodeBlock、GitHub alert→Callout） | **高（本專案核心）** |
| `ThemeProvider` | next-themes 薄包裝（attribute=`data-theme` + class=`.dark` 雙軌設定收斂於此） | 中 |
| `ThemeToggle` | DropdownMenu 裡兩組 RadioItem：切 theme 與 light/dark/system | 中 |
| `Stepper` | 原生 `nav`、`ol`、`button`，編號用 CSS counter | 低 |
| `FileUpload` | Button 外觀的 `label` 蓋一個透明的原生檔案欄位 + IconButton | 中 |

`CopyButton` 的內容由 `value` 傳入。寫入剪貼簿成功後，圖示換成勾號、可及名稱換成 `Copied`，2 秒後還原；期間再按一次會重新計時。寫入失敗或頁面沒有剪貼簿權限時維持原樣，避免看起來像成功。

`CodeBlock` 收 `code` 與 `language`。支援的語言是 ts、tsx、js、jsx、css、scss、html、json、bash、python 與它們的常用別名，比對時不分大小寫，標籤照作者寫的原文顯示。每種語言的 grammar 與兩個主題各自動態載入，用到才下載；shiki 的核心與 JavaScript 引擎固定匯入，用到 `CodeBlock` 的頁面都會下載，gzip 後約 62 KB（esbuild 實測 2026-12-23）；載入前、語言不在清單內、載入失敗，三種情況都顯示純文字。配色是 `github-light-default` 與 `github-dark-default`，兩組顏色寫成每個 token 的 CSS 變數，切換亮暗不必重新上色。上色的部分是只給內部用的 `HighlightedCode`，獨立成元件是因為 `<Suspense>` 只接得住子元件的等待；它不從 `index.ts` 轉出。每種語言各一個 story，讓 owner 檢視配色。

`Callout` 以 `Alert` 為底，`role` 預設 `note`，`title` 必填，`variant` 是 `info`、`tip`、`warning`、`danger`，預設 `info`。標題與圖示用 variant 的顏色，內文用 `text-foreground`，底色是同色的 10%。前三個 variant 各有自己的 token（`--info`、`--tip`、`--warning`），`danger` 用 `--destructive`。內文裡的清單、表格與行內程式碼由 `Callout` 自己定樣式，因為 `typeset` 不作用在它裡面。

`MarkdownRenderer` 的 `children` 是 Markdown 字串。Markdown 裡的 HTML 標籤一律略過：行內標籤之間的文字保留；獨立成塊的 HTML 連同內容都不顯示，但區塊裡用空行隔開的段落仍是 Markdown，會照常顯示。`> [!NOTE]`、`> [!TIP]`、`> [!IMPORTANT]`、`> [!WARNING]`、`> [!CAUTION]` 轉成 `Callout`，其中 `IMPORTANT` 用 `info`，`CAUTION` 用 `danger`。標題後面有一個 `#` 錨點，滑鼠移上去或鍵盤聚焦時才出現，自動產生的註腳標題沒有錨點。程式碼區塊的語言取 `=` 之前的部分，因為 HackMD 用 `js=` 表示要顯示行號。表格放在可水平捲動的外框裡，內文儲存格最寬 `20em`，超過就換行，表頭不換行。帶 `data-slot` 的元件只從 `typeset` 得到上方間距，其餘樣式不受影響。取代原生元素的三個子元件是 `MarkdownBlockquote`、`MarkdownPre`、`MarkdownTable`，各自一個資料夾，只給內部用，不從 `index.ts` 轉出。除了 `Default`，另有 `Article` 與 `Tables` 兩個 story，因為 `children` 是它唯一的輸入，實際文章與長表格要靠內容才看得到。

呼叫端要先拿掉 front matter，否則它會被當成內文顯示。同一頁只放一個 `MarkdownRenderer`：標題與註腳的 `id` 只在單一份 Markdown 裡不重複。

`Stepper` 是可以點的步驟列，由 `Stepper`（`aria-label` 必填）與 `StepperItem` 組成。目前是哪一步由呼叫端決定，在該項目設 `current`；還不能去的步驟設 `disabled`。編號自動產生，也會讀進按鈕名稱：Chromium 不會把單純的 CSS counter 算進名稱，所以同一個 counter 也寫成替代文字。目前步驟是整塊 `bg-muted` 底色加 `bg-primary` 編號，其他步驟 hover 時只加深文字，同 `TabsTrigger`。高度、圓角與 focus 樣式同 `Button` 的 `md`。放不下時換行。完成狀態、連接線、直向排列、尺寸與圖示尺寸的樣式，在出現使用情境前不收。

`FileUpload` 一次選一個檔案，由呼叫端控制：`onFileSelect` 交出檔案，呼叫端把檔名傳回 `fileName` 後，畫面換成檔名與移除鈕。元件只需要檔名，因為重新整理頁面後，呼叫端手上只剩檔名。

- 透明的原生檔案欄位蓋滿整個控制項，所以點選、鍵盤與拖放都由瀏覽器處理。
- Chromium 不會拿 `accept` 檢查拖進來的檔案，所以元件自己比對，不符合的檔案直接忽略，不顯示訊息。伺服器仍要驗證檔案內容。
- 選檔後焦點移到移除鈕，移除後回到檔案欄位。只有焦點因為畫面切換而消失時才移動，避免搶走使用者已移到別處的焦點。
- 移除鈕用 `InputGroupIconButton`，名稱由 `removeLabel` 傳入。它的說明文字是呼叫端的 `aria-describedby` 加上檔名。呼叫端的 `id` 不會移到移除鈕，否則點標籤就會移除檔案。
- 檔名太長時從尾端省略。
- 預覽、上傳進度、錯誤狀態、多檔與尺寸，在出現使用情境前不收。

（Auth 相關元件 — PasswordInput / LoginForm / RegisterForm / OtpForm / AuthCard — 依 D8 取消，見 §9。）

### Tier 3 — motion 展示元件（高難度）

`FadeIn`、`Stagger`、`MotionTabs`、`MotionDialog`、`MotionToast` 都放在 `src/motion/`，每個檔案都標 `'use client'`，直接用 `motion/react` 的 `motion.*`，遵守 D7。

motion 家族只收行為與原家族不同的子元件，其餘直接用原家族的那一份：`MotionDialog` 的 Trigger、Header、Title、Description、Footer、Close 都從 `Dialog` 匯入。motion 家族的主元件組合原家族的主元件（`MotionTabs` 組合 `Tabs`，`MotionDialog` 組合 `Dialog`），外觀只有一個來源。

Radix 不對外提供目前的 `value` 或 `open`，所以 `MotionTabs` 與 `MotionDialog` 的主元件另外鏡射一份：受控時取 prop，非受控時跟著 `onValueChange`、`onOpenChange` 更新，再經 context 交給子元件。`value`、`defaultValue`、`open`、`defaultOpen` 原樣轉給 Radix；把非受控的 Radix 中途改成受控，它會在 console 警告。

motion 家族的 spring 一律是 `bounce: 0.2`、`duration: 0.35`（指示條的滑動、內容框與 toast 的進場），退場一律是 0.15 秒的 `easeIn`。

`FadeIn` 是一個 `motion.div`，進入視窗時（`whileInView`，只觸發一次）從 `opacity: 0`、`y: 16` 淡入歸位，歷時 0.4 秒。它沒有自己的 prop，props 原樣轉給 `motion.div`，呼叫端傳的 `initial`、`transition` 會蓋掉預設值。`Stagger` 是容器，進入視窗時讓裡面的 `FadeIn` 依序出現，間隔 0.08 秒。`FadeIn` 經 `useStagger` 得知自己在 `Stagger` 裡，就不設自己的 `initial` 與 `whileInView`，改由 `Stagger` 的 variant 標籤（`hidden`、`visible`）帶動。

`MotionTabs` 收 `MotionTabs`、`MotionTabsList`、`MotionTabsTrigger`、`MotionTabsContent`。選中態的底色不畫在 trigger 上，改成 trigger 裡一個帶 `layoutId` 的 `motion.span`（`data-slot='motion-tabs-indicator'`）：只有選中的 trigger 渲染它，切換時 motion 的 layout 動畫讓它從舊位置滑到新位置。`layoutId` 取自主元件的 `useId`，同一頁的多組 tabs 不會共用指示條。指示條在 `default` variant 是填滿 trigger 的圓角底，數值同 `TabsTrigger` 的選中態；在 `line` variant 是 trigger 下方 2px 的底線。`MotionTabsList` 是 `TabsList` 加 `isolate`：指示條用 `-z-10` 墊在所有 tab 的文字底下，滑過中間的 tab 時才不會蓋住文字，`isolate` 則讓這個負的 z-index 不會掉到列表底色後面。`MotionTabsContent` 把內容包進 `TabsContent` 裡的一層 `motion.div`，面板本身不換成 `motion.div`：沒選中的面板才會留在 DOM，各個 tab 的 `aria-controls` 都指得到元素。它只做進場動畫（`opacity` 與 `y: 8`，0.2 秒），不做退場，所以用不到 `AnimatePresence` 與 `forceMount`：複合元件的每個 Content 各自獨立，退場動畫會讓新舊兩個面板同時佔位，用方向鍵連續切換時也得等退場跑完。

`MotionDialog` 收 `MotionDialog` 與 `MotionDialogContent`。`MotionDialogContent` 依 motion.dev 的 Radix 指南：`AnimatePresence` 包住 `open` 時才渲染的 `Portal forceMount`，遮罩與內容框都以 `asChild` 換成 `motion.div`。內容框的 class 與 `DialogContent` 相同（D16 的遮罩與陰影、`ring-1 ring-foreground/10`），只拿掉 `tw-animate-css` 那一組。置中用 Tailwind 的 `translate` 屬性，motion 動的是 `transform`，兩者互不覆蓋。進場從 `opacity: 0`、`scale: 0.95`、`y: 8` 開始，退場回到同一組值。關閉鈕同 `DialogContent`（含 `data-slot='dialog-close'`），但不收 `showCloseButton`，一律顯示。關閉後元素留在 DOM，退場動畫結束才卸載，焦點在卸載時回到 trigger。

`MotionToast` 底層是 Radix 的 `Toast`，收 `MotionToast`、`MotionToastProvider`、`MotionToastTitle`、`MotionToastDescription`，不收 `Action`。它和 `Toaster`（sonner）是兩種用法：`Toaster` 用 `toast()` 呼叫，`MotionToast` 是宣告式，由呼叫端控制 `open`。`open` 必填，不支援非受控，因為 `AnimatePresence` 靠它決定何時開始退場。每次開啟都以新的 key 掛載一份新的 Radix Root，退場中重開時舊的那份繼續退場，新的那份有自己的計時與滑動狀態。Root 帶 `forceMount`，退場期間的 `open` 是 false。`MotionToastProvider` 包 Radix 的 `Provider`，並固定放一個 `Viewport` 在視窗右下角（`right-4 bottom-4`、寬 `w-89`，與 sonner 的預設位置和 356px 寬度相同），`z-100` 高於模態框的 `z-50`。toast 面板用 `bg-popover`、`rounded-lg`、`shadow-lg`、`ring-1 ring-foreground/10`、`p-4`；標題 `font-medium`，說明 `text-muted-foreground`，都是 `text-sm`，兩者間距 `gap-1`。右上角固定一顆與 `DialogContent` 相同的關閉鈕（`data-slot='motion-toast-close'`）。滑動關閉沿用 Radix 的手勢，位移用 `translate-x-(--radix-toast-swipe-*)` 接它的 CSS 變數，走的是 `translate` 屬性，不和 motion 的 `transform` 重疊。手勢只支援預設的向右，`MotionToastProvider` 不收 `swipeDirection`。

關閉最後一則 toast 時，焦點若在 toast 區域內，就還給進入區域前的那個元素，該元素不在或不能聚焦時改為移除焦點；還有其他 toast 開著時，焦點留在區域內，移到 viewport。退場中的 toast 設為 `inert`，viewport 帶 `pointer-events-none`，只有開著的 toast 接收指標。兩者都在退場一開始就讓焦點與指標離開區域，因為 Radix 在最後一則 toast 卸載後就不再監聽離開事件，暫停狀態會留到下一則，讓它不自動關閉。

`prefers-reduced-motion` 不在各元件裡處理，由 app 在根部掛一次 `MotionConfig reducedMotion='user'`：依 motion 文件，這會停掉位移與 layout 動畫，保留淡入淡出。

## 6. 功能需求

- **FR1 Markdown**：給任意 Markdown 字串（含中文），client-side 渲染出 GFM 完整結果；程式碼區塊有 Shiki 高亮（載入中顯示純文字）與複製按鈕；標題自動 id + 錨點連結；靜態匯出的 HTML 就包含全文；不使用 `dangerouslySetInnerHTML`，Markdown 裡的 HTML 標籤不輸出。
- **FR2 Storybook**：Storybook 是元件的展示目錄，讓 owner 逐一檢視每個元件；每個元件一份 story，至少含一個 `Default`，有 variant 或狀態的再各補一個，展示範圍限於該元件自己的 props，不硬湊跟別的元件的組合；沒有畫面的 provider 類元件不寫；story 不含 play function 與測試斷言；`storybook build` 可產出靜態站供 owner 驗收。
- **FR3 消費驗證**：tod-blog 的頁面在功能需要時才匯入 ui 元件，不另設展示頁，因為逐一檢視元件由 Storybook 負責（FR2）。目前使用的是 root layout 的 `ThemeProvider` 與 Navbar 的 `ThemeToggle`，`pnpm -F tod-blog build` 通過即為整合驗證。
- **FR4 主題切換**：ui 匯出 `ThemeProvider`/`ThemeToggle`；切換 `data-theme` 後所有元件的顏色 token 即時生效（無需 re-render hack）；任一主題皆支援亮/暗；static export 下無 FOUC（next-themes 注入 script）；Storybook toolbar 可獨立切換 theme 與 mode，所有 story 在 theme × mode 矩陣下皆可渲染。
- **FR5 測試防線**（D11）：`pnpm -F @tod-workspace/ui test` 單一指令跑完 unit、dom、browser 三個 vitest project；任何斷言失敗或 render 錯誤都讓該指令非零退出。

## 7. 非功能需求

- TS strict（承襲 tsconfig.base.json）、`pnpm exec eslint .` 全倉乾淨（含 import/order、consistent-type-imports）。
- Bundle 紀律：Shiki 一律 fine-grained import；motion 元件集中在 `src/motion/` 讓未使用者可被 tree-shake；subpath exports；每個元件一個 `index.ts` re-export（D13），但不做把所有元件收進單一入口的套件級 barrel。
- a11y：語意正確性由 Radix primitive 提供，本階段不做自動化 a11y 檢查（D11e）。
- 測試紀律：**元件沒有測試 = 元件不存在** — 任何新增匯出元件的 commit 必須同時帶 `<元件名>.test.tsx` 與 `<元件名>.stories.tsx`，兩者都是驗收條件。
- Conventional Commits、husky hooks 照舊，不得 `--no-verify`；CI（D12）為最終閘門。

## 8. 驗收標準（機械可查）

1. `pnpm install` 後 workspace 解析無誤；`pnpm exec eslint .` 乾淨。
2. `pnpm -F @tod-workspace/ui typecheck`（`tsc --noEmit`）通過（`typecheck` script 於 plan Phase 1.1 建立）。
3. `pnpm -F @tod-workspace/ui storybook:build` 成功，所有 story 可渲染（`storybook:build` script 於 plan Phase 1.3 建立）。
4. `pnpm -F @tod-workspace/ui test` 全綠（unit + dom + browser 三個 project；`test` script 於 plan Phase 1.4 建立）。
5. 主題矩陣：`src/styles/theme-tokens.browser.test.tsx` 證明 `professional` 與 `ocean` × 亮/暗四種組合下，primary token 解析出四個不同的 computed color；`ThemeToggle.test.tsx` 證明切換後 document 上的 `data-theme`/`.dark` 正確變化。
6. `pnpm -F tod-blog build` 成功，且輸出的每一頁 Navbar 都有 ThemeToggle。
7. 既有驗證不退步：leetcode 72 tests、`node packages/tod-blog/scripts/check-articles.mjs`（第 6 條建置之後執行）。
8. CI workflow（D12）在分支上全綠。

## 9. 範圍外（Out of Scope）

- KaTeX / mermaid（未來擴充：`remark-math` + `rehype-katex`，屆時需重驗 rehype-katex 維護狀態）。
- **視覺回歸測試（VRT）**：D11 明確延後。復啟選項：Chromatic（官方、hosted、免費額度）或 `storybook-addon-vis`（本地 snapshot，跨機器字型渲染差異風險，Windows 上尤甚）。等元件面穩定後再評估。
- 第三個以上的主題、主題編輯器/使用者自訂主題 — 架構（D9）已預留 `[data-theme]` 擴充點，本階段只出貨 2 個主題。
- **Auth 元件全系列（D8 取消）**：PasswordInput、LoginForm、RegisterForm、OtpForm、AuthCard，及 `react-hook-form@^7.81` / `zod@^4.4` / `@hookform/resolvers@^5.4` / `@tanstack/react-query@^5.101` / `input-otp@^1.4` 等依賴。復啟時直接沿用 research-ui-tooling.md §2（版本）與 §4（RHF+zod+useMutation 組合模式），不必重新研究。
- 實際 auth 後端、token 儲存策略（見 backend-roadmap.md）。
- major 版本升級（ESLint 10、TypeScript 7 等 — plan.md Phase D 列管）。

### 9.1 已評估不採用

- shadcn `init --monorepo`：只用於腳手架全新專案，在既有 bare package 內因 framework 偵測失敗（實測 2026-07-14）→ 改手寫 components.json。
- `tailwindcss-animate`：已由 `tw-animate-css` 取代（D6），不要再裝。
- Storybook play function 與 `@storybook/addon-vitest` 的「story 即測試」：斷言改由 vitest + Testing Library 承擔（D11），兩者已從 story 與相依中移除。
- `@storybook/addon-a11y` 的自動化 a11y 檢查：本階段不做，addon 已解除安裝。
- motion 的 `LazyMotion` 加 `m` 元件：`MotionTabs` 的 `layoutId` 需要 `domMax`，而 `m` 加 `domMax` 與直接用 `motion.*` 一樣大（48.4 kB 對 48.3 kB），只有不含 layout 動畫的 `domAnimation` 降到 33.6 kB（Vite library build、minify 後 gzip、React 外部化，實測 2026-10-02）。代價是每個元件都要包 `LazyMotion`，或要求 app 自己掛一個；漏掛時 `m` 元件不報錯，只是不動。
- `MarkdownHooks` 與 `@shikijs/rehype`：`MarkdownHooks` 在 effect 裡才產生內容，靜態匯出的 HTML 只會有 fallback，沒有文章內文。改用同步的 `Markdown`，上色交給 `CodeBlock`。
- `@tailwindcss/typography`：`typeset` 直接讀本 repo 的主題 token，也會跳過帶 `data-slot` 的元件，不必另外防止內文樣式蓋到 `Callout` 與 `CodeBlock`。

## 10. 未決事項（實作時決定並回寫此文件）

- professional 主題的具體 token 值：graphite/slate 起點已於 Phase 1.4 落地（對照主題定名 **`ocean`**）；owner 目視簽核微調方向仍待 Phase 6。注意：`--destructive` 亮色已因 a11y 對比門檻（4.5:1，destructive 按鈕 hover 時的 `/15` 底色）壓到 `oklch(0.5 0.19 25)`，微調時勿回淺。同一門檻也決定了另外四個值：`--destructive` 暗色 `oklch(0.706 0.16 25)`、`ocean` 暗色 `oklch(0.75 0.18 25)`，微調時勿調暗；`ocean` 亮色的 `--primary` `oklch(0.543 0.15 240)`，微調時勿回淺；未選中的 tab 文字 `text-foreground/64`，微調時勿降低不透明度。`--info`、`--tip`、`--warning` 也受同一門檻限制，微調時亮色勿調淺，暗色勿調暗。四種主題組合下所有 story 的靜態文字都在 4.5:1 以上（實測 2026-12-22，停用控制項不計），元件的 hover 態也都在 4.5:1 以上（實測 2026-12-27，底色取 `--background`、`--card`、`--popover`）。hover 態餘裕最小的是暗色的 destructive 按鈕，`professional` 是 4.57，`ocean` 是 4.56。
