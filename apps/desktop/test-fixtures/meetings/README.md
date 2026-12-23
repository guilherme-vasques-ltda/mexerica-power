# Meetings, Insights, Complete details and dictation preview

From `apps/desktop`, run `node_modules/.bin/vite --config vite.meetings-preview.config.mjs` and open `http://127.0.0.1:52393`.

- Default: the Notes page with fictional meeting notes. **Gravar reunião** opens the recording panel and **Insights** the activity panel.
- Open the note **Reunião local** and choose **Criar resumo** for the summary, its next steps and **Criar tarefa**. `?summary=none` answers that no AI is connected.
- `?page=people`: the People page. Choose **Lucas Pereira** and **Completar dados** to see the confirmation with the e-mail found in a meeting note.
- On the same page, **Encontrar pessoas no e-mail** searches made-up sent emails; `&empty` starts with no one in People.
- `window.previewTriggerDictation()` stands in for the system shortcut and shows the dictation bar (the browser needs microphone access; Chromium's fake device works).
- Add `&theme=dark` for the dark theme. The settings card for the shortcut is in the voice preview (`vite.voice-preview.config.mjs`).

All data is fictional pt-BR sample data served from memory. Stop the preview process after capture.
