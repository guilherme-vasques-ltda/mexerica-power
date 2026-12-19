<!-- Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE. -->

# Connectors preview

From `apps/desktop`, run `node_modules/.bin/vite --config vite.connectors-preview.config.mjs` and open `http://127.0.0.1:52389`.

The production Connectors page beside the app rail (PT-BR, dark) over an in-memory stand-in for the server with 1,677 fictional catalog services. Add `&theme=light` for the light theme `&server=old` for a server that pages but has no category preview, and `&official=off` for official connectors the server has not turned on (`&q=tita` finds Titanos), and `&official=accounts` for Titanos with two fictional accounts and three Bots (switching a Bot or renaming works in memory). Linear opens from Connectors (search `linear` and pick it): `&linear=empty` (or no param) shows the three ways to connect, `&linear=accounts` two fictional accounts with Bots and actions, and `&linear=oauth-off` a server where the sign-in door is off; `&membro=1` shows a non-administrator; a pasted key connects, and `lin_api_invalida` fails as Linear refusing the key. HubSpot (through Mexerica Plugins) and Google Calendar always have two fictional accounts each, with the Bots' permissions kept in memory. `window.__catalogStats` holds the requests, the bytes they returned and when the first card showed. Nothing leaves the browser. Stop the preview process after capture.
