<!-- Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE. -->

## Summary

<!-- What the change does and why the problem exists. -->

## How this was verified

<!--
Say which flow you ran, on what, and what you saw. Passing unit tests alone do
not show that a change people can see or feel works. See "Verification before
merge" in CONTRIBUTING.md.
-->

- **Flow exercised:**
- **Build and environment:**
- **Result:**
- **Automated test added or updated:**
- **Not verified:**

## Checklist

- [ ] All commits have a DCO sign-off (`git commit -s`).
- [ ] This pull request does not report a security vulnerability. See [SECURITY.md](https://github.com/guilherme-vasques-ltda/mexerica-power/blob/main/SECURITY.md) for private reporting.
- [ ] `bun run check:changed` passes.
- [ ] **UI change:** the checklist from `DESIGN.md` §13 is pasted below and filled in. (`n/a` if nothing on screen changed.)
- [ ] **i18n (21 languages):** every new or changed text is in all 21 languages; `node scripts/i18n-check.mjs` passes. (`n/a` if no text changed.)
- [ ] **Plain language:** simple, natural wording; glossary and forbidden internal terms per `DESIGN.md` §7.3 and §7.4.
- [ ] **RTL (`ur`):** Verified right-to-left layout (`dir="rtl"` / logical CSS / native mobile RTL) when UI or HTML pages changed.
- [ ] **Docs parity:** Updated matching bundled reference doc (`apps/backend/src/lib/agent/builtin-skills/skills/mexerica/references/*.md`) and tracked matching `docs.mexerica.app` (`guilherme-vasques-ltda/docs`) updates across all supported locales (noting `ur`/`gn` Mintlify schema status if applicable).

<!-- Fixes #<issue> or Refs #<issue> -->
