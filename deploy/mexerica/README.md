# Receita de servidor da Mexerica com túnel da Cloudflare

Como montar o servidor da Mexerica numa máquina Ubuntu, do zero, com contêineres sem root e endereço público por túnel da Cloudflare.

A base é a receita do upstream em [`deploy/compose`](../compose/README.md), que fica intocada. Esta pasta guarda só o que a Mexerica acrescenta:

| Arquivo                            | Para que serve                                                                                       |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `docker-compose.override.yml`      | Perfil de produção, Redis, ajustes para o Podman, religar depois do boot, e-mail, Composio e o túnel |
| `cloudflared/config.example.yml`   | Configuração do túnel, sem a credencial                                                              |
| `env.exemplo`                      | Linhas que entram no `.env` além das que o `init-env.sh` gera                                        |
| `producao.md`                      | Troca de um servidor que já roda no perfil de desenvolvimento, com o caminho de volta                |
| `arquivos-r2.sh`, `arquivos-r2.md` | Cópia dos arquivos entre o RustFS e o Cloudflare R2, com o passo a passo da troca e da volta         |

Segredos (o `.env` e a credencial do túnel) nunca entram no repositório. Ficam no 1Password e no servidor.

## Limites desta receita

- O banco, os arquivos e o Redis ficam em volumes locais da máquina.
- Um só Redis, sem réplica: o Sentinel está lá porque o backend só conecta por ele.
- Os arquivos de transferência e as skills podem ir para o Cloudflare R2: veja [arquivos-r2.md](arquivos-r2.md).
- A receita sozinha não liga backup; ele fica numa pasta à parte (veja abaixo).

Antes de pôr dados de gente de verdade, configure backup com restauração testada.

O backup cifrado, com envio a um bucket S3 compatível e restauração numa máquina limpa, está em [backup/README.md](backup/README.md). Siga o guia de lá: ligue o aviso de falha e o bloqueio do bucket (o script não confere o bloqueio; confira você, fora do servidor) e faça um ensaio de restauração antes de contar com ele. A restauração exige o sha256 do backup que o aviso de sucesso recebeu.

O override sobe o backend no perfil de produção, com Redis. Um servidor que já roda uma versão anterior desta receita, no perfil de desenvolvimento, troca de perfil pelo passo a passo de [producao.md](producao.md), que tem o caminho de volta. Não copie o override novo sem seguir esse passo a passo: sem a chave certa em `OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY`, as senhas de runtime já gravadas ficam ilegíveis.

## Nota de atualização

O `docker-compose.override.yml` não traz mais um endereço público fixo: ele lê `NUPHOS_PUBLIC_BACKEND_URL` do `.env`. Se você já usa uma versão anterior desta receita, acrescente ao `.env` a linha abaixo, com o seu endereço, antes de subir a pilha com o override novo:

```sh
NUPHOS_PUBLIC_BACKEND_URL=https://api.example.com   # troque pelo seu endereço público
```

Sem essa linha, todo comando do `docker compose` com o override novo termina com erro antes de mexer nos contêineres, inclusive `stop`, `restart` e `down`. Numa emergência, passe a variável só para aquele comando, por exemplo `NUPHOS_PUBLIC_BACKEND_URL=https://api.example.com docker compose down`. Uma variável com o mesmo nome exportada no shell tem prioridade sobre o `.env` e passa nessa checagem mesmo com um endereço antigo. Antes de subir, confira o valor que o compose vai usar e, se estiver errado, rode `unset NUPHOS_PUBLIC_BACKEND_URL` e confira de novo:

```sh
docker compose config | grep NUPHOS_PUBLIC_BACKEND_URL
```

## 1. Máquina (como administrador, com sudo)

Testado em Ubuntu 26.04, com os pacotes do próprio Ubuntu.

```sh
sudo apt-get update
sudo apt-get install -y podman podman-docker docker-compose-v2 uidmap passt dbus-user-session
```

Crie o usuário que roda o servidor, sem sudo e sem senha:

