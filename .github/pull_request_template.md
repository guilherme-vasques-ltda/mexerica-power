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
- [ ] **i18n (all 21 languages):** Every new or updated user-facing string (UI, errors, notifications, emails, docs) is translated in all 21 supported languages (`en`, `pt-BR`, `es`, `fr`, `id`, `ja`, `ko`, `th`, `zh-CN`/`zh-Hans`, `zh-TW`/`zh-Hant`, `hi`, `pt-PT`, `it`, `bn`, `ru`, `ur`, `gn`, `es-AR`, `de`, `pl`, `uk`) across every affected surface. (Mark `n/a` if no user-facing copy changed.)
- [ ] **Plain language & glossary:** Translations sound simple and natural in each native language, keep AI/product glossary terms unchanged (`Skills`, `MCP`, `API`, `CLI`, `prompt`, `token`, `webhook`, `OAuth`, `SDK`, `URL`, `Bot`, `Berga`, `Mexerica`, and proper model/brand names), and avoid forbidden product words (`"Mexerica Engine"`, `"runtime"`, `"harness"`, bare `"Agent"`).
- [ ] **RTL (`ur`):** Verified right-to-left layout (`dir="rtl"` / logical CSS / native mobile RTL) when UI or HTML pages changed.
- [ ] **Docs parity:** Updated matching bundled reference doc (`apps/backend/src/lib/agent/builtin-skills/skills/mexerica/references/*.md`) and tracked matching `docs.mexerica.app` (`guilherme-vasques-ltda/docs`) updates across all supported locales (noting `ur`/`gn` Mintlify schema status if applicable).

<!-- Fixes #<issue> or Refs #<issue> -->
