# Modelos de Bot do Mexerica

Bots prontos que o app oferece em **Novo Bot → Começar com um modelo**. Cada modelo é um Bot com instruções, primeira mensagem e rotinas opcionais. Os arquivos vão embutidos no app: nada é baixado da internet.

## Regras

- Rotinas sempre chegam desligadas (`requestedEnabled: false`). Só a pessoa liga.
- Por padrão o Bot só lê e rascunha. Toda instrução traz a mesma regra de aprovação: gravar, enviar ou publicar só depois de mostrar o conteúdo e o destino e receber a confirmação explícita da pessoa, a cada vez. Rotinas só leem e rascunham.
- Integrações só são listadas, com o motivo de cada uma (`required: false`). O modelo não conecta nada.
- Texto em português do Brasil, em linguagem simples. Os modelos de negócio falam com donos de pequeno negócio; os modelos de **Desenvolvimento** e **Incidentes e plantão** falam com times de produto e engenharia. O Bot responde no idioma de quem escreve.
- Nada de preço, segredo, endereço de serviço, nome de máquina ou dado pessoal. O conteúdo vira instrução de Bot.
- O avatar é o id de uma Mexeriquinha (`apps/backend/src/lib/agent/mexeriquinhas.json`).

O teste `bot-templates.test.ts` confere essas regras em todos os modelos.

## Estrutura

```
templates/<id>/
  manifest.json   O Bot que é importado, no formato de pacote de Bot do app
  template.json   Como o catálogo mostra: autor, categoria, avatar, resumo, exemplos
catalog.ts        Lista os modelos embutidos, na ordem do catálogo
```

`manifest.json`: `source.templateId` igual ao nome da pasta e `source.version` em versão semântica, aumentada a cada mudança; `requirements` com as integrações; `bots` com exatamente um Bot (`name`, `instructions`, `greeting`, `schedules`).

Para adicionar um modelo: crie a pasta com os dois arquivos, inclua-a em `catalog.ts` e rode `pnpm test` em `apps/desktop`.

## Origem e licença

O formato e o modelo `mexerica-guia` foram adaptados do modelo `nuphos-guide` do repositório nuphos/bot-templates, Copyright 2026 Zeabur, Inc., sob a Apache License, Version 2.0. A adaptação traduziu o texto para o português do Brasil e o reescreveu para o Mexerica. Os demais modelos desta pasta são do Mexerica. Veja o `NOTICE` na raiz do repositório.
