# Troca para o perfil de produção com Redis

Passo a passo para levar um servidor que já roda esta receita no perfil de desenvolvimento para o perfil de produção, com Redis. Inclui o caminho de volta. Para um servidor novo, siga só o [README](README.md): o override já sobe no perfil de produção.

## O que muda

| Antes                                                    | Depois                                                                                |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `NODE_ENV=development` e atalhos de pilha local          | `NODE_ENV=production`                                                                 |
| Sem Redis: gatilhos agendados e filas desligados         | Redis (Valkey) com Sentinel: gatilhos agendados, filas e fechamento do diário ligados |
| Código de login pode sair no log                         | Código só por e-mail (Resend) ou pelo `mexerica-admin sign-in-code`                   |
| Runtime pode ser registrado como `ws://runtime:8080/acp` | Runtime novo é registrado como `ws://runtime.mexerica.svc:8080/acp`                   |

O Redis guarda filas e agendas num volume próprio, que sobrevive a um reinício. As agendas dos gatilhos (cron) o backend refaz a partir do banco ao subir. Os trabalhos que já estão na fila não: um acionamento de recurso aceito e ainda não processado (`resource-session-turn`) ou uma entrega de resposta adiada existe só no Redis. Se o volume do Redis for perdido, esses trabalhos se perdem e a restauração do banco não os traz de volta; as respostas em si ficam no banco e saem por outros gatilhos. O Redis não entra no backup: numa máquina nova ele começa vazio e só se perde o que estava na fila naquele momento. Numa restauração sobre um servidor que já roda, o volume do Redis fica como estava, e os trabalhos postos na fila depois do backup rodariam contra um banco que não os conhece. Por isso, nesse caso, apague o volume do Redis antes de subir o resto da pilha (antes do passo 7 da restauração), e só com o bloco abaixo.

Ao terminar, a restauração grava em `~/.local/state/mexerica-backup/ultima-restauracao` o motor Docker em que rodou e o contêiner do mongo que subiu (se a configuração do backup muda `ESTADO_DIR`, troque o caminho na primeira linha do bloco). O bloco parte desse registro e para sem apagar nada quando: não há registro; este shell fala com outro motor Docker (outro contexto ou `DOCKER_HOST`); o mongo registrado não existe mais, é de outra pasta ou não é o mongo que o Compose deste shell usaria (por exemplo, por um `COMPOSE_PROJECT_NAME` no ambiente); o backend já está no ar; o volume achado não é o `redis-data` desse projeto; ou você não digita o nome exato do volume. A restauração remove o contêiner do Redis, então o bloco o cria de novo, sem subir, só para achar o volume, com os mesmos `-f` e `--env-file` do passo 7. O bloco usa recursos do Bash (lista de argumentos e `read -p`), então cole o bloco inteiro num shell Bash, que é o padrão do usuário `mexerica`:

```bash
cd ~/mexerica-power/deploy/compose
(
  registro=${XDG_STATE_HOME:-$HOME/.local/state}/mexerica-backup/ultima-restauracao
  receita=(--env-file .env -f docker-compose.yml -f docker-compose.override.yml)
  motor=$(sed -n 's/^motor=//p' "$registro" 2>/dev/null)
  mongo=$(sed -n 's/^mongo=//p' "$registro" 2>/dev/null)
  if [ -z "$motor" ] || [ -z "$mongo" ] || [ "$(docker info -f '{{.ID}}' 2>/dev/null)" != "$motor" ]; then
    echo "PARE: não há registro da restauração em $registro, ou este shell fala com outro motor Docker. Nada foi apagado."
    exit 1
  fi
  projeto=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$mongo" 2>/dev/null)
  pasta=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$mongo" 2>/dev/null)
  daqui=$(docker compose "${receita[@]}" config 2>/dev/null | sed -n 's/^name: //p')
  if [ -z "$projeto" ] || [ "$pasta" != "$PWD" ] || [ "$projeto" != "$daqui" ]; then
    echo "PARE: o mongo da restauração não existe mais neste motor, é de outra pasta ou está no projeto '${projeto:-nenhum}', e este shell usaria '${daqui:-nenhum}'. Nada foi apagado."
    exit 1
  fi
  dc() { docker compose -p "$projeto" "${receita[@]}" "$@"; }
  if [ "$(docker inspect -f '{{.Id}}' "$(dc ps -q mongo)" 2>/dev/null)" != "$mongo" ] || [ -n "$(dc ps -q backend)" ]; then
    echo "PARE: o mongo do projeto '$projeto' não é o que a restauração subiu, ou o backend já está no ar. Nada foi apagado."
    exit 1
  fi
  dc create redis >/dev/null || exit 1
  vol=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}' "$(dc ps -aq redis)")
  dono=$(docker volume inspect -f '{{index .Labels "com.docker.compose.project"}}/{{index .Labels "com.docker.compose.volume"}}' "$vol" 2>/dev/null)
  if [ -z "$vol" ] || [ "$dono" != "$projeto/redis-data" ]; then
    echo "PARE: não achei o volume redis-data do projeto '$projeto'. Nada foi apagado."
    exit 1
  fi
  echo "Motor da restauração: $motor"
  echo "Projeto da restauração: $projeto"
  echo "Volume do Redis que será apagado: $vol"
  read -r -p 'Digite o nome exato do volume para apagar (qualquer outra coisa cancela): ' resposta
  if [ "$resposta" != "$vol" ]; then
    echo 'Cancelado. Nada foi apagado.'
    exit 1
  fi
  dc rm -sf redis && docker volume rm "$vol"
)
```

