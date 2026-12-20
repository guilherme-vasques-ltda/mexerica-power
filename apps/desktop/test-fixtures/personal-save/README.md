# Notes and People saves preview

From `apps/desktop`, run `node_modules/.bin/vite --config vite.personal-save-preview.config.mjs`.
Open `http://127.0.0.1:52391` for a sample private chat in which Berga saves a meeting summary in Notes, adds a contact and updates it, each with the chat line, **Abrir** and **Desfazer**, and a replaced e-mail that waits for **Substituir**; `?page=off` shows the suggestions with **Salvar** when saving on their own is off; `?page=plugins` shows the **Salvar sozinho** switch under App areas; `?page=people` shows the People page with a contact's category, history (with **Abrir conversa** and **Adicionar ao histórico**), notes, dates and routines. Add `&theme=light` (or `?theme=light`) for the light theme.

The lines come from the real personal-area tool results (`tool-results.ts`) read by the production components, with fictional pt-BR data and an in-memory stand-in for the server. Stop the preview process after capture.
