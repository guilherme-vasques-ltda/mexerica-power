# Troca para o perfil de produção com Redis

Passo a passo para levar um servidor que já roda esta receita no perfil de desenvolvimento para o perfil de produção, com Redis. Inclui o caminho de volta. Para um servidor novo, siga só o [README](README.md): o override já sobe no perfil de produção.

## O que muda

| Antes                                                    | Depois                                                                                       |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `NODE_ENV=development` e atalhos de pilha local          | `NODE_ENV=production`                                                                        |
| Sem Redis: gatilhos agendados e filas desligados         | Redis (Valkey) com Sentinel: gatilhos agendados, filas e fechamento do diário ligados        |
| Chave dos tokens de runtime derivada do segredo          | Chave em `OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY`, com o mesmo valor (os dados seguem legíveis) |
| Código de login pode sair no log                         | Código só por e-mail (Resend) ou pelo `nuphos-admin sign-in-code`                            |
| Runtime pode ser registrado como `ws://runtime:8080/acp` | Runtime novo é registrado como `ws://runtime.mexerica.svc:8080/acp`                          |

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
- Decida como os usuários recebem o código de login. No perfil de produção o código não sai mais no log:
  - com `RESEND_API_KEY` e `NUPHOS_EMAIL_FROM` no `.env`, o código vai por e-mail;
  - sem eles, quem administra gera o código com `docker compose exec backend nuphos-admin sign-in-code --email <email>` e passa para a pessoa, que escolhe "Continuar com e-mail" no app e digita o código. Sem um código gerado assim, pedir código pelo app dá erro 503 (`email_not_configured`).
- Leve ao servidor o pacote novo da `main`, como no passo 3 do README.

## No dia

Todos os comandos rodam como `mexerica`, em `~/mexerica-power/deploy/compose`.

1. Faça um backup agora, pelo serviço do backup, e anote o nome dele e o sha256 que o aviso de sucesso recebeu:

   ```sh
   systemctl --user start mexerica-backup.service
   ```

2. Guarde a configuração de hoje, para a volta:

   ```sh
   mkdir -m 700 -p ~/troca
   cp -p .env ~/troca/env.antes
   cp -p docker-compose.override.yml ~/troca/override.antes.yml
   ```

