---
title: "Texto visível ao usuário passa pelo sistema de tradução"
scope: "file"
path: ["apps/desktop/src/**/*.{ts,tsx}"]
severity_min: "high"
languages: ["jsts"]
buckets: ["maintainability"]
enabled: true
---

## Instructions

Todo texto que a pessoa vê no desktop (rótulos, status, erros, títulos) deve usar o sistema de tradução em `apps/desktop/src/i18n`, com chave nos arquivos de todos os idiomas existentes. Aponte string literal visível fixa no componente.

### Bad example

```tsx
<button>Save changes</button>
```

### Good example

```tsx
<button>{t("settings.save")}</button>
```
