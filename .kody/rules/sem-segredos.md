---
title: "Sem segredo, token ou endereço interno no código"
scope: "file"
path: []
severity_min: "critical"
languages: ["jsts"]
buckets: ["security"]
enabled: true
---

## Instructions

Aponte chave de API, token, senha, endereço interno real ou dado pessoal real escrito no código, nos testes, nos textos ou nos comentários. Valores de teste claramente sintéticos e endereços de loopback usados por testes locais (como 127.0.0.1) não contam. Valores reais devem vir de variável de ambiente ou de configuração, nunca do arquivo versionado.

### Bad example

```ts
const apiKey = "sk-live-1234567890";
```

### Good example

```ts
const { resendApiKey: apiKey } = config.email;
```
