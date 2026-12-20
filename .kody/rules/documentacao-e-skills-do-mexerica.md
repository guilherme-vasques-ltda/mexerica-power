---
title: "Manter OpenWiki e documentação de usuário (skills do Berga e docs.mexerica.app) sempre atualizados"
scope: "pull-request"
path: []
severity_min: "high"
languages: []
buckets: ["maintainability", "documentation"]
enabled: true
---

## Instructions

O Mexerica mantém duas camadas complementares de documentação — ambas precisam permanecer sincronizadas com o código:

1. **OpenWiki (`openwiki/`):** documentação técnica gerada para agentes e engenharia, com evidências por linha de código. Não edite `openwiki/` à mão; garanta que o código e os docs fonte continuem consistentes para a regeneração automática do OpenWiki (`scripts/mexerica/openwiki.mjs`).
2. **Documentação voltada ao usuário e ao Berga/Bots:**
   - Manual integrado em `apps/backend/src/lib/agent/builtin-skills/skills/mexerica/references/*.md` (lido por todos os Bots e pela tool `mexerica_docs` do Berga).
   - Site público `docs.mexerica.app` (repositório `guilherme-vasques-ltda/docs`, páginas em `pt-br/` e `en/`).

Aponte todo PR que adicionar, alterar, renomear, mudar limites ou ligar/desligar um recurso visível ao usuário (Berga, Torre, Diretor, Bots, Tarefas, Caixa de entrada, Calendário/Automações/Loops, Áreas pessoais, Projetos, Drive/Arquivos, Memórias, Skills, Conectores/Plugins/MCP/Webhooks, IA/Motores/Computadores/VPS, Voz/Mamute, Skyberga, WhatsApp/Reuniões, Segurança/Cofre/Incógnito, Onboarding ou superfícies Desktop/Mobile/Chrome/CLI) sem:

- Atualizar o arquivo correspondente em `apps/backend/src/lib/agent/builtin-skills/skills/mexerica/references/*.md` no mesmo PR (em linguagem simples, fiel aos limites e flags reais, sem nomes internos `nuphos-*` ou `mcp__*`); e
- Registrar na descrição do PR se o site `docs.mexerica.app` precisa de atualização correspondente (ou já foi atualizado) e se há impacto para a próxima atualização do OpenWiki.
