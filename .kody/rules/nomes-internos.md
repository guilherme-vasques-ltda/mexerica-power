---
title: "Não renomear nomes internos herdados"
scope: "pull-request"
path: []
severity_min: "high"
languages: ["jsts"]
buckets: ["maintainability"]
enabled: true
---

## Instructions

Aponte PR que renomeia, reorganiza ou reformata sem necessidade variáveis de ambiente `NUPHOS_*` e `ATLAS_*`, pastas, pacotes, coleções do banco ou nomes de serviço do chaveiro. Mudança nesses nomes só é aceita quando o PR explica o motivo e traz plano de transição.
