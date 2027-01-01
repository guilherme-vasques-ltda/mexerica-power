# code-detect

Finds code and data in a message that has no code fence, so each app can show it in its code block.
Display only: the message itself never changes.

- `detectCode(text, streaming)` splits the text. The parts joined are always the exact original.
- `formatCode(language, source)` adds line breaks and indentation. Values stay byte for byte.
- `src/cases.json` holds the examples every app must agree on: `code` (what is found), `table` (rows of values), `plain` and
  `plainTable` (what stays text).

When in doubt it stays text. Work is linear in the size of the message.
While a reply is being written, a part is only recognized once it is complete.
