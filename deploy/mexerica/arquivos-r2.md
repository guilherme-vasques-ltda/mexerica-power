# Arquivos no Cloudflare R2

Como tirar os arquivos do produto do RustFS da máquina e guardá-los no Cloudflare R2, como copiar os arquivos que já existem e como voltar atrás. Vale para um servidor montado com o [guia desta pasta](README.md).

| O quê                                                        | Hoje                    | Depois da troca                                         |
| ------------------------------------------------------------ | ----------------------- | ------------------------------------------------------- |
| Arquivos de transferência (enviados e baixados pelo Desktop) | RustFS da máquina       | R2, bucket `nuphos-file-transfers` (padrão; ver abaixo) |
| Skills editáveis                                             | RustFS da máquina       | R2, bucket `nuphos-skills` (padrão; ver abaixo)         |
| Diário de auditoria                                          | RustFS da máquina       | RustFS da máquina (não muda)                            |
| Backup                                                       | Banco, RustFS e config. | O mesmo, mais uma cópia dos buckets do R2               |

Nada muda no código. O [override](docker-compose.override.yml) lê do `.env` três variáveis, `ARQUIVOS_S3_ENDPOINT`, `ARQUIVOS_S3_CHAVE_ID` e `ARQUIVOS_S3_CHAVE_SECRETA`. Com `ARQUIVOS_S3_ENDPOINT` vazio, tudo fica no RustFS, como hoje. Preenchido, o backend passa a guardar transferências e skills no endereço indicado.

A chave do R2 só vai ao endereço de fora e a do RustFS só ao RustFS. O serviço `guarda-arquivos` do override confere isso antes de o backend subir, e os scripts de cópia, backup e restauração fazem a mesma conferência ([conferir-arquivos.sh](conferir-arquivos.sh)) antes de mexer em qualquer coisa. Com `ARQUIVOS_S3_ENDPOINT` preenchido, ele exige `https://` só com o servidor (sem caminho), as duas chaves preenchidas e diferentes das do RustFS. Vazio, exige as duas chaves vazias também. Se algo não combina, o backend não sobe e os scripts param com `ERRO` sem mostrar a chave.

## Por que o diário de auditoria fica no RustFS