```sh
sudo adduser --disabled-password --gecos "" mexerica
sudo passwd -l mexerica
sudo chmod 700 /home/mexerica
sudo loginctl enable-linger mexerica    # os serviços do usuário continuam depois do logout
grep mexerica /etc/subuid /etc/subgid   # o adduser já reserva os ids; confira que aparecem
```

### Regra do AppArmor para o Podman sem root

No Ubuntu 26.04 o perfil AppArmor do `pasta` (a rede do Podman sem root) não aceita o sinal de encerramento vindo do `podman`. Sem a regra abaixo, `docker compose restart` e `down` terminam com `rootless netns: kill network process: permission denied` e deixam o backend parado.

O perfil `/etc/apparmor.d/usr.bin.pasta` é um arquivo do pacote `passt` e não lê a pasta `local/`, então a linha vai no próprio arquivo, antes do `}` final:

```
  # Mexerica: o Podman sem root (perfil "podman") encerra o pasta ao desmontar
  # a rede dos conteineres. Sem esta regra, restart e down terminam em erro.
  signal (receive) set=(term, kill) peer=podman,
```

Guarde uma cópia do original antes e recarregue o perfil depois:

```sh
sudo cp -p /etc/apparmor.d/usr.bin.pasta /root/usr.bin.pasta.original
# edite o arquivo
sudo apparmor_parser -r /etc/apparmor.d/usr.bin.pasta
```

Numa atualização do pacote `passt`, o `apt` pode perguntar se mantém a versão local do arquivo: mantenha, ou reaplique a linha.

## 2. Usuário `mexerica`

Entre como o usuário com `sudo -iu mexerica` e acrescente ao `~/.profile`:

```sh
export XDG_RUNTIME_DIR=/run/user/$(id -u)
export DBUS_SESSION_BUS_ADDRESS=unix:path=$XDG_RUNTIME_DIR/bus
export DOCKER_HOST=unix://$XDG_RUNTIME_DIR/podman/podman.sock
```

Saia, entre de novo e ligue o socket do Podman (o `docker compose` fala com ele) e o serviço que religa os contêineres depois de um boot:

```sh
systemctl --user enable --now podman.socket
systemctl --user enable podman-restart.service
```

## 3. Código e configuração

O servidor só precisa de `apps/backend` e `deploy/`. Gere um pacote a partir da `main` no seu computador e envie para `/home/mexerica/mexerica-power`:

```sh
git archive --format=tar.gz -o mexerica-servidor.tar.gz origin/main apps/backend deploy LICENSE NOTICE
```

No servidor, como `mexerica`:

```sh
mkdir -p ~/mexerica-power && tar -xzf mexerica-servidor.tar.gz -C ~/mexerica-power
cd ~/mexerica-power/deploy/compose
./init-env.sh                                      # gera .env (modo 600) com segredos novos
cp ../mexerica/docker-compose.override.yml .
```

