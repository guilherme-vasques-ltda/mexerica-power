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

Aponte qualquer chave de API, token, senha, endereço IP, hostname interno ou dado pessoal escrito no código, nos testes, nos textos ou nos comentários. Valores devem vir de variável de ambiente ou de configuração, nunca do arquivo versionado.

### Bad example
```ts
const apiKey = "sk-live-1234567890";
```

### Good example
```ts
const apiKey = process.env.PROVIDER_API_KEY;
```
