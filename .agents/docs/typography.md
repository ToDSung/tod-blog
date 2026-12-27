# 頁面排版的專案規定

間距、字級、行寬、行高、斷行與中英混排照全域的 `~/.claude/skills/readable-layout/SKILL.md` 與同目錄的 `references/web.md`，改完後也照那份檔案的 Verification 驗收。本檔只列這個部落格自己的規定，兩邊不一致時以本檔為準。

- 元件的字級、間距與外框照 [ui-conventions.md](ui-conventions.md) 第六節。
- 文章內文的樣式在 `packages/ui/src/styles/typeset.css`，不在頁面上另外覆寫。
- 文章區域、履歷頁與 Navbar 的內容總寬上限都是 64rem，視窗寬度達到 640px 時左右邊緣對齊。
- 內容區塊之間不畫分隔線，不用 `divide-y`、`border-t` 或 `hr` 區分項目。元件本身的邊界不受限，例如 Card 的外框、分頁籤的底線。