Acrescente ao `.env` as linhas de [`env.exemplo`](env.exemplo), com os seus valores. Num servidor novo, gere `OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY` com `openssl rand -base64 32` e `REDIS_PASSWORD` com `openssl rand -hex 32`. Para webhooks de saída com cabeçalho, gere também `MEXERICA_WEBHOOK_ENCRYPTION_KEY` (veja [Chave dos cabeçalhos de webhook](#chave-dos-cabeçalhos-de-webhook)). Em `NUPHOS_PUBLIC_BACKEND_URL`, ponha o endereço público que o túnel vai servir, por exemplo `https://api.example.com`; sem ele, o `docker compose` para com erro. Em `NUPHOS_EMAIL_FROM`, use um remetente de um domínio seu verificado no Resend, por exemplo `Mexerica <no-reply@example.com>`. Sem o Resend, o código de login sai só pelo `nuphos-admin sign-in-code` (veja [producao.md](producao.md#antes-do-dia)).

### Acesso à imagem do runtime

O runtime vem de `ghcr.io/guilherme-vasques-ltda/mexerica-runtime`, publicado pela Mexerica (veja [apps/runtime/mexerica](../../apps/runtime/mexerica/README.md)). Com o pacote público no GHCR, o `podman pull` funciona sem autenticação; se usar um registro privado ou quiser evitar limites de taxa, autentique com um token só de leitura (`read:packages`) guardado no cofre. Como `mexerica`, uma vez:

```sh
podman login ghcr.io -u <usuario-do-github> --authfile ~/.config/containers/auth.json   # cole o token e tecle Enter
chmod 600 ~/.config/containers/auth.json
podman pull ghcr.io/guilherme-vasques-ltda/mexerica-runtime:"$(sed -n 's/^RUNTIME_TAG=//p' ~/mexerica-power/deploy/compose/.env)"
```

O `--authfile` grava o acesso no disco do usuário, que o Podman lê nos próximos `pull`; sem ele, o acesso some no próximo boot. O `pull` antes do `docker compose up` deixa a imagem pronta, e o compose não precisa baixá-la.

## 4. Túnel da Cloudflare

No computador onde o `cloudflared` está logado na sua conta da Cloudflare, a que tem a zona do seu domínio (o nome do túnel é livre):

```sh
cloudflared tunnel create mexerica-api
```

Ele mostra o id do túnel e grava a credencial em `~/.cloudflared/<id>.json`. Envie a credencial ao servidor sem deixá-la em pasta compartilhada. No servidor, como `mexerica`:

```sh
mkdir -m 700 ~/cloudflared
(umask 077; cat > ~/cloudflared/credenciais.json)   # cole ou redirecione o JSON
cp ~/mexerica-power/deploy/mexerica/cloudflared/config.example.yml ~/cloudflared/config.yml
chmod 600 ~/cloudflared/config.yml                  # depois edite, como abaixo
```

No `config.yml`, troque `<ID_DO_TUNEL>` pelo id e `api.example.com` pelo seu hostname público, sem `https://`, o mesmo host de `NUPHOS_PUBLIC_BACKEND_URL`. No painel da Cloudflare, na zona do seu domínio (por exemplo `example.com`), crie o registro `CNAME` com o nome do subdomínio (por exemplo `api`) apontando para `<id do túnel>.cfargotunnel.com`, com o proxy ligado.

## 5. Subir e verificar

Os comandos abaixo sobem os contêineres e depois só leem o estado de saúde do servidor:

```sh
cd ~/mexerica-power/deploy/compose
docker compose up -d --build --wait --wait-timeout 600
docker compose ps
curl -s http://127.0.0.1:3000/health/ready      # {"status":"ok"}
curl -s http://127.0.0.1:3000/health/redis      # {"status":"ok"}
```

Depois, de fora do servidor, confira o endereço público que você configurou, e não outro: ele é o valor de `NUPHOS_PUBLIC_BACKEND_URL` no `.env` e o hostname do `config.yml` do túnel. Com `https://api.example.com` como exemplo:

```sh
curl -s https://api.example.com/health/ready    # troque pelo seu endereço; espera {"status":"ok"}
```

Se o endereço estiver atrás de uma regra de acesso da Cloudflare, esse `curl` recebe a tela de login do Access, e não o estado do backend. Nesse caso, crie um token de serviço no Access, inclua-o na regra e mande as credenciais dele no pedido, sem liberar o endereço:

```sh
curl -s -H "CF-Access-Client-Id: $CF_ACCESS_CLIENT_ID" -H "CF-Access-Client-Secret: $CF_ACCESS_CLIENT_SECRET" \
  https://api.example.com/health/ready
```

A verificação completa do upstream, `smoke.py`, espera a pilha sem Redis e falha com este override. Confira o servidor com os passos 6 a 8 de [producao.md](producao.md#no-dia).

**Atenção: só em servidor próprio de teste.** O par de comandos abaixo para e religa todos os contêineres, e o servidor fica fora do ar nesse intervalo. Nunca rode num servidor com gente usando. Ele confere que tudo volta depois de um boot sem reiniciar a máquina:

```sh
systemctl --user stop podman-restart.service    # para os contêineres
systemctl --user start podman-restart.service   # religa os de política "always"
```

## Trocar a imagem do runtime num servidor que já roda

Servidor que ainda usa `ghcr.io/nuphos/runtime`: a troca passa para a imagem montada do nosso código, numa versão nova (por exemplo `0.1.89-claude-code`). As conversas e os arquivos do runtime ficam nos volumes e continuam.

1. Ponha a versão nova em `RUNTIME_TAG` no `.env` (por exemplo `RUNTIME_TAG=0.1.89-claude-code`).
2. Siga [Acesso à imagem do runtime](#acesso-à-imagem-do-runtime) com esse `RUNTIME_TAG` e confira o digest do `pull` com o da release `runtime-v<versão>`.
3. Atualize o código do servidor para uma `main` com esta receita, pelo caminho de sempre (seção 3).
4. Recrie só o runtime, num horário sem uso: as conversas em andamento nele são interrompidas. Os volumes `runtime-home` e `runtime-workspace` continuam.

   ```sh
   cd ~/mexerica-power/deploy/compose
   docker compose up -d runtime
   docker compose ps runtime                                    # healthy
   podman inspect --format '{{.ImageName}}' "$(docker compose ps -q runtime)"   # mostra ghcr.io/guilherme-vasques-ltda/mexerica-runtime:...
   ```

5. No app, abra um agente desse runtime e mande uma mensagem.
6. Opcional: em repositório público, o backend já lê as releases `runtime-vX.Y.Z` anonimamente; se quiser aumentar o limite de taxa da API do GitHub ou apontar `MEXERICA_RELEASES_REPOSITORY` para um fork privado, crie um token fine-grained com **Contents: read-only** nesse repositório, ponha em `MEXERICA_RELEASES_TOKEN` no `.env` e rode `docker compose up -d backend`.

Para voltar, devolva o `RUNTIME_TAG` antigo ao `.env`, ponha no override uma linha `image: ghcr.io/nuphos/runtime:${RUNTIME_TAG}` no serviço `runtime` e repita o passo 4. Cada versão nova do runtime é a mesma troca: mude o `RUNTIME_TAG`, faça o `podman pull` e o passo 4.

## Chave dos cabeçalhos de webhook

`MEXERICA_WEBHOOK_ENCRYPTION_KEY` cifra só os valores dos cabeçalhos dos webhooks de saída (Ajustes › Webhooks). Nenhum outro recurso a usa. Sem ela, salvar ou testar um webhook com cabeçalho dá erro 503; um webhook sem cabeçalho funciona sem ela.

- **Gerar** (uma vez, no servidor): `openssl rand -hex 32`. Tem de ter 32 bytes: 64 caracteres hexadecimais ou base64 de 32 bytes; outro tamanho dá erro 503. Ponha no `.env`, na linha `MEXERICA_WEBHOOK_ENCRYPTION_KEY=`, e recrie o backend (`docker compose up -d backend`).
- **Cópia de segurança:** guarde o valor no cofre de senhas, fora do servidor. O backup da pilha já leva o `.env` (veja [backup](backup/README.md)), então a restauração traz a chave junto; o pacote do backup é cifrado e deve ser tratado como segredo.
- **Restaurar:** ao restaurar em outra máquina, o `.env` do backup devolve a mesma chave. Se restaurar só o banco, ponha a mesma chave no `.env` novo antes de subir o backend.
- **Se for trocada ou perdida:** os cabeçalhos já salvos não abrem mais. As entregas desses webhooks falham (e o botão de teste também) até alguém editar o webhook e digitar os cabeçalhos de novo; nada mais é afetado. Para trocar de propósito, ponha a nova chave em `MEXERICA_WEBHOOK_ENCRYPTION_KEY` e a antiga em `MEXERICA_WEBHOOK_ENCRYPTION_KEY_PREVIOUS` (não passada pela receita por padrão: acrescente-a ao override), e rode o script de reencriptação do backend, ou digite os cabeçalhos de novo.
- **Mudou a URL do webhook:** os cabeçalhos salvos são descartados e é preciso digitá-los de novo na edição.

## Funções ligáveis

Arquivos dos bots (`MEXERICA_BOT_STORAGE=true`): ficam no volume `bot-storage`, montado em `/data/bot-storage` (`MEXERICA_BOT_STORAGE_DIR`). Num volume novo a pasta é do root; passe a posse dela ao usuário `bun` uma vez, antes de ligar a função: `docker compose run --rm --no-deps --user root --entrypoint chown backend -R bun:bun /data/bot-storage`.

O `docker-compose.override.yml` repassa ao backend todas as flags `MEXERICA_*` de função, cada uma com `false` quando o `.env` não a define, mais `MEXERICA_CLI_INSTALL_URL` e as variáveis de `MEXERICA_TRANSCRIPTION_*` (vazias por padrão; a transcrição só liga com `MEXERICA_TRANSCRIPTION=true`). Para ligar uma, ponha `MEXERICA_<NOME>=true` no `.env`, rode `docker compose up -d backend` e confira com `docker compose exec -T backend printenv MEXERICA_<NOME>`. Variável nova só chega ao backend se estiver no `environment` do override em uso: ao acrescentar uma flag no código, acrescente a linha aqui também.

## Login com Google

Com `GOOGLE_OAUTH_CLIENT_ID` e `GOOGLE_OAUTH_CLIENT_SECRET` no `.env` (veja `env.exemplo`), o servidor anuncia o Google e os apps mostram o botão sozinhos; com as duas vazias nada muda. No Google Cloud, crie um cliente OAuth do tipo "Aplicativo da Web" com o único endereço de retorno `<NUPHOS_PUBLIC_BACKEND_URL>/auth/social/google/callback` e os escopos `openid`, `email` e `profile`. Depois de preencher, rode `docker compose up -d backend`.

Esta etapa só liga o Google para contas novas. Quem já tem conta com o mesmo e-mail recebe a mensagem de que a conta já existe e entra pelo código; o Google não junta contas por e-mail.

## Chave própria no catálogo do Mexerica Plugins: atualizar e voltar

`MEXERICA_COMPOSIO_GENERIC_KEYS` vem desligada. Uma versão anterior do servidor não conhece as conexões por chave própria: ela as lista no prompt do bot e pode marcá-las como `needs_reconnect`; ela não executa nada nelas, porque o status delas não é `active` para ela. Por isso o passo abaixo é obrigatório. Sair da equipe, ser removido pelo administrador ou excluir a equipe apaga as conexões do catálogo daquele par pessoa-equipe e revoga as contas no fornecedor, com fila durável (`mexerica_composio_revocations`) e nova tentativa (detalhes em `docs/mexerica/composio-generic-keys.md`).

A versão anterior também não confere a entrada da conexão: se a pessoa saiu da equipe, voltou e a limpeza ainda não passou, ela usa a conexão da entrada encerrada, com a flag ligada ou desligada. Por isso as duas versões nunca atendem juntas, e uma varredura desta versão termina com sucesso, com o tráfego fechado, antes de qualquer troca. Produção tem uma réplica só, e o tráfego entra pelo túnel (`cloudflared`).

**Varredura confirmada.** A varredura roda pela primeira vez 30 segundos depois de o backend subir e depois a cada 5 minutos. O temporizador só a inicia: antes ela espera os índices e a limpeza das tentativas. Ela só terminou quando aparece no log o evento `composio.departure.sweep_done`, que sai a cada varredura concluída, mesmo sem nada para limpar, e traz só contagens (`pairs`, quantos pares ela limpou, e `revoking`, se os pedidos ao fornecedor rodaram). Um `composio.departure.sweep_failed` depois da subida (só a parte, `step`, e o nome do erro) quer dizer que ela não terminou: corrija a causa e espere a próxima. Para ver:

```sh
cd ~/mexerica-power/deploy/compose
docker compose logs --since 10m backend | grep -E 'composio.departure.sweep_(done|failed)'
```

Conta só o `sweep_done` com hora depois da última subida do backend.

**Só o backend.** Nos passos abaixo, suba ou recrie só o serviço `backend` (`docker compose up -d backend`). Nunca use o `docker compose up -d` geral da seção 5: ele sobe todos os serviços e reabre o túnel antes da varredura. O Compose fornecido não repassa `MEXERICA_COMPOSIO_GENERIC_KEYS` ao contêiner. Se você a pôs no `environment` do serviço `backend` no override, mudar o valor pede recriar o contêiner (`docker compose up -d --force-recreate backend`); `docker compose restart backend` mantém o valor antigo.

Os passos:

1. **Atualizar para esta versão.**
   1. Feche o tráfego: `docker compose stop cloudflared`.
   2. Pare o backend antigo e suba o novo só com `docker compose up -d backend`; nunca os dois ao mesmo tempo.
   3. Espere a varredura confirmada (acima). Com `revoking: true`, os pedidos ao fornecedor também rodaram.
   4. Reabra o tráfego: `docker compose up -d cloudflared`. Só então ligue a flag, se for o caso.
2. **Voltar para uma versão anterior**, com esta versão ainda no ar:
   1. Desligue a flag e recrie o backend: `docker compose up -d --force-recreate backend`. Um `restart` não basta, porque mantém o valor antigo.
   2. Revogue as conexões por chave: peça a cada pessoa que as remova no app, ou apague as contas no painel do fornecedor e, no Mongo, os documentos de `mexerica_composio_connections` com `genericKey: true`.
   3. Revogue as tentativas por chave. Remover no app só alcança conexões concluídas, e as tentativas não entram na fila do passo 6. Confira no Mongo os documentos de `mexerica_composio_connection_pending` com `genericKey: true`; para cada um, apague a conta correspondente no painel do fornecedor e só então apague o documento.
   4. Feche o tráfego (`docker compose stop cloudflared`), para nenhuma saída nova acontecer depois da varredura final.
   5. Reinicie só o backend (`docker compose restart backend`) e espere a varredura confirmada. A fila vazia sozinha não prova nada: é a varredura que acha o que uma saída deixou para trás.
   6. Confira que `mexerica_composio_revocations` está vazia: a versão antiga não processa essa fila. Uma linha com `failedAt` precisa ser revogada à mão no painel do fornecedor antes de ser apagada. Se ainda há linhas sem `failedAt`, espere a próxima varredura confirmada.
   7. Pare esta versão, suba só o backend anterior (`docker compose up -d backend`, com a imagem anterior) e só então reabra o tráfego (`docker compose up -d cloudflared`).
3. **Voltar a esta versão** depois de uma volta: o mesmo do passo 1. A anterior não revoga na saída da equipe; a varredura confirmada desta versão faz as saídas que ficaram para trás antes de o tráfego voltar.
4. Desligar a flag sozinha basta para esta versão parar de usar as conexões por chave, mas não protege uma versão antiga.
5. A conversão dos ids para minúsculas, feita na subida, não é desfeita na volta. A versão anterior acha as linhas quando recebe os ids em minúsculas, a forma que o app usa.

## Armadilhas já vistas

- Dentro de `ssh ... 'bash -s' <<EOF`, o `docker compose exec` consome a entrada do script. Use `< /dev/null` em cada comando do compose.
- `sudo -u mexerica install /dev/stdin destino` falha por permissão. Use `sudo -u mexerica sh -c "umask 077; cat > destino"`.
- A receita usa `restart: unless-stopped`, que o Podman não religa depois de um boot. O override troca por `always`.
- No perfil de produção, um runtime do próprio servidor é registrado como `ws://runtime.mexerica.svc:8080/acp`. O backend recusa `ws://runtime:8080/acp` (erro 422 `invalid_runtime_url`).