3. Acrescente ao `.env` as duas variáveis novas. A chave dos tokens de runtime tem de ter o mesmo valor que o backend usa hoje; com outro valor, as senhas de runtime e os tokens já gravados ficam ilegíveis. No perfil de desenvolvimento, sem chave no `.env`, o backend deriva essa chave do `NUPHOS_JWT_SECRET`. Por isso a chave é calculada dentro do contêiner do backend que está rodando, com o ambiente dele e a mesma regra do código: o segredo não vira argumento de processo no host, não aparece na tela e não vai para arquivo. Rode os comandos num shell sem `set -x`.

   Primeiro confira de onde vem a chave que o backend usa. O comando mostra só a origem, nunca o valor:

   ```sh
   deriva='const e = process.env
   const k = e.OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY || e.CLAUDE_CODE_PREVIEW_TOKEN_ENCRYPTION_KEY
   if (k) {
     console.error("origem: chave própria do .env")
     process.stdout.write(k)
   } else if (e.NODE_ENV !== "production" && /^(1|true|yes|on)$/i.test(e.NUPHOS_LOCAL_STACK || "") && e.NUPHOS_JWT_SECRET) {
     console.error("origem: derivada do NUPHOS_JWT_SECRET")
     const hmac = require("node:crypto").createHmac("sha256", e.NUPHOS_JWT_SECRET)
     process.stdout.write(hmac.update("nuphos-local-stack-token-encryption").digest("base64"))
   } else {
     console.error("origem: nenhuma")
     process.exit(1)
   }'
   docker compose exec -T backend node -e "$deriva" >/dev/null
   ```

   - `derivada do NUPHOS_JWT_SECRET`: é o caso de quem seguiu este guia. Siga para o bloco abaixo, que grava o valor derivado.
   - `chave própria do .env`: o servidor já usa uma chave própria. O bloco abaixo grava esse mesmo valor; não calcule outra.
   - `nenhuma`: o servidor antigo não usava chave de runtime, então não há token cifrado a preservar. Pule o bloco abaixo e rode o último bloco deste passo, que gera uma chave nova.

   Com a pilha ainda no ar, o bloco lê a chave em uso no backend e grava os valores direto no `.env`, sem mostrá-los. A chave só passa por variáveis do shell e por comandos internos dele (`[` e `printf`), então não vira argumento de nenhum processo. O bloco não grava nada se o shell tiver `OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY` ou `REDIS_PASSWORD` definida (o Compose usaria o valor do shell no lugar do `.env`), se o `.env` já tiver `REDIS_PASSWORD`, se não conseguir ler a chave, se o `.env` tiver mais de uma linha `OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY` ou se a que está lá for diferente da chave em uso. O valor do `.env` é comparado sem as aspas simples ou duplas que o envolvam, como o Compose o lê; se ele usar uma variável (`$`) fora de aspas simples, o bloco para, porque o Compose trocaria a variável pelo valor dela. Uma `OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY` vazia no `.env`, com ou sem aspas, é trocada pela chave em uso, gravada entre aspas simples para o Compose não interpretar um `$` dela (se a chave tiver aspas simples, o bloco para); uma igual fica como está:

   ```bash
   (
     if [ -n "${OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY+x}${REDIS_PASSWORD+x}" ]; then
       echo 'PARE: este shell define OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY ou REDIS_PASSWORD, e o Compose usaria esse valor no lugar do .env. Rode unset OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY REDIS_PASSWORD e rode de novo. Nada foi gravado.'
       exit 1
     fi
     if grep -q '^REDIS_PASSWORD=' .env; then
       echo 'PARE: o .env já tem REDIS_PASSWORD. Nada foi gravado.'
       exit 1
     fi
     chave=$(docker compose exec -T backend node -e "$deriva" 2>/dev/null)
     if [ -z "$chave" ]; then
       echo 'PARE: não li a chave em uso no backend. Nada foi gravado.'
       exit 1
     fi
     linhas=$(grep -c '^OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY=' .env)
     if [ "$linhas" -gt 1 ]; then
       echo 'PARE: o .env tem mais de uma linha OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY. Deixe só uma e rode de novo. Nada foi gravado.'
       exit 1
     fi
     atual=$(sed -n 's/^OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY=//p' .env)
     if [[ $atual == \'*\' ]]; then
       atual=${atual:1:-1}
     elif [[ $atual == *'$'* ]]; then
       echo 'PARE: a OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY do .env usa uma variável ($), que o Compose troca pelo valor dela. Escreva a chave sem variável e rode de novo. Nada foi gravado.'
       exit 1
     elif [[ $atual == \"*\" ]]; then
       atual=${atual:1:-1}
     fi
     if [ -n "$atual" ] && [ "$atual" != "$chave" ]; then
       echo 'PARE: a OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY do .env é diferente da chave em uso no backend. Com ela, os tokens gravados ficariam ilegíveis. Nada foi gravado.'
       exit 1
     fi
     if [ -z "$atual" ]; then
       if [[ $chave == *\'* ]]; then
         echo 'PARE: a chave em uso no backend tem aspas simples, e o bloco não consegue gravá-la de forma que o Compose leia o mesmo valor. Nada foi gravado.'
         exit 1
       fi
       sed -Ei "/^OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY=(''|\"\")?$/d" .env
       printf "OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY='%s'\n" "$chave" >> .env
     fi
     printf 'REDIS_PASSWORD=%s\n' "$(openssl rand -hex 32)" >> .env
   )
   unset deriva
   grep -c '^OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY=.\|^REDIS_PASSWORD=.' .env   # espera 2
   ```

   Só no caso `nenhuma`, em vez do bloco acima, rode este, que gera uma chave nova e a senha do Redis. Ele não grava nada se o shell tiver uma dessas duas variáveis definida ou se o `.env` já tiver `REDIS_PASSWORD` ou uma `OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY` preenchida (vazia, com ou sem aspas, ele troca):

   ```bash
   (
     if [ -n "${OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY+x}${REDIS_PASSWORD+x}" ]; then
       echo 'PARE: este shell define OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY ou REDIS_PASSWORD, e o Compose usaria esse valor no lugar do .env. Rode unset OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY REDIS_PASSWORD e rode de novo. Nada foi gravado.'
       exit 1
     fi
     if grep -q '^REDIS_PASSWORD=' .env || grep '^OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY=' .env | grep -qvE "=(''|\"\")?$"; then
       echo 'PARE: o .env já tem REDIS_PASSWORD ou OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY. Nada foi gravado.'
       exit 1
     fi
     sed -Ei "/^OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY=(''|\"\")?$/d" .env
     printf 'OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY=%s\nREDIS_PASSWORD=%s\n' "$(openssl rand -base64 32)" "$(openssl rand -hex 32)" >> .env
   )
   unset deriva
   grep -c '^OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY=.\|^REDIS_PASSWORD=.' .env   # espera 2
   ```

   Guarde os dois valores no cofre de senhas, junto com os outros do `.env`.

