# @mexerica/page-export

Turns a page a Bot made into one file that needs no network: every library, style, font and image it
loads goes inline, under a policy that forbids any further load. Pure TypeScript with no DOM, so the
Desktop (downloads, Boards, publishing) and the server (publishing from the phones) build the same file.

- `assemblePage(page, fetchAsset, texts, maxBytes?)` answers with the file and what is
  `missing`. The caller brings the fetch, with its own limits, and the words for what is missing.
- `maxBytes` stops with `PageTooLargeError` before a page that repeats a large file fills the
  memory.
- `SANDBOX_CDNS` are the only origins a page may load from. The server fetches from nowhere else.
