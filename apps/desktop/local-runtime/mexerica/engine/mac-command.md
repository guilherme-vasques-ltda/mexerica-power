# Executor local de Git no macOS (laboratório, desligado)

Este módulo não registra uma ferramenta, não aciona o cartão e não muda a oferta do
motor. O host precisa aprovar o comando exato em Automático, passar a identidade
`[pasta, dev, ino]` do cartão, cancelar ao revogar a autorização e tratar a saída
como dado externo. O SHA-256 do supervisor deve vir do build confiável, nunca do
modelo, da pasta selecionada ou de um manifesto ao lado do binário não verificado.

## Escopo e limites

Aceita somente `git init`, `git add [--] <caminhos>` e
`git diff [--cached|--staged] [-- <caminhos>]`. Caminhos são relativos, literais e
sem aspas, glob, espaços ou segmentos especiais. Envie cada operação separadamente.
Não é um terminal Bash geral: `setsid`, pipelines, scripts, encadeamento, acesso a
remoto e qualquer outro comando são recusados. O Bash fixo recebe um script
constante e os argumentos Git por posição, nunca o texto da aprovação como código.

O supervisor abre a pasta componente por componente sem seguir links, confirma
dispositivo/inode e usa `fchdir` no descritor. O processo de trabalho nasce em
sessão própria sem terminal, recebe um ambiente novo e tem `RLIMIT_NPROC=0` como
usuário não privilegiado. A sandbox também nega criação de processos, rede (inclusive
sockets Unix), IPC Mach e execução fora do Bash/Git fixos. Assim não se depende
de sinal para um grupo ou de enumerar processos: o único PID de trabalho é filho
direto do supervisor. Fim do controle (inclusive morte do host), prazo ou saída
excessiva levam a `SIGKILL` e `waitpid` antes do retorno. Em conclusão normal
`waitpid` recolhe o próprio Git, sem descendentes.

O executor só aceita pastas pertencentes ao usuário, sem escrita para terceiros,
em um volume local e abaixo de `/private/tmp` ou da pasta temporária do usuário
informada pelo macOS. Use uma pasta de laboratório confiável, sem credenciais,
submontagens nem vínculos físicos para arquivos privados. O perfil permite ler o projeto, consultar
metadados do sistema de arquivos e gravar apenas em `.git` e na HOME temporária.
Não é uma barreira contra um processo já fora da sandbox e rodando como o mesmo
usuário, contra alterações concorrentes maliciosas dos caminhos liberados pelo
perfil ou contra segredos já colocados na pasta autorizada. Não use em Acesso total,
em repositórios com dados reais nem como isolamento de conta. `sandbox-exec` é
uma interface legada: não há fallback se for indisponível. A política e a
compatibilidade do Git precisam ser provadas em cada ambiente macOS pretendido
antes de ligar.

## Build e testes pontuais, sem instalar nem ativar

Na raiz do repositório, em um Mac com Node 24 e Xcode ou CLT ativo:

```sh
set -eu
work=$(mktemp -d)
work=$(cd "$work" && pwd -P)
trap 'rm -rf "$work"' EXIT
native=apps/desktop/local-runtime/mexerica/engine

sh "$native/mac-command-build.sh" \
  "$work/supervisor" "$work/probe-supervisor" "$work/probe"
shasum -a 256 "$work/supervisor"

MEXERICA_TEST_MAC_COMMAND="$work/supervisor" \
MEXERICA_TEST_MAC_COMMAND_PROBE="$work/probe-supervisor" \
  node --test apps/desktop/electron/main/mexerica/engine/workspace-command-mac.test.ts
```

No Mac, os três testes marcados `Darwin` precisam passar, não pular. Eles provam
Git local, recusa de identidade/hash/link, leitura e escrita fora da área,
bloqueio de criação de processo e execução externa, conexões TCP e Unix,
ambiente limpo, cancelamento, prazo e limite de saída. O binário de sondagem e
seu supervisor são exclusivos dos testes: não devem ser empacotados. Para um
artefato de laboratório posterior, o único candidato é `supervisor`, com o
hash emitido pelo build; a receita acima não instala nem publica nada.

No Linux, além dos testes Node (com os casos Darwin pulados), a mesma rotina C
de supervisão pode ser exercitada sem fingir que Seatbelt existe:

```sh
set -eu
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
clang -std=c11 -D_DEFAULT_SOURCE -Wall -Wextra -Werror \
  apps/desktop/local-runtime/mexerica/engine/mac-command-supervisor.test.c \
  -o "$work/supervisor-test"
"$work/supervisor-test"
```
