# Arquivos no Cloudflare R2

Como tirar os arquivos do produto do RustFS da máquina e guardá-los no Cloudflare R2, como copiar os arquivos que já existem e como voltar atrás. Vale para um servidor montado com o [guia desta pasta](README.md).

| O quê                                                        | Hoje                    | Depois da troca                           |
| ------------------------------------------------------------ | ----------------------- | ----------------------------------------- |
| Arquivos de transferência (enviados e baixados pelo Desktop) | RustFS da máquina       | R2, bucket `nuphos-file-transfers`        |
| Skills editáveis                                             | RustFS da máquina       | R2, bucket `nuphos-skills`                |
| Diário de auditoria                                          | RustFS da máquina       | RustFS da máquina (não muda)              |
| Backup                                                       | Banco, RustFS e config. | O mesmo, mais uma cópia dos buckets do R2 |

Nada muda no código. O [override](docker-compose.override.yml) lê do `.env` três variáveis, `ARQUIVOS_S3_ENDPOINT`, `ARQUIVOS_S3_CHAVE_ID` e `ARQUIVOS_S3_CHAVE_SECRETA`. Com `ARQUIVOS_S3_ENDPOINT` vazio, tudo fica no RustFS, como hoje. Preenchido, o backend passa a guardar transferências e skills no endereço indicado.

## Por que o diário de auditoria fica no RustFS

