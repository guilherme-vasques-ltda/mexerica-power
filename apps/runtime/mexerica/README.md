# Publicar a imagem de runtime do Mexerica

A imagem de runtime do Mexerica fica em `ghcr.io/guilherme-vasques-ltda/mexerica-runtime`, nas variantes `claude-code`, `codex`, `grok`, `antigravity`, `opencode`, `hermes` e `dsh`, para `linux/amd64` e `linux/arm64`. A receita é a mesma de [`../image`](../image) e [`../openab`](../openab); esta pasta guarda só o jeito de montar e publicar sem o GitHub Actions.

A montagem roda numa máquina descartável do [Boat](https://boat.dev), criada para cada publicação e apagada no fim, com ou sem erro. Nada fica rodando entre uma publicação e outra.

| Arquivo               | Onde roda                      | O que faz                                                                                         |
| --------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------- |
| `publicar-no-boat.sh` | No computador de quem publica  | Confere o token e o commit, cria a máquina, envia o código, roda a montagem, confere e apaga tudo |
| `montar-imagem.sh`    | Na máquina do Boat, nunca fora | Monta e publica as imagens e grava o digest de cada uma                                           |

## Antes da primeira vez

1. Chave do Boat: `boat api-key create mexerica-runtime --preset ci --ttl 90d`. Guarde no cofre e exporte como `BOAT_API_KEY`.
2. Token do GitHub para publicar: token clássico (_Settings → Developer settings → Personal access tokens → Tokens (classic)_) com **só** `write:packages`, de uma conta que pode criar pacotes na organização. Exporte como `MEXERICA_GHCR_PUBLISH_TOKEN`. O script recusa token com qualquer outra permissão.
3. No computador: `git`, `jq`, `curl` e o comando `boat` (`curl -fsSL https://boat.dev/install | sh`).

Os dois valores ficam só no cofre e no ambiente de quem publica. O script nunca os põe na linha de comando: o token vai à máquina do Boat num arquivo de modo 600, que a montagem apaga logo depois do login, e a máquina é criada sem cópia de disco e sem registro de saída no Boat (`--no-snapshots --no-monitoring --no-env`).

## Publicar a versão da `main`

```sh
apps/runtime/mexerica/publicar-no-boat.sh montar --com-versao
```

- Monta o commit atual de `origin/main`. `--commit <rev>` escolhe outro, desde que já esteja na `main`.
- A versão sai de `apps/runtime/package.json`. Cada variante recebe `<versão>-<variante>`, `latest-<variante>` e `commit-<sha>-<variante>`. Sem `--com-versao`, só a marca do commit.
- Se a consulta encontra a versão no registro, o script se recusa a sobrescrevê-la. A montagem grava só a marca do commit; a marca da versão é criada depois, logo após o registro confirmar (resposta 404) que ela não existe, e conferida em seguida. Qualquer outra resposta do registro, inclusive 200 sem digest, interrompe a publicação (`registro.sh`, testado em `registro.test.mjs`). O registro não tem “criar só se não existir”: entre a resposta 404 e a criação da marca sobra uma janela de segundos em que outra publicação simultânea da mesma versão poderia gravar antes; publique uma versão por vez. Para refazer, suba o número em `package.json`.
- O que roda com o token vem da `main` revisada: o script recusa rodar se ele mesmo difere do da `main`, e o montador enviado ao Boat sai do commit publicado. A base do `openab` é publicada sempre para as duas arquiteturas e entra na imagem pelo digest.
- A variante `claude-code-whatsapp` (o runtime em que roda o bot acordado pelo WhatsApp, só com o MCP do WhatsApp; veja `../image/mexerica/whatsapp-profile.mjs`) só é montada quando `--variantes` a nomeia. Para conferir a imagem: `docker run --rm -v "$PWD/apps/runtime/test:/smoke:ro" --entrypoint node -e MEXERICA_ACP_AGENT=/opt/nuphos-claude-agent-acp/node_modules/@agentclientprotocol/claude-agent-acp/dist/acp-agent.js <imagem> --test /smoke/claude-whatsapp-profile-smoke.mjs`, e um turno pelo openab da imagem: `MEXERICA_WHATSAPP_IMAGE=<imagem> node --test apps/runtime/test/claude-whatsapp-openab-smoke.mjs`.
- `--variantes "claude-code codex"` limita as variantes; `--plataformas linux/amd64` pula o arm64; `--tamanho xlarge` usa uma máquina maior (padrão `large`).
- O `arm64` é montado por emulação na máquina x86 do Boat. A primeira montagem compila o `openab` nas duas arquiteturas e demora; as seguintes reusam a base enquanto `apps/runtime/openab` não mudar.

Com `--com-versao`, o script também imprime o comando `gh release create runtime-v<versão>` e o texto da release, que lista cada imagem: é dela que o backend lê a versão nova. A release pede uma conta com escrita no repositório, que o token de pacotes não tem.

No fim, o script confere no registro, de fora da máquina de montagem, que cada marca aponta para o digest gravado, e imprime uma linha por marca:

```json
{"variante":"claude-code","tag":"ghcr.io/guilherme-vasques-ltda/mexerica-runtime:0.1.89-claude-code","digest":"sha256:..."}
```

Para o servidor, use sempre a referência imutável `ghcr.io/guilherme-vasques-ltda/mexerica-runtime@sha256:...` ou confira o digest depois do `pull`.

## Conferir uma imagem

```sh
docker pull ghcr.io/guilherme-vasques-ltda/mexerica-runtime:0.1.89-claude-code
docker buildx imagetools inspect ghcr.io/guilherme-vasques-ltda/mexerica-runtime:0.1.89-claude-code
```

Com o pacote público no GHCR, o `pull` funciona sem autenticação; em registros privados ou para aumentar o limite de taxa, faça `docker login ghcr.io` com um token só de leitura (`read:packages`).

## Limites

- A imagem não é assinada: a assinatura sem chave do fluxo herdado depende do GitHub Actions. A integridade vem do digest, conferido pelo script e no servidor, e cada imagem leva a proveniência e a lista de componentes que o BuildKit gera.
- A imagem não baixa nada das releases da origem. O host de dispositivo (`nuphos agent`, usado quando o contêiner recebe `NUPHOS_JOIN_TOKEN`) é montado do mesmo commit: `montar-imagem.sh` prepara o pacote do runtime local do Desktop para cada arquitetura e o entrega ao Dockerfile como o contexto `nuphos-agent`. Um `docker build` sem esse contexto gera uma imagem sem o host, que recusa a partida com token e funciona no resto.
- O backend lê as releases `runtime-vX.Y.Z` de `MEXERICA_RELEASES_REPOSITORY` para oferecer atualização. Em repositório público a leitura funciona sem token; `MEXERICA_RELEASES_TOKEN` (token fine-grained com Contents read-only) é opcional e útil para evitar limites de taxa da API do GitHub ou ao apontar para um fork privado.

## Ensaio do navegador do Agente

Nas imagens com host de dispositivo, o Chromium usa o usuário sem privilégios da imagem. O navegador fica desligado por padrão. Em uma bancada isolada, defina `MEXERICA_MANAGED_BROWSER=on` no servidor e no host gerenciado, e reinicie os dois. O host só anuncia a capacidade depois de conferir o vínculo reservado ao Agente e verificar namespaces de processo e seccomp no Chromium real. Se o ambiente impedir o isolamento, a conversa recebe o motivo da indisponibilidade. Para desligar, remova a variável ou use `MEXERICA_MANAGED_BROWSER=off` e reinicie os dois serviços. Desligar o navegador não libera controle humano do computador.

Computadores gerenciados que executam o CLI direto numa máquina virtual e imagens executadas em contêiner precisam de provas separadas. Na máquina virtual, rode o ensaio com o mesmo usuário e as mesmas restrições do serviço. No contêiner, o perfil padrão pode impedir que o Chromium crie seu próprio isolamento. Nesse caso, o navegador fica indisponível. Não remova o isolamento do contêiner, da máquina ou do Chromium.

Para verificar cada artefato local antes de publicar, execute a partir da raiz deste repositório e substitua `runtime:local` pela imagem final:

```sh
smoke_dir="$(mktemp -d)"
bun build apps/runtime/test/managed-browser-smoke.ts --target=node --outfile="$smoke_dir/browser.mjs"
chmod 755 "$smoke_dir"
chmod 644 "$smoke_dir/browser.mjs"
docker run --rm --network=none --cap-drop=ALL --security-opt=no-new-privileges \
  --mount "type=bind,src=$smoke_dir/browser.mjs,dst=/tmp/browser.mjs,readonly" \
  --entrypoint node runtime:local /tmp/browser.mjs
rm -r "$smoke_dir"
```

Repita no mesmo perfil de isolamento e na mesma arquitetura em que cada provedor roda. Anote provedor, arquitetura, resultado e motivo de indisponibilidade. O ensaio usa a conexão interna do navegador, duas conversas fictícias e um destino local recusado. A imagem pode passar no teste do binário e o provedor ainda recusar namespaces de usuário. Nesse caso, o host mantém o navegador indisponível.
