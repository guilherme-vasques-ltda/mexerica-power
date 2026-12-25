# Acting without asking preview

From `apps/desktop`, run `node_modules/.bin/vite --config vite.act-alone-preview.config.mjs` and open `http://127.0.0.1:52437` for a sample private chat where Berga renames a conversation and changes a saved contact, note and task, each with **Desfazer**. The note changed afterwards, so its undo refuses. `?page=settings` shows the switches and `?page=history` the history. Add `&theme=light`, `&style=classic` or `&lang=ur`.

The production components run over fictional data and an in-memory stand-in for the server. Stop the preview process after capture.
