# Pacotes completos de Bot

Bots que chegam prontos: instruções, primeira mensagem, skills, comandos, notas iniciais e rotinas desligadas. Aparecem em **Novo Bot → Começar com um modelo**, em "Bots completos". Vão embutidos no app: nada é baixado da internet.

## Regras

- **Só entra aqui o que funciona inteiro hoje.** Pacote que depende de função que ainda não existe não entra em `catalog.ts`.
- **As conexões são da pessoa.** O pacote só lista do que precisa e por quê. Não leva conexão, chave, conta nem autorização. O formato recusa esses campos.
- `requirements`: `required: true` quando o trabalho principal não existe sem a conexão; `false` quando ela só melhora. `provider` é o nome do serviço em Mexerica Plugins (`gmail`, `googledrive`).
- `needs`, numa skill ou num comando: a conexão sem a qual só aquele item para. Tem de estar em `requirements`.
- Notas iniciais (`memories`) são orientação e referência para a pessoa, até 30 de 500 caracteres. O Bot não lê: o que ele precisa seguir vai em `instructions` ou numa skill. Nunca dado nem histórico de alguém. A pessoa edita nas configurações do Bot.
- Skills são só texto, com `description` no cabeçalho, até 2 MB no total. Passam pela mesma verificação de qualquer skill.
- Rotinas chegam desligadas, sempre.
- Conteúdo de terceiros leva o crédito e a licença completa num `CREDITS.md` dentro da skill, que segue junto no pacote.

## Estrutura

```
packages/<id>/
  manifest.json      O Bot, no formato de importação, com source.application "mexerica-package"
  card.json          Como a tela mostra: autor, categoria, rosto, resumo, exemplos
  skills/<nome>/     As skills, em SKILL.md e arquivos de texto
  files.json         Gerado das skills por pack.ts; não edite
catalog.ts           Os pacotes oferecidos
```

## Criar ou mudar um pacote

1. Edite a pasta e aumente `source.version`.
2. Rode `node electron/mexerica/bot-packages/pack.ts` em `apps/desktop`.
3. Num pacote novo, inclua em `catalog.ts`.
4. Rode `pnpm test`.

## Atualização

A versão nova troca skills e comandos e atualiza instruções e notas que a pessoa não mudou. O que ela editou ou apagou fica como está. Rotina nova chega desligada; as que já existem não mudam. Nome, rosto, conversas e memória do Bot não são tocados.
