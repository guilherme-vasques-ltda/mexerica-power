<!-- Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE. -->

# Plugins preview

From `apps/desktop`, run `node_modules/.bin/vite --config vite.plugins-preview.config.mjs`.
Add `&catalog=list` (or `suspended`, `empty`, `error`, `slow`) to the Plugins page URL to play a server that announces Mexerica Plugins; without it the server is an older one. With `list`, the E-mail card is on with one fictional account; add `&mail=none`, `&mail=reconnect`, `&mail=off` or `&mail=error` for the other states. Open `http://127.0.0.1:52388` for the editable plan or `http://127.0.0.1:52388/?page=plugins` for the Plugins page. These are the production components, PT-BR, with fictional destinations and an in-memory IPC stand-in. No real service receives any work. The form opens from **Adicionar serviço**. T3 switches to OAuth copy and removes the token field. Cloudroom asks for the server address, the key and the workspace.

Open http://127.0.0.1:52388/?single for one Capy task. Open http://127.0.0.1:52388/?page=chat for the Bot chat with sent plans as collapsed lines; add `&single&draft` for a plan waiting for confirmation and `&theme=light` for the light theme. Stop the preview process after capture.

In **Gerenciar** of Capy and Devin, each Bot's access has a fourth choice, **Enviar com limites**, with its limits below it (Capy starts with Bento's rule on). This preview plays a server that announces sending by rule; add `&noauto` to see today's server, which does not announce it, so the choice does not show. Add `&held=daily` (or `unattended`, `steps`, `spend`, `refused`, `destructive`, `unrecorded`) to the plan to see why a connection with the rule still asks.
