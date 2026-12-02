# Receita de servidor da Mexerica com túnel da Cloudflare

Como montar o servidor da Mexerica numa máquina Ubuntu, do zero, com contêineres sem root e endereço público por túnel da Cloudflare.

A base é a receita do upstream em [`deploy/compose`](../compose/README.md), que fica intocada. Esta pasta guarda só o que a Mexerica acrescenta:

| Arquivo                            | Para que serve                                                                               |
| ---------------------------------- | -------------------------------------------------------------------------------------------- |
| `docker-compose.override.yml`      | Ajustes para o Podman, religar depois do boot, e-mail, Composio e o serviço do túnel         |
| `cloudflared/config.example.yml`   | Configuração do túnel, sem a credencial                                                      |
| `env.exemplo`                      | Linhas que entram no `.env` além das que o `init-env.sh` gera                                |
| `arquivos-r2.sh`, `arquivos-r2.md` | Cópia dos arquivos entre o RustFS e o Cloudflare R2, com o passo a passo da troca e da volta |

Segredos (o `.env` e a credencial do túnel) nunca entram no repositório. Ficam no 1Password e no servidor.

## Limites desta receita

- A pilha usa o perfil de desenvolvimento do compose.
- Sem Redis, os gatilhos agendados e as filas em segundo plano ficam desligados.
- O banco e os arquivos ficam em volumes locais da máquina. Os arquivos de transferência e as skills podem ir para o Cloudflare R2: veja [arquivos-r2.md](arquivos-r2.md).
- A receita sozinha não liga backup; ele fica numa pasta à parte (veja abaixo).

Antes de pôr dados de gente de verdade, configure backup com restauração testada e o perfil de produção.

O backup cifrado, com envio a um bucket S3 compatível e restauração numa máquina limpa, está em [backup/README.md](backup/README.md). Siga o guia de lá: ligue o aviso de falha e o bloqueio do bucket (o script não confere o bloqueio; confira você, fora do servidor) e faça um ensaio de restauração antes de contar com ele. A restauração exige o sha256 do backup que o aviso de sucesso recebeu.

Enquanto a pilha estiver no perfil de desenvolvimento, deixe o endereço público restrito a quem testa, por exemplo com uma regra de acesso da Cloudflare na frente dele. Configure o perfil de produção antes de divulgar o endereço.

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

Acrescente ao `.env` as linhas de [`env.exemplo`](env.exemplo), com os seus valores. Em `NUPHOS_PUBLIC_BACKEND_URL`, ponha o endereço público que o túnel vai servir, por exemplo `https://api.example.com`; sem ele, o `docker compose` para com erro. Em `NUPHOS_EMAIL_FROM`, use um remetente de um domínio seu verificado no Resend, por exemplo `Mexerica <no-reply@example.com>`.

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

**Atenção: só em servidor próprio de teste.** A verificação completa do upstream, `python3 smoke.py` na mesma pasta, cria usuários e times de teste no banco e reinicia todos os serviços no meio. Leva cerca de dois minutos. Nunca rode num servidor com gente usando.

**Atenção: só em servidor próprio de teste.** O par de comandos abaixo para e religa todos os contêineres, e o servidor fica fora do ar nesse intervalo. Nunca rode num servidor com gente usando. Ele confere que tudo volta depois de um boot sem reiniciar a máquina:

```sh
systemctl --user stop podman-restart.service    # para os contêineres
systemctl --user start podman-restart.service   # religa os de política "always"
```

## Armadilhas já vistas

- Dentro de `ssh ... 'bash -s' <<EOF`, o `docker compose exec` consome a entrada do script. Use `< /dev/null` em cada comando do compose.
- `sudo -u mexerica install /dev/stdin destino` falha por permissão. Use `sudo -u mexerica sh -c "umask 077; cat > destino"`.
- A receita usa `restart: unless-stopped`, que o Podman não religa depois de um boot. O override troca por `always`.
