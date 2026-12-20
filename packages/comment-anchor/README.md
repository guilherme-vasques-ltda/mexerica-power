# @mexerica/comment-anchor

Where a comment on a deliverable points (MEP-1306). Pure TypeScript with no Node or browser API,
so the server and the Desktop window import the same file.

- `anchorAt(text, start, end)` keeps the selected passage (`quote`) and up to
  `ANCHOR_LIMITS.context` characters before (`prefix`) and after (`suffix`) it.
- `locate(text, anchor)` finds the passage again in the current text. Only letters and digits
  count, so spacing, punctuation and formatting (`**bold**`, a heading mark, a list dash) may
  change; text added or removed elsewhere moves it without losing it. When the quote shows up
  more than once, the occurrence whose surroundings best match `prefix` and `suffix` wins.
  When the quote itself is gone, `locate` answers `null` and the comment is loose.
- `markdownText(markdown)` drops what Markdown hides when it renders (link targets, image
  addresses, autolinks), so the server reads the stored Markdown the way the Desktop shows it.