O diário grava cada lote com bloqueio de objeto (_Object Lock_), para que nem o próprio servidor consiga apagá-lo ou trocá-lo durante o prazo. A API S3 do R2 não implementa _Object Lock_ (`PutObjectLockConfiguration`, `GetObjectLockConfiguration` e a retenção por objeto aparecem como não implementadas na [página de compatibilidade](https://developers.cloudflare.com/r2/api/s3/api/)). No R2, o fechamento do diário falharia. Por isso ele continua no volume do RustFS, que já entra no backup.

## Por que os buckets mantêm os nomes de hoje

Cada transferência guarda no banco o nome do bucket e a região do arquivo. Um arquivo enviado antes da troca só baixa depois dela se o bucket do R2 tiver o mesmo nome. Por isso os buckets no R2 se chamam `nuphos-file-transfers` e `nuphos-skills`, e a receita não tem variável para trocar o nome. A região fica `us-east-1`, que o R2 aceita como apelido da região `auto`.

## O que criar na Cloudflare antes

No painel da Cloudflare, em R2:

1. Crie os buckets `nuphos-file-transfers` e `nuphos-skills`, com localização automática. Não ligue acesso público nem domínio próprio: o Desktop envia e baixa por endereço assinado, válido por 15 minutos, direto na API S3. Não precisa de regra de CORS: o envio sai do processo do Desktop, não de uma página web.
2. Crie um token de API do R2 com permissão _Object Read & Write_, restrito a esses dois buckets. Anote a _Access Key ID_ e a _Secret Access Key_ no cofre de senhas. Não use o token do bucket de backup: são chaves separadas.
3. Anote o endereço da API S3 da conta, `https://<ID_DA_CONTA>.r2.cloudflarestorage.com`.
4. No `nuphos-file-transfers`, crie uma regra de ciclo de vida que apaga os objetos com mais de 2 dias. O backend apaga do banco o registro de cada transferência depois de 24 horas, mas não apaga o arquivo no bucket: quem apaga é essa regra. Sem ela, os arquivos se acumulam no R2 e em cada backup.

## Antes do dia

- O backup do servidor está ligado, com aviso testado e uma restauração ensaiada ([backup/README.md](backup/README.md)).
- A versão nova do backup precisa do `jq`. Como administrador, uma vez: `sudo apt-get install -y jq`.
- A janela está combinada com quem usa o servidor. O backend fica parado durante a cópia, de alguns segundos a poucos minutos.
- A máquina baixa a imagem `docker.io/rclone/rclone:1.76.0` na primeira cópia. Para baixar antes: `docker pull docker.io/rclone/rclone:1.76.0`.

## No dia da troca

Como o usuário `mexerica`, com o código novo em `~/mexerica-power`:

1. Faça um backup agora e anote o nome dele e o sha256 que o aviso de sucesso recebeu:

   ```sh
   systemctl --user start mexerica-backup.service
   ```

2. Guarde a configuração de hoje, para a volta:

   ```sh
   cd ~/mexerica-power/deploy/compose
   mkdir -m 700 -p ~/troca-r2
   cp -p .env ~/troca-r2/env.antes
   cp -p docker-compose.override.yml ~/troca-r2/override.antes.yml
   ```

3. Ponha o override novo no lugar:

   ```sh
   cp ~/mexerica-power/deploy/mexerica/docker-compose.override.yml .
   ```

4. Acrescente ao `.env` o endereço e as chaves do R2. Os comandos pedem os valores e gravam direto no `.env`; a chave secreta não aparece na tela:

   ```sh
   read -rp 'Endereco da API S3 do R2: ' endereco
   read -rp 'Access Key ID: ' chave_id
   read -rsp 'Secret Access Key: ' chave_secreta; echo
   printf 'ARQUIVOS_S3_ENDPOINT=%s\nARQUIVOS_S3_CHAVE_ID=%s\nARQUIVOS_S3_CHAVE_SECRETA=%s\n' "$endereco" "$chave_id" "$chave_secreta" >> .env
   unset endereco chave_id chave_secreta
   grep -c '^ARQUIVOS_S3_ENDPOINT=https://\|^ARQUIVOS_S3_CHAVE_ID=.\|^ARQUIVOS_S3_CHAVE_SECRETA=.' .env   # espera 3
   ```

5. Pare o backend, para nenhum arquivo chegar durante a cópia, e copie os arquivos do RustFS para o R2:

   ```sh
   docker compose stop backend
   ~/mexerica-power/deploy/mexerica/arquivos-r2.sh
   ```

   O script copia os dois buckets e depois confere, arquivo por arquivo, que tudo o que está no RustFS está igual no R2. Termina com `copia conferida`. Ele não apaga nada em nenhum dos lados. Se parar com erro (código 7), rode de novo: a cópia continua de onde parou.

6. Suba e confira:

   ```sh
   docker compose up -d --wait --wait-timeout 600
   docker compose exec -T backend printenv NUPHOS_FILE_TRANSFER_S3_ENDPOINT ATLAS_SKILLS_S3_ENDPOINT JOURNAL_S3_ENDPOINT
   curl -s http://127.0.0.1:3000/health/ready      # {"status":"ok"}
   ```

   As duas primeiras linhas mostram o endereço do R2; a terceira continua `http://rustfs:9000`.

7. No Desktop, envie um arquivo numa conversa e baixe de novo. No painel do R2, o bucket `nuphos-file-transfers` mostra o objeto novo em `transfers/`.

8. Rode o backup de novo e confira no registro a linha dos arquivos de fora:

   ```sh
   systemctl --user start mexerica-backup.service
   journalctl --user -u mexerica-backup -n 30 --no-pager | grep 'arquivos fora da pilha'
   ```

Os arquivos antigos continuam no RustFS, sem uso. Eles servem para a volta. Não apague nada do RustFS por enquanto.

## Volta

Para voltar a guardar tudo no RustFS:

```sh
cd ~/mexerica-power/deploy/compose
docker compose stop backend
~/mexerica-power/deploy/mexerica/arquivos-r2.sh --volta
sed -i '/^ARQUIVOS_S3_/d' .env
docker compose up -d --wait --wait-timeout 600
docker compose exec -T backend printenv NUPHOS_FILE_TRANSFER_S3_ENDPOINT   # http://rustfs:9000
```

O `--volta` copia o que está no R2, inclusive o que chegou depois da troca, para o RustFS e confere a cópia. O `.env` tem que estar ainda com as linhas do R2 quando ele roda: é delas que o script tira o endereço e as chaves. Os buckets do R2 ficam como estão; apague depois, quando tiver certeza.

## Backup e restauração

Com os arquivos no R2, o [backup](backup/README.md) baixa os buckets do R2 e os põe dentro do mesmo arquivo cifrado, na pasta `arquivos-fora/`, ao lado do banco, do volume do RustFS e da configuração. O manifesto do backup ganha a linha `arquivos_fora:` com os buckets que vieram de fora. Com `ARQUIVOS_S3_ENDPOINT` vazio, nada muda: a pasta não existe e a linha fica vazia.

A escolha foi essa, e não uma cópia de bucket para bucket dentro da Cloudflare, por três motivos:

- **Um backup só**: banco e arquivos do mesmo dia estão no mesmo arquivo, com a mesma cifragem, a mesma retenção e o mesmo bloqueio do bucket de backup. A restauração devolve os dois juntos.
- **Independe do R2**: o backup protege contra perder a conta, apagar um bucket por engano ou uma chave vazada que apague arquivos. Uma cópia dentro da mesma conta não protege contra isso.
- **Custo baixo**: as transferências valem por 24 horas e a regra de ciclo de vida apaga os arquivos depois de 2 dias, então o R2 guarda pouco. O backup cresce só com o que estiver lá no momento.

Na restauração, o passo 7 envia os arquivos do backup de volta aos buckets do R2 e confere a cópia arquivo por arquivo. Os buckets precisam existir antes, com os mesmos nomes, e as chaves do `.env` do backup precisam valer. Se as chaves mudaram depois do backup, troque as linhas `ARQUIVOS_S3_` do `.env` da pilha e rode a restauração de novo com `--chaves-arquivos-da-pilha`: ela usa essas linhas no lugar das do backup, em todas as conferências e no `.env` que grava, então uma nova tentativa não volta às chaves antigas. Um arquivo que já está no R2 e é igual ao do backup não é enviado de novo; arquivos que chegaram ao R2 depois do backup ficam lá, sem uso.

## O que não foi provado

O ensaio foi feito numa máquina com Docker, com um segundo RustFS fazendo o papel do R2. Ficaram sem prova o R2 de verdade (chaves, endereço assinado e região `us-east-1` no R2), o Podman sem root e a máquina real do servidor.
