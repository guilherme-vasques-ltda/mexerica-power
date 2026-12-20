# Removed person preview

From `apps/desktop`, run `node_modules/.bin/vite --config vite.removed-person-preview.config.mjs`.
Open `http://127.0.0.1:52392` for a team chat where a person whose account was deleted wrote two posts: they show "Pessoa removida" with the neutral face, and a teammate's reply quotes them under the same label. The top row is a conversation they owned in the list. `?lang=en` (or any app language) switches the language and `&theme=light` the theme.

Fictional data, read by the production components; nothing is sent to a server. Stop the preview process after capture.
