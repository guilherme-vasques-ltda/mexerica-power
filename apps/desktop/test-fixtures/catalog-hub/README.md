# Catalog preview

From `apps/desktop`, run `node_modules/.bin/vite --config vite.catalog-hub-preview.config.mjs` and open `http://127.0.0.1:52403`.

The production Catalog tabs beside the app rail, with an in-memory stand-in for the server. The Bot templates are the ones bundled with the app; accounts and skills are fictional. Add `?tab=team.plugins`, `?tab=team.deviceApps` or `?tab=team.marketplace` to start on another tab, `&theme=light`, `&style=classic`, `&lang=ur`, `&skills=off` for a server without skill catalogs and `&bots=error` for a template catalog that fails. Nothing leaves the browser. Stop the preview process after capture.
