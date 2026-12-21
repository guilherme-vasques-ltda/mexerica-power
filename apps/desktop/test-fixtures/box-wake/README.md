# Box wake preview (MEP-1567)

From `apps/desktop`, run `node_modules/.bin/vite --config vite.box-wake-preview.config.mjs`.
Open `http://127.0.0.1:52393` for three paused Boxes being woken: just asked (Retomando…), after 20 s (Está demorando mais que o normal…) and after 2 min 10 s (Não foi possível acordar, with Tentar de novo). The fourth (Box de rotina) is paused; its Resume is never answered, as a slow provider, so after the click it shows Retomando… and, 15 s later, Está demorando mais que o normal… while the request is still open. `?lang=en` (or any app language) switches the language and `&theme=light` the theme.

Fictional data, read by the production components; nothing is sent to a server. Stop the preview process after capture.
