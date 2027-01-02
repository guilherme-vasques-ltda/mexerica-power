# Skills de outros apps: desenho da tela (MEP-2813)

Rascunho para aprovação. Não é código do produto. Dados inventados. Cada tela tem `.png` e `.html`, em claro e escuro.

1. `1-desligada`: como começa.
2. `2-ligada`: três pastas, uma desligada.
3. `3-recusada`: uma skill recusada e uma que pede "Atenção".
4. `4-pasta-vazia`.

## O que é lido

- `~/.claude/skills`, `~/.agents/skills` e as pastas que a pessoa adicionar.
- Cada subpasta com um `SKILL.md`, com todos os seus arquivos. Atalhos que levam para fora da pasta esperam a pessoa conferir.
- Com a chave desligada, só os nomes e a contagem, sem sair do computador.

## O que é enviado

- O conteúdo dos arquivos das skills em pastas ligadas, para as skills pessoais da conta, na equipe atual. Só as conversas da própria pessoa as usam.
- Limites de hoje: arquivo até 10 MB, skill até 4 MB e menos de 200 arquivos, total de 1.800 arquivos e 28 MB.
- A verificação roda no servidor, na skill inteira, antes de qualquer parte ficar salva.

## Quando deixa de ser usado

- Desligar a chave geral ou a da pasta apaga da conta o que veio dali. Vale na próxima mensagem; a resposta em andamento termina com o que já tinha.
- Sem internet, a remoção fica pendente até a conexão voltar.
- Hoje é diferente: desligar "Manter sincronizado" só para de enviar, e as cópias ficam na conta.

## Tamanho do trabalho

Médio, em 2 PRs, só Desktop e servidor, sem dependência nova.

1. Servidor e envio: verificar a skill inteira antes de salvar e devolver o motivo e o lugar de cada recusa.
2. Tela: chave geral, chave por pasta, remoção ao desligar, textos nos 21 idiomas, novidades, guias e testes.

## Para decidir

- **Lugar:** esta tela substitui "Sincronizar minha configuração", em Avançado. O envio do `CLAUDE.md`, que mora lá, ganha chave própria. Recomendado.
- **Quem já sincroniza:** continua ligado. "Começa desligada" vale para quem nunca ligou. Recomendado.
- **Pastas ao ligar:** todas começam ligadas, como desenhado, porque a lista aparece antes.