4. Ponha o override novo no lugar e confira a configuração. O segundo comando só lista os serviços; precisa aparecer `redis` e `redis-sentinel`:

   ```sh
   cp ~/mexerica-power/deploy/mexerica/docker-compose.override.yml .
   docker compose config --services
   ```

5. Suba a pilha:

   ```sh
   docker compose up -d --build --wait --wait-timeout 600
   docker compose ps
   ```

6. Confira:

   ```sh
   curl -s http://127.0.0.1:3000/health/ready    # {"status":"ok"}
   curl -s http://127.0.0.1:3000/health/redis    # {"status":"ok"}, e não "disabled"
   docker compose logs --since 10m backend | grep -o 'agent.trigger_scheduler.initialized\|journal.sealer.initialized' | sort -u   # as duas linhas
   ```

7. Reinicie uma vez dentro da janela e repita o passo 6:

   ```sh
   docker compose restart && docker compose up -d --wait --wait-timeout 600
   ```

8. Pelo app, confira com uma conta de teste: login, criar um bot, uma conversa completa, e um gatilho agendado para cada minuto numa conversa de teste. Veja o gatilho disparar e apague-o.

## Runtimes

Os runtimes já registrados seguem funcionando: o backend não confere de novo o endereço gravado. Um runtime novo do próprio servidor tem que ser registrado como `ws://runtime.mexerica.svc:8080/acp`. No perfil de produção o backend recusa `ws://` sem TLS para nomes fora de `.svc`, e o override dá esse apelido ao serviço `runtime` na rede interna.

## Caminho de volta

Se algo do passo 6 ou 8 falhar e não tiver correção dentro da janela, volte ao perfil de desenvolvimento. Esse perfil não pode ficar aberto a qualquer um, então a volta começa fechando o acesso de fora, e o endereço só reabre com a regra de acesso da Cloudflare na frente dele (veja o [README](README.md)).

1. Feche o acesso de fora, parando o túnel:

   ```sh
   docker compose stop cloudflared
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
   docker compose up -d --wait --wait-timeout 600 --remove-orphans --scale cloudflared=0
   curl -s http://127.0.0.1:3000/health/redis    # {"status":"disabled"}
   docker compose exec -T backend printenv NUPHOS_DEV_EMAIL_OTP_LOG   # false
   ```

   Confira também o login no perfil antigo, ainda sem o túnel, com a conta de teste (sem verificação em duas etapas). O primeiro comando mostra um código de uso único; digite-o quando o `read` pedir. O código vai para o `curl` pela entrada padrão, e a resposta, que traz a sessão, não aparece na tela:

   ```bash
   email=<email da conta de teste>
   docker compose exec -T backend nuphos-admin sign-in-code --email "$email"
   read -r -p 'Código: ' codigo
   printf '{"email":"%s","code":"%s"}' "$email" "$codigo" | curl -s -o /dev/null -w '%{http_code}\n' -H 'content-type: application/json' --data-binary @- http://127.0.0.1:3000/auth/email/verify-code   # 200
   unset codigo
   ```

   Se não der `200`, deixe o túnel parado e investigue antes de seguir.

4. Antes de religar o túnel, confira que a regra de acesso da Cloudflare está ativa: numa janela anônima, o endereço público tem de mostrar a tela de login do Access, e não o app. Só então:

   ```sh
   docker compose up -d cloudflared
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
