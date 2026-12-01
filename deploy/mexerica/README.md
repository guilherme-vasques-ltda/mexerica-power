# Servidor de produção da Mexerica

Como montar o servidor da Mexerica numa máquina Ubuntu, do zero, com contêineres sem root e endereço público por túnel da Cloudflare.

A base é a receita do upstream em [`deploy/compose`](../compose/README.md), que fica intocada. Esta pasta guarda só o que a Mexerica acrescenta:

| Arquivo                          | Para que serve                                                                       |
| -------------------------------- | ------------------------------------------------------------------------------------ |
| `docker-compose.override.yml`    | Ajustes para o Podman, religar depois do boot, e-mail, Composio e o serviço do túnel |
| `cloudflared/config.example.yml` | Configuração do túnel, sem a credencial                                              |
| `env.exemplo`                    | Linhas que entram no `.env` além das que o `init-env.sh` gera                        |

Segredos (o `.env` e a credencial do túnel) nunca entram no repositório. Ficam no 1Password e no servidor.

## Estado atual e o que ainda falta

Este passo a passo descreve o servidor que está no ar em `https://api.mexerica.app` desde 01/12/2026. Ele ainda roda o perfil da receita do upstream, que é um perfil de desenvolvimento:

- `NODE_ENV=development` e **sem Redis**: gatilhos agendados, filas em segundo plano e o fechamento do diário ficam desligados.
- Arquivos no RustFS local, não no R2. O envio de arquivos do Desktop para fora do servidor ainda não funciona.
- **Sem backup.**
- O contêiner `runtime` roda no servidor, como na receita. Em produção os bots rodam nos computadores das pessoas.

Esses pontos são o resto da MEP-2 no Linear. Atualize esta página quando cada um mudar.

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

Acrescente ao `.env` as linhas de [`env.exemplo`](env.exemplo), com os valores do 1Password.

## 4. Túnel da Cloudflare

No computador onde o `cloudflared` está logado na conta da Cloudflare da Mexerica:

```sh
cloudflared tunnel create mexerica-api
```

Ele mostra o id do túnel e grava a credencial em `~/.cloudflared/<id>.json`. Envie a credencial ao servidor sem deixá-la em pasta compartilhada. No servidor, como `mexerica`:

```sh
mkdir -m 700 ~/cloudflared
(umask 077; cat > ~/cloudflared/credenciais.json)   # cole ou redirecione o JSON
cp ~/mexerica-power/deploy/mexerica/cloudflared/config.example.yml ~/cloudflared/config.yml
chmod 600 ~/cloudflared/config.yml                  # e troque <ID_DO_TUNEL> pelo id
```

No painel da Cloudflare, zona `mexerica.app`, crie o registro `CNAME` de nome `api` apontando para `<id do túnel>.cfargotunnel.com`, com o proxy ligado.

## 5. Subir e verificar

```sh
cd ~/mexerica-power/deploy/compose
docker compose up -d --build --wait --wait-timeout 600
docker compose ps
curl -s http://127.0.0.1:3000/health/ready      # {"status":"ok"}
curl -s https://api.mexerica.app/health/ready   # de qualquer lugar
```

A verificação completa do upstream roda com `python3 smoke.py` na mesma pasta, em cerca de dois minutos. Ela cria usuários e times de teste no banco e reinicia todos os serviços no meio.

Para conferir que tudo volta depois de um boot sem reiniciar a máquina:

```sh
systemctl --user stop podman-restart.service    # para os contêineres
systemctl --user start podman-restart.service   # religa os de política "always"
```

## Armadilhas já vistas

- Dentro de `ssh ... 'bash -s' <<EOF`, o `docker compose exec` consome a entrada do script. Use `< /dev/null` em cada comando do compose.
- `sudo -u mexerica install /dev/stdin destino` falha por permissão. Use `sudo -u mexerica sh -c "umask 077; cat > destino"`.
- A receita usa `restart: unless-stopped`, que o Podman não religa depois de um boot. O override troca por `always`.