O diário grava cada lote com bloqueio de objeto (_Object Lock_), para que nem o próprio servidor consiga apagá-lo ou trocá-lo durante o prazo. A API S3 do R2 não implementa _Object Lock_ (`PutObjectLockConfiguration`, `GetObjectLockConfiguration` e a retenção por objeto aparecem como não implementadas na [página de compatibilidade](https://developers.cloudflare.com/r2/api/s3/api/)). No R2, o fechamento do diário falharia. Por isso ele continua no volume do RustFS, que já entra no backup.

A receita do Compose habilita e verifica o Object Lock no bucket do diário antes de sinalizar que o RustFS está pronto. Ao atualizar, use também o `docker-compose.yml` novo e recrie o contêiner do RustFS mantendo o volume atual. O bucket existente é atualizado no lugar, sem ser recriado; a configuração de retenção por objeto continua no backend.

## Nomes dos buckets: o padrão continua `nuphos-*`; `mexerica-*` é escolha após a cópia (MEP-395 Lote 3)

A receita continua usando `nuphos-file-transfers` e `nuphos-skills` **por padrão** — os mesmos nomes que o `rustfs-init` cria num servidor existente. Atualizar a receita, sem mexer no `.env`, não troca balde nenhum: o backend segue lendo e gravando onde já lia e gravava, e o backup segue copiando os buckets certos. Os nomes `mexerica-*` entram **só por escolha explícita no `.env`** (`ARQUIVOS_TRANSFERENCIAS_BUCKET`/`ARQUIVOS_S3_BALDE_TRANSF` e `ARQUIVOS_SKILLS_BUCKET`/`ARQUIVOS_S3_BALDE_SKILLS` no override), e só depois de copiar os objetos (seção "Trocar o nome dos buckets" abaixo): cada transferência guarda no banco o nome do bucket e a região do arquivo, e o backend lê esse nome gravado para baixar, então declarar o nome novo sem ter copiado faz os arquivos sumirem. Na troca RustFS→R2, as transferências antigas não são importadas (as que existem falharam e estão pendentes); as skills são copiadas. A região fica `us-east-1`, que o R2 aceita como apelido da região `auto`.

O balde do diário (`nuphos-journal`) **não muda**: ele mora só no RustFS da pilha, com Object Lock, e renomear exigiria dump/restore do journal — fora desta troca.

## Trocar o nome dos buckets (R2 `nuphos-*` → `mexerica-*`)

Mesma janela e mesma trava da troca RustFS→R2 acima; o destino é outro bucket no mesmo R2. Resumo — o passo a passo completo continua valendo, trocando "RustFS" pela origem e "R2" pelos buckets novos:

1. Crie no painel R2 os buckets `mexerica-file-transfers` e `mexerica-skills` (localização automática, sem acesso público) e a regra de ciclo de vida de 2 dias no de transferências. Anote um token com Object Read & Write restrito aos dois — pode ser o mesmo token de hoje, desde que ele cubra os quatro buckets durante a transição; depois da troca, restrinja-o aos novos.
2. Com o backend parado e a marca da troca no lugar (16 minutos de espera dos endereços assinados, como na troca de endereço), copie bucket a bucket **sem apagar nada**: origem `nuphos-file-transfers` → destino `mexerica-file-transfers`, origem `nuphos-skills` → destino `mexerica-skills`, conferindo arquivo por arquivo (hash) antes de subir. O script `arquivos-r2.sh` copia entre o RustFS da pilha e o S3 de fora com os nomes que a receita declara; para a troca de nome no mesmo R2, use a cópia com os nomes de origem/destino dos dois lados (o `--concluir` confere o nome que a receita entrega ao backend contra o nome anotado na cópia, então copie com os nomes que o `.env` novo vai declarar).
3. Com a cópia conferida, declare os nomes novos no `.env` (`ARQUIVOS_TRANSFERENCIAS_BUCKET=mexerica-file-transfers`, `ARQUIVOS_SKILLS_BUCKET=mexerica-skills`), suba o backend e confira: `printenv` dos dois nomes de variável e um envio+download no Desktop.
4. **Ponto de volta**: se algo falhar, volte o `.env` aos nomes antigos e suba de novo — os objetos nos buckets antigos não foram tocados. Só apague os buckets `nuphos-*` depois de uma semana sem erro e de um backup conferido (o backup baixa os buckets que a receita declara; confira no manifesto que ele levou os nomes novos).

Quem aplica esta troca no servidor é a MEPO-154 (janela de manutenção agendada); este PR muda só a receita e os scripts, nada em produção.

## O que criar na Cloudflare antes

No painel da Cloudflare, em R2:

1. Crie os buckets com os nomes que o `.env` vai declarar (padrão: `nuphos-file-transfers` e `nuphos-skills`; só crie `mexerica-*` se o `.env` declarar esses nomes, depois da cópia), com localização automática. Não ligue acesso público nem domínio próprio: celular, Desktop e o computador do bot enviam e baixam por endereço assinado, válido por 15 minutos, direto na API S3. Não precisa de regra de CORS: o envio sai dos aplicativos, não de uma página web.
2. Crie um token de API do R2 com permissão _Object Read & Write_, restrito a esses dois buckets. Anote a _Access Key ID_ e a _Secret Access Key_ no cofre de senhas. Não use o token do bucket de backup: são chaves separadas.
3. Anote o endereço da API S3 da conta, `https://<ID_DA_CONTA>.r2.cloudflarestorage.com`.
4. No bucket de transferências (o nome que o `.env` declarar), crie uma regra de ciclo de vida que apaga os objetos com mais de 1 dia. O arquivo é de passagem: quando o computador do bot confirma que baixou, o backend apaga o objeto na hora, e o registro da transferência some depois de 24 horas. A regra é só a rede de segurança para o que nunca foi confirmado. Sem ela, os arquivos esquecidos se acumulam no R2 e em cada backup.

## Antes do dia

- O backup do servidor está ligado, com aviso testado e uma restauração ensaiada ([backup/README.md](backup/README.md)).
- A versão nova do backup precisa do `jq`. Como administrador, uma vez: `sudo apt-get install -y jq`.
- A janela está combinada com quem usa o servidor. O backend fica parado durante a cópia, de alguns segundos a poucos minutos.
- A lista de origens aprovadas está na pasta da pilha, com o endereço da API S3 da conta conferido no painel da Cloudflare (passo 3 de "O que criar na Cloudflare antes"). O comando pede o endereço e grava uma linha:

  ```sh
  cd ~/mexerica-power/deploy/compose
  read -rp 'Endereco da API S3 da conta: ' origem && printf '%s\n' "$origem" >arquivos-origens-aprovadas && unset origem
  ```

  É a única origem de fora que o `guarda-arquivos`, o backup, a cópia e a restauração aceitam: um `ARQUIVOS_S3_ENDPOINT` que não seja igual a uma linha dela é recusado antes de qualquer dado sair, e o override novo não sobe sem o arquivo. Uma linha por origem; o que vem depois de `#` é comentário. A lista fica no servidor e não vai no backup: numa máquina nova, crie-a de novo antes de restaurar.

- A máquina baixa a imagem `docker.io/rclone/rclone:1.76.0` na primeira cópia. Para baixar antes: `docker pull docker.io/rclone/rclone:1.76.0`.

## No dia da troca

Como o usuário `mexerica`, com o código novo em `~/mexerica-power`:

1. Faça um backup agora e anote o nome dele e o sha256 que o aviso de sucesso recebeu:

   ```sh
   systemctl --user start mexerica-backup.service
   ```

2. Marque a troca. Enquanto a marca existir, o backup diário para com erro em vez de arquivar um `.env` que o backend ainda não usa. O `arquivos-r2.sh` pega a mesma trava do backup em todas as etapas: se um backup estiver rodando, ele para com erro sem marcar nem copiar nada; espere o backup terminar e rode de novo.

   ```sh
   ~/mexerica-power/deploy/mexerica/arquivos-r2.sh --comecar
   ```

3. Guarde a configuração de hoje, para a volta:

   ```sh
   cd ~/mexerica-power/deploy/compose
   mkdir -m 700 -p ~/troca-r2
   cp -p .env ~/troca-r2/env.antes
   cp -p docker-compose.override.yml ~/troca-r2/override.antes.yml
   ```

4. Ponha o override novo e o conferidor no lugar (o override monta `../mexerica/conferir-arquivos.sh`, que já está no código):

   ```sh
   cp ~/mexerica-power/deploy/mexerica/docker-compose.override.yml .
   ```

5. Acrescente ao `.env` o endereço e as chaves do R2 e confira. Os comandos pedem os valores e gravam direto no `.env`; a chave secreta não aparece na tela. A conferência roda o mesmo `guarda-arquivos` que vai barrar o backend: sem mensagem, está certo; com `ERRO`, corrija as linhas `ARQUIVOS_S3_` do `.env` e rode de novo a conferência.

   ```sh
   read -rp 'Endereco da API S3 do R2: ' endereco
   read -rp 'Access Key ID: ' chave_id
   read -rsp 'Secret Access Key: ' chave_secreta; echo
   printf 'ARQUIVOS_S3_ENDPOINT=%s\nARQUIVOS_S3_CHAVE_ID=%s\nARQUIVOS_S3_CHAVE_SECRETA=%s\n' "$endereco" "$chave_id" "$chave_secreta" >> .env
   unset endereco chave_id chave_secreta
   docker compose run --rm --no-deps guarda-arquivos
   ```

6. Pare o backend, para nenhum arquivo chegar durante a cópia:

   ```sh
   docker compose stop backend
   ```

   Parar o backend não cancela os endereços assinados que ele já entregou ao Desktop: eles valem 15 minutos, e um envio feito com eles chega ao RustFS depois da cópia. Por isso a cópia só roda 16 minutos depois de o backend parar. Antes disso o script recusa e diz a hora certa. Se o contêiner do backend não existir mais (removido com `docker compose down` ou `rm`), o script não tem como provar quando o último backend parou e recusa a cópia. Mantenha o backend parado e a marca da troca no lugar. A recuperação exige recriar e parar o backend com a configuração da **origem** e com o acesso dos clientes bloqueado, para não atender tráfego nem gravar no destino antes da cópia. Não suba com a configuração do destino. Na ida, depois de parar o backend com a configuração da origem, reaplique a receita do destino (passos 4 e 5) **sem subir o backend**. Só retome a cópia depois de confirmar a parada e esperar os 16 minutos. Se não puder isolar o backend, não prossiga.

7. Copie os arquivos do RustFS para o R2 e, só se a cópia terminar conferida, suba:

   ```sh
   ~/mexerica-power/deploy/mexerica/arquivos-r2.sh && docker compose up -d --wait --wait-timeout 600
   ```

   O script copia os dois buckets e depois confere, arquivo por arquivo, que tudo o que está no RustFS está igual no R2. Termina com `copia conferida`. Ele não apaga nada em nenhum dos lados e não troca objeto que já exista no destino com outro conteúdo:

   - **Código 8, colisão**: o script lista os objetos que já existem no R2 com conteúdo diferente e para sem copiar nada desse bucket. Confira cada um. Só se a versão do RustFS for a certa, rode de novo com `--substituir-colisoes`: ele mostra a lista outra vez e só troca depois de você digitar `SUBSTITUIR`.
   - **Código 7**: a cópia ou a conferência falhou. Rode de novo: o que já está igual não é copiado outra vez.

   Com erro, o `&&` não sobe o backend.

8. Confira e tire a marca da troca:

   ```sh
   docker compose exec -T backend printenv NUPHOS_FILE_TRANSFER_S3_ENDPOINT ATLAS_SKILLS_S3_ENDPOINT JOURNAL_S3_ENDPOINT
   curl -s http://127.0.0.1:3000/health/ready      # {"status":"ok"}
   ~/mexerica-power/deploy/mexerica/arquivos-r2.sh --concluir
   ```

   As duas primeiras linhas mostram o endereço do R2; a terceira continua `http://rustfs:9000`. O `--concluir` confere que o backend que está rodando usa o endereço, os buckets e as chaves do `.env` e só então tira a marca. Ele segue a última cópia conferida, que anota na marca o endereço e o bucket de cada armazenamento: depois da ida, só conclui com os dois armazenamentos no endereço e nos buckets para onde a cópia foi. Se o `.env` mudou de endereço ou de bucket depois da cópia, ele recusa e a marca continua. A marca suspende o backup, mas não bloqueia o tráfego. Bloqueie o acesso dos clientes, mantenha o backend parado e verifique se houve gravações no destino divergente. Se houve, ou se não der para provar que não houve, preserve os dois lados e reconcilie os objetos antes de religar. Só então volte a configuração ao destino da cópia ou faça uma nova cópia conferida. O backup também faz essa conferência a cada execução, com a cópia do `.env` que vai no pacote, e para se ela não for o que o backend usa ou se não houver backend (salvo `backup.sh --offline`).

9. No Desktop, envie um arquivo numa conversa e baixe de novo. No painel do R2, o bucket de transferências declarado no `.env` mostra o objeto novo em `transfers/`; depois que o computador do bot confirma a entrega, o objeto some.

10. Rode o backup de novo e confira no registro a linha dos arquivos de fora:

    ```sh
    systemctl --user start mexerica-backup.service
    journalctl --user -u mexerica-backup -n 30 --no-pager | grep 'arquivos fora da pilha'
    ```

Os arquivos antigos continuam no RustFS, sem uso. Eles servem para a volta. Não apague nada do RustFS por enquanto.

## Volta

Para voltar a guardar tudo no RustFS:

```sh
cd ~/mexerica-power/deploy/compose
~/mexerica-power/deploy/mexerica/arquivos-r2.sh --comecar
docker compose stop backend
```

Espere 16 minutos pelos endereços assinados, como na ida (o script recusa antes e diz a hora). Se faltar o contêiner, a mesma regra de recuperação vale, mas aqui a **origem** é o R2. Depois, só com a cópia conferida, tire as linhas do R2 do `.env` e suba:

```sh
~/mexerica-power/deploy/mexerica/arquivos-r2.sh --volta &&
  sed -i '/^ARQUIVOS_S3_/d' .env &&
  docker compose up -d --wait --wait-timeout 600 &&
  ~/mexerica-power/deploy/mexerica/arquivos-r2.sh --concluir
docker compose exec -T backend printenv NUPHOS_FILE_TRANSFER_S3_ENDPOINT   # http://rustfs:9000
```

O `--volta` copia o que está no R2, inclusive o que chegou depois da troca, para o RustFS e confere a cópia. Colisões são tratadas como na ida (código 8, `--substituir-colisoes`): os objetos antigos que ficaram no RustFS e mudaram no R2 depois da troca aparecem na lista. O `.env` tem que estar ainda com as linhas do R2 quando ele roda: é delas que o script tira o endereço e as chaves. Depois da volta, o `--concluir` só tira a marca com os dois armazenamentos de novo em `http://rustfs:9000`, nos buckets para onde a volta copiou, na receita e no backend. O script para logo no começo se o shell exportar alguma variável `ARQUIVOS_S3_`, que o Compose usaria no lugar do `.env`. Os buckets do R2 ficam como estão; apague depois, quando tiver certeza.

## Backup e restauração

Com os arquivos no R2, o [backup](backup/README.md) baixa os buckets do R2 e os põe dentro do mesmo arquivo cifrado, na pasta `arquivos-fora/`, ao lado do banco, do volume do RustFS e da configuração. O manifesto do backup ganha a linha `arquivos_fora:` com os buckets que vieram de fora. Com `ARQUIVOS_S3_ENDPOINT` vazio, nada muda: a pasta não existe e a linha fica vazia.

A escolha foi essa, e não uma cópia de bucket para bucket dentro da Cloudflare, por três motivos:

- **Um backup só**: banco e arquivos do mesmo dia estão no mesmo arquivo, com a mesma cifragem, a mesma retenção e o mesmo bloqueio do bucket de backup. A restauração devolve os dois juntos.
- **Independe do R2**: o backup protege contra perder a conta, apagar um bucket por engano ou uma chave vazada que apague arquivos. Uma cópia dentro da mesma conta não protege contra isso.
- **Custo baixo**: as transferências valem por 24 horas e a regra de ciclo de vida apaga os arquivos depois de 2 dias, então o R2 guarda pouco. O backup cresce só com o que estiver lá no momento.

Na restauração, o passo 2, antes de tocar no mongo e no RustFS, confere que a chave grava nos dois buckets do R2, envia os arquivos do backup sem trocar nem apagar o que já está lá e confere a cópia arquivo por arquivo. Um objeto que já exista no R2 com outro conteúdo para a restauração ali, com os volumes intactos. Os buckets precisam existir antes, com os mesmos nomes que a receita declara agora (um backup antigo guardou os nomes da época; a restauração usa os nomes do backup para baixar e os da receita atual para gravar — confira os dois lados antes), e as chaves do `.env` do backup precisam valer. Se as chaves mudaram depois do backup, troque as linhas `ARQUIVOS_S3_` do `.env` da pilha e rode a restauração de novo com `--chaves-arquivos-da-pilha`: ela usa essas linhas no lugar das do backup, em todas as conferências e no `.env` que grava, então uma nova tentativa não volta às chaves antigas. A restauração confere o que o compose de fato entrega ao backend, não o texto do `.env`: com alguma das três vazia (também entre aspas vazias, ou com uma linha vazia mais abaixo) ou com um endereço fora da lista de origens aprovadas, ela para antes do `APAGAR`. Fora do `--ensaio`, os arquivos que o backup trouxe de fora só voltam para fora: se a receita final os mandaria para o RustFS da pilha, ou mandaria para fora o que o backup guardava na pilha, ela também para antes do `APAGAR`. Um arquivo que já está no R2 e é igual ao do backup não é enviado de novo; arquivos que chegaram ao R2 depois do backup ficam lá, sem uso.

## O que não foi provado

O ensaio foi feito numa máquina com Docker, com um segundo RustFS fazendo o papel do R2 (com TLS próprio). Ficaram sem prova o R2 de verdade (chaves, endereço assinado e região `us-east-1` no R2), o Podman sem root e a máquina real do servidor.