O `.env` e o override, que entram no backup, levam as variáveis novas.

## Antes do dia

- O backup do servidor está ligado, com aviso testado e uma restauração ensaiada ([backup/README.md](backup/README.md)).
- A janela está combinada com quem usa o servidor. O servidor fica fora do ar por alguns minutos.
- No `.env` da receita, defina `CLIENT_IP_SOURCE=cloudflare` antes de recriar o backend. Confirme que o backend só recebe tráfego público pelo túnel, conforme o [README](README.md#5-subir-e-verificar).
- Decida como os usuários recebem o código de login. No perfil de produção o código não sai mais no log:
  - com `RESEND_API_KEY` e `MEXERICA_EMAIL_FROM` no `.env` (o nome antigo `NUPHOS_EMAIL_FROM` também vale), o código vai por e-mail;
  - sem eles, quem administra gera o código com `docker compose exec backend mexerica-admin sign-in-code --email <email>` e passa para a pessoa, que escolhe "Continuar com e-mail" no app e digita o código. Sem um código gerado assim, pedir código pelo app dá erro 503 (`email_not_configured`).
- Se o computador na nuvem estiver ligado só com a conta instabox da equipe (`MEXERICA_BOX_TEAM_ACCOUNT_ONLY=true`), defina `LINODE_BYOK_ENCRYPTION_KEY` no `.env`. É ela que cifra a chave de API de cada conta conectada. Sem ela, no perfil de produção, conectar a conta dá erro 503 (`credential_key_unavailable`). Gere uma vez, no servidor, com `openssl rand -hex 32` (64 caracteres hexadecimais), guarde uma cópia no cofre e nunca troque nem perca o valor: as contas já conectadas ficariam ilegíveis e teriam de ser conectadas de novo.
- Leve ao servidor o pacote novo da `main`, como no passo 3 do README. Desempacote a pasta `deploy` inteira por cima da anterior: o `deploy/compose/docker-compose.yml` muda junto com o override (a partir do backend 0.187.0, por exemplo, ele repassa `MEXERICA_PUBLIC_BACKEND_URL` ao backend). Não guarde o `docker-compose.yml` da versão anterior para usar com o override novo.

## No dia

Todos os comandos rodam como `mexerica`, em `~/mexerica-power/deploy/compose`.

1. Faça um backup agora, pelo serviço do backup, e anote o nome dele e o sha256 que o aviso de sucesso recebeu:

   ```sh
   systemctl --user start mexerica-backup.service
   ```

2. Guarde a configuração de hoje, para a volta, e fixe a pilha que todos os comandos da troca e da volta usam. O Compose daria preferência a variáveis do shell (como `COMPOSE_FILE`, `COMPOSE_PROJECT_NAME` ou a senha do Redis) sobre o `.env` e os arquivos desta pasta. Por isso, daqui em diante, nenhum passo chama `docker compose` direto: todos usam `receita`, que roda o Compose sem o ambiente do shell, sempre com esta pasta, o `.env` dela e os dois arquivos `docker-compose.yml` e `docker-compose.override.yml` dela. O nome do projeto é lido uma vez aqui e fica gravado com a pasta. O último comando tem de mostrar o backend que está no ar; se não mostrar, pare e confira a pasta:

   ```bash
   mkdir -m 700 -p ~/troca
   cp -p .env ~/troca/env.antes
   cp -p docker-compose.override.yml ~/troca/override.antes.yml
   {
     printf 'pilha=%q\nprojeto=\n' "$PWD"
     cat <<'EOF'
   receita_com() {
     local arquivo_env=$1 override=$2
     shift 2
     env -i PATH="$PATH" HOME="$HOME" ${XDG_RUNTIME_DIR:+XDG_RUNTIME_DIR="$XDG_RUNTIME_DIR"} \
       ${DOCKER_HOST:+DOCKER_HOST="$DOCKER_HOST"} ${DOCKER_CONTEXT:+DOCKER_CONTEXT="$DOCKER_CONTEXT"} \
       docker compose ${projeto:+-p "$projeto"} --project-directory "$pilha" --env-file "$arquivo_env" \
       -f "$pilha/docker-compose.yml" -f "$override" "$@"
   }
   receita() { receita_com "$pilha/.env" "$pilha/docker-compose.override.yml" "$@"; }
   EOF
   } >~/troca/receita
   . ~/troca/receita
   projeto=$(receita config | sed -n 's/^name: //p')
   printf 'projeto=%q\n' "$projeto" >>~/troca/receita
   receita ps --status running backend
   ```

   Os passos seguintes rodam neste mesmo shell. Num shell novo, carregue de novo com `cd ~/mexerica-power/deploy/compose && . ~/troca/receita`.

3. Acrescente ao `.env` a senha do Redis. Rode os comandos num shell sem `set -x`. A partir do backend 0.185.0, o backend não usa mais chave para tokens de runtime, então não há chave a preservar nesta troca.

   Com a pilha ainda no ar, rode o bloco abaixo no shell do passo 2. Ele monta o `.env` novo num arquivo temporário ao lado do `.env`, que só o seu usuário lê, e só põe esse arquivo no lugar do `.env` depois de conferir, em silêncio, que a receita final (o `docker-compose.yml` com o override novo da `main` e o `.env` novo) entrega ao backend a senha do Redis que o bloco acabou de gerar. A senha só passa por variáveis do shell, por comandos internos dele e por pipes, então não vira argumento de nenhum processo nem aparece na tela. Se alguma conferência falhar, o temporário é apagado e o `.env` fica como estava. O bloco para sem gravar nada quando:

   - o shell define `REDIS_PASSWORD` (o Compose usaria o valor do shell no lugar do `.env`);
   - o `.env` já tem `REDIS_PASSWORD`;
   - a receita final não renderiza com o `.env` novo (por exemplo, falta `MEXERICA_PUBLIC_BACKEND_URL`) ou não entrega ao backend a mesma senha do Redis.

   ```bash
   (
     novo=""
     trap 'rm -f "$novo"' EXIT
     pare() {
       echo "PARE: $1 Nada foi gravado."
       exit 1
     }
     declare -F receita_com >/dev/null || pare 'este shell não carregou a seleção da pilha. Rode . ~/troca/receita (passo 2) e rode de novo.'
     [ -z "${REDIS_PASSWORD+x}" ] ||
       pare 'este shell define REDIS_PASSWORD, e o Compose usaria esse valor no lugar do .env. Rode unset REDIS_PASSWORD e rode de novo.'
     ! grep -Eq '^[[:space:]]*(export[[:space:]]+)?REDIS_PASSWORD[[:space:]]*[=:]' .env ||
       pare 'o .env já tem REDIS_PASSWORD.'
     senha=$(openssl rand -hex 32)
     novo=$(mktemp .env.novo.XXXXXX) || pare 'não consegui criar o arquivo temporário.'
     sed -e '$a\' .env >"$novo" && printf 'REDIS_PASSWORD=%s\n' "$senha" >>"$novo" ||
       pare 'não consegui montar o .env novo.'
     IFS= read -r senha_renderizada < <(
       receita_com "$novo" ~/mexerica-power/deploy/mexerica/docker-compose.override.yml config --format json 2>/dev/null |
         jq -r '.services.backend.environment.REDIS_PASSWORD // ""'
     )
     [ "$senha_renderizada" = "$senha" ] ||
       pare 'a receita final com o .env novo não renderiza ou não entrega ao backend a mesma senha do Redis.'
     mv -f "$novo" .env || pare 'não consegui pôr o .env novo no lugar.'
     echo 'OK: .env novo no lugar. A receita final entrega ao backend a senha do Redis nova.'
   )
   ```

   Guarde a senha no cofre de senhas, junto com os outros valores do `.env`.

4. Ponha o override novo no lugar e confira a configuração. O `cmp` confirma que o override no lugar é o mesmo que o passo 3 conferiu; a lista de serviços precisa mostrar `redis` e `redis-sentinel`:

   ```sh
   cp ~/mexerica-power/deploy/mexerica/docker-compose.override.yml . &&
     cmp ~/mexerica-power/deploy/mexerica/docker-compose.override.yml docker-compose.override.yml &&
     receita config --services
   ```

5. Suba a pilha:

   ```sh
   receita up -d --build --wait --wait-timeout 600
   receita ps
   ```

6. Confira:

   ```sh
   curl -s http://127.0.0.1:3000/health/ready    # {"status":"ok"}
   curl -s http://127.0.0.1:3000/health/redis    # {"status":"ok"}, e não "disabled"
   receita logs --since 10m backend | grep -o 'agent.trigger_scheduler.initialized\|journal.sealer.initialized' | sort -u   # as duas linhas
   ```

7. Reinicie uma vez dentro da janela e repita o passo 6:

   ```sh
   receita restart && receita up -d --wait --wait-timeout 600
   ```

8. Pelo app, confira com uma conta de teste: login, criar um bot, uma conversa completa, e um gatilho agendado para cada minuto numa conversa de teste. Veja o gatilho disparar e apague-o.

## Ligar uma flag depois da troca

O override repassa ao backend as flags da receita, e `scripts/mexerica/receita-flags.sh` confere essa passagem. A receita de reuniões usa `MEETING_NEW_JOINS_PAUSED=false` no `env.exemplo`. Numa instalação existente mantenha esse valor explícito na `.env` para não reintroduzir a pausa ao recriar: sem a variável, o Compose mantém `true`. A pausa não encerra reuniões em curso.

Para ligar uma flag num servidor que já roda: copie o override da `main` se ele mudou (passo 4 de [No dia](#no-dia)), ponha a linha no `.env`, reinicie só o backend e confira o valor dentro do contêiner:

```sh
receita up -d --no-deps --wait backend
receita exec -T backend printenv MEXERICA_<NOME>
```

Volta: tire a linha do `.env` e reinicie o backend do mesmo jeito.

### Admissão de novas esperas de computador

O backend não aceita novas esperas nem promoções da fila enquanto `/run/mexerica-computer-wait-open` estiver ausente. Cancelamento e recuperação continuam disponíveis. O marcador não persiste entre recriações: depois de conferir a saúde e a fila, restaure o estado anterior da admissão. Se estava aberta, use `receita exec -T --user 0 backend mkdir -m 0755 /run/mexerica-computer-wait-open`; se estava fechada, deixe o diretório ausente.

## Área de gestão

A entrada privada da gestão (MEP-557) só liga com estas condições, nesta ordem. Se alguma falhar, ela fica desligada.

1. **Rede separada.** Com o override da `main`, o backend entra na rede `gestao` com o nome `backend-gestao`, e o `cloudflared` também. O `runtime` não entra. Antes de ligar, prove de dentro do `runtime` que o nome não resolve e a porta não abre (as duas linhas têm de falhar):
   ```sh
   receita exec -T runtime sh -c 'getent hosts backend-gestao'
   receita exec -T runtime sh -c 'nc -z -w 3 backend-gestao 3010 || curl -sS -m 3 http://backend-gestao:3010/'
   ```
2. **Chave do canal,** gerada no próprio servidor, sem imprimir. A mesma chave vai como segredo do Worker do painel, e cada servidor (ensaio e produção) tem a sua:

   ```sh
   umask 077; printf 'MEXERICA_GESTAO_CHANNEL_SECRET=%s\n' "$(openssl rand -hex 32)" >>.env
   receita exec -T backend sh -c 'printf %s "$MEXERICA_GESTAO_CHANNEL_SECRET" | wc -c'   # 64
   ```

   Para trocar a chave, a atual vai para `MEXERICA_GESTAO_CHANNEL_SECRET_PREVIOUS` até o Worker receber a nova, e depois sai.

   Opcional, e de preferência já no primeiro dia: `MEXERICA_GESTAO_AUDIT_TERM_KEY`, gerada do mesmo jeito, separada da chave do canal, para que o HMAC dos termos de busca na trilha não mude quando a chave do canal girar. Ao ligar essa chave depois, os HMACs antigos deixam de casar com os novos: o mesmo termo, antes e depois, aparece como dois. Uma chave malformada (menos de 32 bytes em hex) mantém a entrada fechada.

3. **Origem e túnel:** `MEXERICA_GESTAO_ORIGIN=https://<endereço do painel>` no `.env`. No `config.yml` do túnel, uma regra de entrada para o endereço interno da entrada, com `service: http://backend-gestao:3010`, acima da regra 404.
4. **Ligar:** `MEXERICA_GESTAO_ENABLED=true` e reinicie só o backend, como em [Ligar uma flag](#ligar-uma-flag-depois-da-troca). O log mostra `gestao.server.listening`. Se mostrar `gestao.server.not_started`, a rede ou o nome estão faltando.
5. **Primeiro operador,** de dentro do backend, com registro na trilha:
   ```sh
   receita exec -T backend bun scripts/mexerica-gestao.ts grant --email <e-mail da conta> --role owner --days 90
   ```

Relatório de uso de conectores (só para o papel `owner`): as ações do catálogo do Mexerica Plugins já têm registro de até 180 dias. O resto (Mexerica Native, MCP e serviços do Plugins com cartão próprio) só é contado a partir do dia em que `MEXERICA_CONNECTOR_USAGE=true`, por `MEXERICA_CONNECTOR_USAGE_RETENTION_DAYS` dias (90 por padrão). Os códigos de conta do relatório vêm de `MEXERICA_GESTAO_AUDIT_TERM_KEY`: sem ela, a tela mostra só os totais, e trocá-la muda todos os códigos.

Desligar: `MEXERICA_GESTAO_ENABLED=false` e reinicie o backend. A lista de operadores e a trilha continuam guardadas.

**Antes de publicar a Gestão:** confira que todas as réplicas da entrada usam o mesmo Redis. Pessoas, Tickets, decisões de Denúncias e de Análise prévia e alterações de estoque exigem a confirmação compartilhada antes de salvar. Se o Redis estiver fora, o painel não salva mudanças; as consultas continuam como antes. Consultas de Pessoas também exigem Redis; as demais mantêm a verificação local. A trilha registra as recusas de escrita, sem guardar o pedido.

## WhatsApp no computador do bot (modo host)

O número do WhatsApp conecta no computador do Bot, nunca no servidor: a ponte é um componente que o Mexerica Desktop baixa e confere pelo hash fixado no app. O runtime do servidor não abre a ponte (`MEXERICA_WHATSAPP_BRIDGE=off` na imagem).

1. **Parear:** no `.env`, `MEXERICA_WHATSAPP=true` e `MEXERICA_WHATSAPP_HOST=true`, sem o `whatsapp.compose.yml`. Reinicie só o backend (como em [Ligar uma flag](#ligar-uma-flag-depois-da-troca)). O dono move o Bot para um computador com o Desktop aberto e pareia pelo painel do WhatsApp.
2. **Turnos (o bot responder):** gere a chave no próprio servidor, sem imprimir:
   ```sh
   umask 077; printf 'MEXERICA_WHATSAPP_SESSION_KEY=%s\n' "$(openssl rand -hex 32)" >>.env
   ```
   Ponha `MEXERICA_WHATSAPP_MCP_URL` (endereço público `https://` de `/mexerica-whatsapp-turn/mcp`) e `MEXERICA_WHATSAPP_TURN_TEAMS` (ids da equipe piloto) e suba com `-f ../mexerica/whatsapp-turns.compose.yml` depois do override. `MEXERICA_WHATSAPP_RUN_TURNS` continua `false` nesse arquivo; só a equipe piloto roda turnos.
3. **Conferir sem mostrar o valor:** `receita exec -T backend sh -c 'printf %s "$MEXERICA_WHATSAPP_SESSION_KEY" | wc -c'` tem de dar 64.

Trocar a chave: a atual vai para `MEXERICA_WHATSAPP_SESSION_KEY_PREVIOUS` e uma nova entra no lugar. As credenciais de turno duram no máximo 8 minutos, então a anterior pode sair depois disso.

## Runtimes

A partir do servidor 0.184.0, o registro de runtime por endereço acabou: a rota responde 410, e o runtime entra como computador (`mexerica-admin join-token` e depois `mexerica agent --join`). Os runtimes registrados por endereço antes disso deixam de ser usados.

Ao subir o backend 0.184.x, **antes de atualizar os runtimes**, limpe os registros antigos (com a função `receita` de [No dia](#no-dia)):

```sh
receita exec -T backend mexerica-admin remove-registered-runtimes --dry-run
receita exec -T backend mexerica-admin remove-registered-runtimes
```

O primeiro comando só mostra as contagens: runtimes registrados, reservas que apontam para eles e conversas presas a eles. Confira os números e rode o segundo. Ele apaga os registros, as reservas e esses vínculos das conversas. Depois disso, atualize os runtimes e ligue cada um de novo como computador.

**O comando só existe até o backend 0.184.x.** A partir do 0.185.0 a origem tirou o registro, a limpeza e o pareamento, e o servidor não lê mais esses registros. Por isso, quem está abaixo do 0.184.0 sobe primeiro para uma versão 0.184.x, roda a limpeza acima e só depois sobe para o 0.185.0 ou mais novo. Pular direto deixa conversas presas a runtimes que não existem mais, sem comando para soltá-las. A partir do 0.185.0, o backend também não lê mais a chave dos tokens de runtime das versões anteriores: depois que a troca estiver confirmada, a linha dela pode sair do `.env` (a volta para o 0.184.x usa o `.env` guardado em `~/troca`).

**Senha da conta dona do runtime.** O computador do runtime entra com a conta de quem gerou o `join-token`. Trocar a senha dessa conta encerra todas as sessões dela, inclusive a do computador do runtime: o runtime tenta de novo o token já usado e fica reiniciando com "join token is invalid, used or expired". Não troque essa senha sem fazer o join de novo logo depois: gere outro token com `mexerica-admin join-token --team <id> --label <nome> --cli-provisioned`, ponha no `.env` no lugar do anterior e recrie só o `runtime`. O join novo cria outro computador; mova os Bots para ele (painel do Bot › Runtime no Desktop, ou "Trocar runtime" no celular) antes de remover o antigo.

Num servidor ainda abaixo do 0.184.0, um runtime registrado como `ws://runtime.mexerica.svc:8080/acp` segue funcionando. No perfil de produção, o backend recusa `ws://` sem TLS para nomes fora de `.svc`, e o override dá esse apelido ao serviço `runtime` na rede interna.

## Publicar a CLI com o runtime local

O computador na nuvem (Box), e qualquer `mexerica agent` sem o runtime do Desktop, baixa o runtime local de `https://download.mexerica.app/cli/v<versão>/`, a mesma pasta dos binários da CLI. Ele só o aceita quando o `.sha256` vem com o `.sha256.sig` da chave da release, assinado para aquela versão. Por isso a CLI e o runtime saem juntos, do mesmo commit:

1. Na pasta da publicação ficam os quatro binários da CLI (`nuphos-<alvo>.tar.gz`, cada um com o seu `.sha256`) e o runtime de cada plataforma (`nuphos-agent-<plataforma>.tar.gz` com o seu `.sha256`). O runtime sai do job `agent` do `release-cli.yml`: `node local-runtime/prepare.mjs --targets <plataformas> --require`, depois `bun build electron/main/local-runtime/cli-host.ts --target=node --format=esm --external @napi-rs/keyring`, `tar -czf` e `sha256sum`.
2. No Mac que guarda a chave da release no Keychain, em `apps/desktop`: `node scripts/mexerica/publicar-downloads.mjs cli <pasta> <X.Y.Z>`. O script sobe todo `nuphos-*.tar.gz` da pasta e assina cada `.sha256`, inclusive o do runtime, gravando `.sig` e `.sshsig` ao lado com o nome `cli/v<X.Y.Z>/<arquivo>.sha256`, o mesmo que a CLI confere. O teste "the local runtime beside a CLI release goes up with its checksum signed for that version" prova isso.
3. Confira no site público: `curl -fsSI https://download.mexerica.app/cli/v<X.Y.Z>/nuphos-agent-linux-x64.tar.gz.sha256.sig` responde 200. O script não exige o runtime na pasta, então uma publicação sem ele passa e deixa os Boxes sem entrar.

## Caminho de volta

**Pedidos delegados do Berga.**

A pausa de próximas etapas vem desligada. Antes de anunciar `requestPause: 1`,
confirme a compatibilidade de **todas** as réplicas da API, consumidores de fila e
executores de recuperação. Confira também o índice único parcial
`(teamId, userId, parkedSlot)` para pedidos `running` com `parkedSlot` presente.
Uma versão antiga pode ignorar a pausa ou executar pedidos sem vaga além do limite.
Sem capacidade dos dois lados, o cliente não deve oferecer a ação.

O servidor continua sem a opção `requestPause` na montagem de `createBergaRoutes`.
Os modos abaixo são internos, não parâmetros enviados pelo cliente:

| Opção                        | Leitura e ações do titular                                                                                                                   |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Ausente ou `false` (padrão)  | Sem capacidade anunciada. Pausar e retomar respondem 404.                                                                                    |
| `true`                       | A Torre oferece pausa das próximas etapas e retomada explícita.                                                                              |
| `'resume-only'` (manutenção) | A Torre mantém a versão 1 e os controles só nos pedidos pausados ou pausando. Novas pausas respondem 404, inclusive em telas desatualizadas. |

O cancelamento definitivo é independente desses modos. Nenhuma mudança de modo
retoma ou cancela um pedido. Clientes anteriores ao controle ignoram os campos
novos. Clientes compatíveis usam a mesma versão durante a manutenção: a ausência
de `pause` no pedido em andamento oculta o botão, sem exigir atualização do app.

**Antes de desligar a capacidade ou reverter a versão**, siga estes passos:

1. Passe todas as réplicas que aceitam pausas para `'resume-only'` e aguarde as
   gravações em trânsito. Confirme que nenhum outro canal admite novas pausas e que
   o titular ainda vê e pode retomar ou cancelar as existentes. Uma réplica em
   `true` ainda aceita pausas; uma em `false` esconde a retomada. Se não puder
   confirmar o modo em toda a implantação, não desligue nem reverta.
2. No banco de cada implantação, conte os pedidos abertos de **todas** as equipes,
   inclusive as inativas. A consulta abaixo é somente de leitura:

   ```js
   db.mexerica_berga_requests.countDocuments({
     status: 'running',
     $or: [{ pausedAt: { $exists: true } }, { parkedSlot: { $exists: true } }],
   })
   ```

3. Se a contagem não for zero, falhar ou não cobrir todas as equipes, **pare a troca**.
   Sem a capacidade, um pedido pausado pode parecer em andamento e ficar sem opção
   de retomada. Aguarde a escolha explícita do titular e confira novamente logo antes
   da troca, ainda com novas pausas bloqueadas. Não apague marcas, não exclua pedidos
   e não force retomada ou cancelamento para liberar a troca.

Pausar impede novas etapas, mas as já encaminhadas podem continuar. Retomar usa as
permissões atuais de cada Bot, sem conceder novas autorizações. **Cancelar é definitivo**:
solicita a parada das etapas em curso e preserva o que já aconteceu, sem permitir
retomada. Nunca use cancelamento como substituto da pausa.

Se algo do passo 6 ou 8 falhar e não tiver correção dentro da janela, volte ao perfil de desenvolvimento. Esse perfil não pode ficar aberto a qualquer um, então a volta começa fechando o acesso de fora, e o endereço só reabre com a regra de acesso da Cloudflare na frente dele (veja o [README](README.md)).

Rode a volta no shell da troca, ou num shell novo depois de `cd ~/mexerica-power/deploy/compose && . ~/troca/receita` (passo 2 de [No dia](#no-dia)).

1. Feche o acesso de fora, parando o túnel:

   ```sh
   receita stop cloudflared
   ```

2. Ponha de volta a configuração antiga e deixe o código de login fora do log, mesmo que o `.env` guardado o ligasse:

   ```sh
   cp -p ~/troca/env.antes .env
   cp -p ~/troca/override.antes.yml docker-compose.override.yml
   sed -i '/^NUPHOS_DEV_EMAIL_OTP_LOG=/d' .env
   printf 'NUPHOS_DEV_EMAIL_OTP_LOG=false\n' >> .env
   ```

3. Suba o perfil antigo sem o túnel e confira:

   ```sh
   receita up -d --wait --wait-timeout 600 --remove-orphans --scale cloudflared=0
   curl -s http://127.0.0.1:3000/health/redis    # {"status":"disabled"}
   receita exec -T backend printenv NUPHOS_DEV_EMAIL_OTP_LOG   # false
   ```

   Confira também o login no perfil antigo, ainda sem o túnel, com a conta de teste (sem verificação em duas etapas). O bloco pede o e-mail da conta e mostra um código de uso único; digite-o quando o `read` pedir. O código vai pela entrada padrão para dentro do mesmo backend que o emitiu, que o confere na própria porta interna; nenhum outro serviço da máquina o recebe. A resposta, que traz a sessão, não aparece na tela:

   ```bash
   read -r -p 'E-mail da conta de teste: ' email
   receita exec -T backend mexerica-admin sign-in-code --email "$email"
   read -r -p 'Código: ' codigo
   printf '{"email":"%s","code":"%s"}' "$email" "$codigo" |
     receita exec -T backend node -e 'let c = ""; process.stdin.on("data", (d) => (c += d)).on("end", async () => { const r = await fetch("http://127.0.0.1:" + process.env.PORT + "/auth/email/verify-code", { method: "POST", headers: { "content-type": "application/json" }, body: c }); console.log(r.status) })'   # 200
   unset codigo email
   ```

   Se não der `200`, deixe o túnel parado e investigue antes de seguir.

4. Antes de religar o túnel, confira que a regra de acesso da Cloudflare está ativa: numa janela anônima, o endereço público tem de mostrar a tela de login do Access, e não o app. Só então:

   ```sh
   receita up -d cloudflared
   ```

   Sem a regra de acesso, deixe o túnel parado: o endereço público fica fora do ar até a próxima tentativa da troca.

O `--remove-orphans` tira os contêineres do Redis. O volume `redis-data` fica. Não o apague com um `docker volume rm` solto: apague só pelo bloco de [O que muda](#o-que-muda), que confere o motor e o mongo registrados pela restauração e para se não baterem. Sem esse registro, deixe o volume onde está; o perfil antigo não o usa.

Na volta, os dados criados no perfil de produção ficam:

- logins, times, bots, conversas e arquivos seguem valendo;
- gatilhos agendados ficam no banco, mas não disparam;
- um runtime registrado como `ws://runtime.mexerica.svc:8080/acp` fica offline, porque o override antigo não tem o apelido. Registre de novo como `ws://runtime:8080/acp`.

O banco não muda de formato com a troca. Só use a restauração do backup se o banco tiver estragado.

## Verificação completa

A verificação do upstream (`smoke.py`) espera a pilha sem Redis e falha no perfil de produção. Use os passos 6 a 8 acima.

## Endereço privado dos Bots de fora

Apps que só aceitam conector sem login (Muse por link, Dots no ChatGPT) chamam o servidor num endereço que leva a chave da conexão no caminho (`/mexerica-bot-bridge/k/…/mcp`). O servidor mascara esse caminho em todo log e trace. Na frente dele:

- o túnel fica em `--loglevel info` (fixo no `docker-compose.override.yml`); em `debug` ele grava o endereço de cada pedido;
- nenhum proxy, WAF ou coletor na frente do servidor pode gravar o caminho dos pedidos; se gravar, desligue com `MEXERICA_BOT_BRIDGE_PRIVATE_ADDRESS=false` (o Muse volta ao cabeçalho e o Dots some do menu);
- um endereço que vazou se troca na página da conexão ("Gerar novo endereço") ou some ao desconectar.
