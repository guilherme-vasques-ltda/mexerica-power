<!-- Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE. -->

# E-mail preview

From `apps/desktop`, run `node_modules/.bin/vite --config vite.mail-preview.config.mjs` and open `http://127.0.0.1:52389`. These are the production components in pt-BR, with fictional people on `example.com` and `example.test` and an in-memory IPC stand-in. No server, provider or mailbox is reached and nothing is sent.

Add `?scene=off` for the plugin turned off, `?scene=connect` for a team with no account, `?scene=gmail` for Gmail accounts to choose, `?scene=gmail-none` for none yet, `?scene=gmail-again` for one to connect again (open **Contas**), `?scene=google` for signing in with Google, `?scene=google-account` for an account signed in to that way (open **Contas**), `?scene=microsoft` and `?scene=microsoft-account` for the same with Microsoft, `?accounts=1` for a single account, `?scene=labels` for a Gmail account with nested labels beside an IMAP one, `?scene=uncertain` or `?scene=sending` for a draft the server keeps back (open it in Drafts), `?scene=limit` for the draft limit, `?scene=large` for a forwarded file that does not fit, `&theme=light` for the light theme, and `&style=classic` for the Classic style. Stop the preview process after capture.
