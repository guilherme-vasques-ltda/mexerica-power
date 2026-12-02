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

O Redis guarda filas e agendas num volume próprio, que sobrevive a um reinício. As agendas dos gatilhos (cron) o backend refaz a partir do banco ao subir. Os trabalhos que já estão na fila não: um acionamento de recurso aceito e ainda não processado (`resource-session-turn`) ou uma entrega de resposta adiada existe só no Redis. Se o volume do Redis for perdido, esses trabalhos se perdem e a restauração do banco não os traz de volta; as respostas em si ficam no banco e saem por outros gatilhos. O Redis não entra no backup: numa máquina nova ele começa vazio e só se perde o que estava na fila naquele momento. Numa restauração sobre um servidor que já roda, o volume do Redis fica como estava, e os trabalhos postos na fila depois do backup rodariam contra um banco que não os conhece. Por isso, nesse caso, apague o volume do Redis antes de subir o resto da pilha (antes do passo 7 da restauração). A restauração remove o contêiner do Redis, então o primeiro comando o cria de novo, sem subir, só para achar o volume. Os comandos usam os mesmos `-f` e `--env-file` do passo 7, para não seguir um `COMPOSE_FILE` do `.env`:

```sh
cd ~/mexerica-power/deploy/compose
dc() { docker compose --env-file .env -f docker-compose.yml -f docker-compose.override.yml "$@"; }
dc create redis
vol=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}' "$(dc ps -aq redis)")
echo "$vol"   # termina em _redis-data; se vier vazio, pare aqui
dc rm -sf redis
docker volume rm "$vol"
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

3. Acrescente ao `.env` as duas variáveis novas. A chave dos tokens de runtime tem que ter o mesmo valor que o backend deriva hoje do `NUPHOS_JWT_SECRET`; com outro valor, as senhas de runtime e os tokens já gravados ficam ilegíveis. Por isso o segredo é lido do backend que está rodando, e não do texto do `.env` (lá ele pode estar entre aspas, que o Compose tira). Com a pilha ainda no ar, os comandos abaixo gravam os valores direto no `.env`, sem mostrá-los na tela, e não gravam nada se o segredo vier vazio:

   ```sh
   segredo=$(docker compose exec -T backend printenv NUPHOS_JWT_SECRET)
   if [ -n "$segredo" ]; then
     chave=$(printf %s nuphos-local-stack-token-encryption | openssl dgst -sha256 -hmac "$segredo" -binary | base64)
     printf 'OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY=%s\nREDIS_PASSWORD=%s\n' "$chave" "$(openssl rand -hex 32)" >> .env
   else
     echo 'ERRO: não li o NUPHOS_JWT_SECRET do backend; pare aqui'
   fi
   unset segredo chave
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

Se algo do passo 6 ou 8 falhar e não tiver correção dentro da janela:

```sh
cp -p ~/troca/env.antes .env
cp -p ~/troca/override.antes.yml docker-compose.override.yml
docker compose up -d --wait --wait-timeout 600 --remove-orphans
curl -s http://127.0.0.1:3000/health/redis    # {"status":"disabled"}
```

O `--remove-orphans` tira os contêineres do Redis. O volume `redis-data` fica; apague com `docker volume rm` quando não for mais voltar ao perfil de produção.

Na volta, os dados criados no perfil de produção ficam:

- logins, times, bots, conversas e arquivos seguem valendo;
- gatilhos agendados ficam no banco, mas não disparam;
- um runtime registrado como `ws://runtime.mexerica.svc:8080/acp` fica offline, porque o override antigo não tem o apelido. Registre de novo como `ws://runtime:8080/acp`.

O banco não muda de formato com a troca. Só use a restauração do backup se o banco tiver estragado.

## Verificação completa

A verificação do upstream (`smoke.py`) espera a pilha sem Redis e falha no perfil de produção. Use os passos 6 a 8 acima.
