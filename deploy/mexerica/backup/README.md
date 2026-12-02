# Backup e restauração do servidor

Backup diário, cifrado, do servidor montado com a receita de [`deploy/compose`](../../compose/README.md) e os ajustes de [`deploy/mexerica`](../README.md), e a restauração dele numa máquina limpa.

| Arquivo                           | Para que serve                                                 |
| --------------------------------- | -------------------------------------------------------------- |
| `backup.sh`                       | Faz o backup, cifra, envia ao bucket e apaga os antigos        |
| `restaurar.sh`                    | Baixa, decifra, confere e grava banco, arquivos e configuração |
| `lib.sh`                          | Funções usadas pelos dois scripts                              |
| `backup.conf.exemplo`             | Modelo da configuração, sem nenhum valor real                  |
| `systemd/mexerica-backup.service` | Serviço do usuário que roda o `backup.sh`                      |
| `systemd/mexerica-backup.timer`   | Agenda o serviço todo dia às 03:30                             |

## O que o backup guarda

Cada execução gera um único arquivo `backup-AAAAMMDDTHHMMSSZ.tar.age` (data e hora em UTC) com:

- **Banco**: cópia do MongoDB feita com `mongodump` de dentro do contêiner. Como o banco roda em conjunto de réplicas, a cópia leva o oplog e fica consistente num único instante, sem parar o servidor. Vai junto a contagem de documentos de cada coleção, usada na conferência da restauração.
- **Arquivos**: todo o volume do RustFS (os buckets de arquivos do produto), com a soma de verificação (sha256) de cada arquivo. O RustFS fica pausado durante a cópia, de alguns segundos a poucos minutos, para a cópia não pegar um arquivo pela metade.
- **Configuração**: o `.env` da pilha (com os segredos gerados pelo `init-env.sh`), o `docker-compose.override.yml` e a pasta do túnel (`config.yml` e a credencial). Sem eles não dá para remontar o servidor do zero.

O arquivo é cifrado na própria máquina, antes de sair dela, com a **chave pública** do [age](https://age-encryption.org). Só quem tem a **chave privada** consegue abrir. A chave privada nunca fica no servidor: quem invadir o servidor ou o bucket não lê o backup.

Não entram no backup: o volume do contêiner `runtime` (ele gera uma senha nova ao subir) e as imagens dos contêineres (vêm de novo do registro ou do código).

## Antes de instalar: o que criar

Faça isto uma vez, no seu computador, não no servidor.

1. **Bucket de destino**, S3 compatível, só para backup e separado do bucket de arquivos do produto. No Cloudflare R2: painel da Cloudflare, R2, _Create bucket_. Anote o nome e o endereço da API S3 da conta (`https://<ID_DA_CONTA>.r2.cloudflarestorage.com`).
2. **Chave de acesso limitada a esse bucket**. No R2: R2, _Manage API tokens_, _Create API token_, permissão _Object Read & Write_ e, em _Specify bucket_, só o bucket de backup. Anote o _Access Key ID_ e o _Secret Access Key_; o segredo aparece uma vez só.
3. **Par de chaves de cifragem**. Instale o age (`sudo apt-get install age` no Ubuntu, `brew install age` no macOS) e rode:

   ```sh
   age-keygen -o chave-privada-backup.txt
   ```

   Ele mostra a chave pública (começa com `age1`). Guarde o arquivo `chave-privada-backup.txt` inteiro no seu gerenciador de senhas e numa segunda cópia fora do computador (por exemplo, um pendrive guardado). **Sem a chave privada nenhum backup pode ser restaurado.** Depois apague o arquivo do computador. Para ter duas pessoas capazes de restaurar, cada uma gera o seu par e as duas chaves públicas entram na configuração.

4. **Aviso de falha** (opcional, recomendado). Crie uma verificação num serviço de "dead man's switch", como o [healthchecks.io](https://healthchecks.io), com período de 1 dia e tolerância de algumas horas. Ele avisa por e-mail quando o backup falha **e também quando o sucesso não chega**, o que cobre a máquina desligada ou o agendamento parado, coisa que um aviso só de falha não pega.

## Instalar no servidor

Como o usuário que roda a pilha, com o código já em `~/mexerica-power` (passo 3 do [guia do servidor](../README.md)):

```sh
sudo apt-get install -y age            # como administrador, uma vez
mkdir -p ~/.config/mexerica-backup
cp ~/mexerica-power/deploy/mexerica/backup/backup.conf.exemplo ~/.config/mexerica-backup/backup.conf
chmod 600 ~/.config/mexerica-backup/backup.conf
nano ~/.config/mexerica-backup/backup.conf   # preencha bucket, chave de acesso, chave pública e avisos
```

Ligue o agendamento diário:

```sh
mkdir -p ~/.config/systemd/user
cp ~/mexerica-power/deploy/mexerica/backup/systemd/mexerica-backup.* ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now mexerica-backup.timer
systemctl --user list-timers mexerica-backup.timer   # mostra a próxima execução
```

O serviço precisa do `loginctl enable-linger` do guia do servidor para rodar sem ninguém logado. Ele também depende do socket do Podman do usuário (`podman.socket`) e o liga sozinho antes de cada execução.

## Testar

Rode um backup agora e acompanhe o registro:

```sh
systemctl --user start mexerica-backup.service
journalctl --user -u mexerica-backup -n 30 --no-pager
~/mexerica-power/deploy/mexerica/backup/restaurar.sh --listar
```

O registro termina com `fim: ... mantidos os 14 mais novos` e a lista mostra o backup novo. O endereço de aviso de sucesso, se configurado, recebe a chamada.

Quando algo falha, o registro diz em qual etapa, e o script termina com um código próprio:

| Código | Etapa                                     |
| ------ | ----------------------------------------- |
| 2      | Configuração (arquivo, programa ou chave) |
| 3      | Banco                                     |
| 4      | Arquivos                                  |
| 5      | Configuração da pilha (`.env` ou túnel)   |
| 6      | Cifragem                                  |
| 7      | Envio ao bucket                           |
| 8      | Retenção (apagar os antigos)              |

Teste a restauração de verdade de tempos em tempos, numa máquina de teste, seguindo a próxima seção. Backup que nunca foi restaurado não é backup.

## Restaurar do zero

Numa máquina nova:

1. Faça os passos 1 e 2 do [guia do servidor](../README.md) (pacotes, usuário, Podman).
2. Faça o passo 3 **sem** rodar o `./init-env.sh` e sem copiar o override: o `.env` e o override vêm do backup.
3. Instale o age e crie o `~/.config/mexerica-backup/backup.conf` como na seção Instalar (com o mesmo bucket e uma chave de acesso válida).
4. Copie a chave privada para a máquina só durante a restauração, num arquivo só seu:

   ```sh
   (umask 077; cat > ~/chave-privada-backup.txt)   # cole a chave e aperte Ctrl+D
   ```

5. Restaure o backup mais novo (ou um específico com `--remoto NOME`, ou um arquivo já baixado com `--arquivo CAMINHO`):

   ```sh
   ~/mexerica-power/deploy/mexerica/backup/restaurar.sh --ultimo --chave ~/chave-privada-backup.txt
   ```

   O script baixa, decifra e confere as somas de verificação. Depois mostra a data do backup e o que vai ser trocado, e só continua se você digitar `APAGAR`. Ele grava o `.env` e a pasta do túnel (os que existirem ficam guardados ao lado com o sufixo `.antes-da-restauracao-<data>`), apaga e regrava os volumes do banco e do RustFS e deixa os dois rodando.

   Se o script falhar depois do `APAGAR` (códigos 7 ou 8), os dados antigos já foram apagados e a pilha fica restaurada só em parte. Não suba o resto da pilha: corrija a causa mostrada no erro e rode a restauração de novo com o mesmo backup, que recomeça do zero.

6. Apague a chave privada da máquina:

   ```sh
   shred -u ~/chave-privada-backup.txt
   ```

7. Suba o resto da pilha (passo 5 do guia do servidor):

   ```sh
   cd ~/mexerica-power/deploy/compose
   docker compose up -d --build --wait --wait-timeout 600
   ```

8. Ligue o backup diário de novo, como na seção Instalar.

O túnel volta com a mesma credencial, então o endereço público passa a apontar para a máquina nova assim que o `cloudflared` sobe. Desligue a máquina antiga antes, para as duas não atenderem ao mesmo tempo.

## Conferir que a restauração deu certo

O próprio `restaurar.sh` já confere e para com erro se algo não bate:

- as somas de verificação de cada parte do backup, logo depois de decifrar;
- a soma de verificação de cada arquivo do RustFS, depois de gravar;
- a contagem de documentos de cada coleção, comparada com a tirada na hora do backup (a linha `banco restaurado: a contagem ... confere`). Se o backup não levou o oplog, qualquer diferença para com erro (código 8). Com oplog, a contagem é tirada antes da cópia e documentos gravados durante ela podem mudar o número; aí a diferença vira só um `AVISO` no log, para você conferir.

Depois de subir a pilha, confira também por fora:

```sh
docker compose ps                                  # todos "healthy"
curl -s http://127.0.0.1:3000/health/ready         # {"status":"ok"}
```

E entre no Desktop com uma conta conhecida: conversas, times e arquivos anexados devem estar lá.

## Escolhas e limites

- **Cifragem com age**: ferramenta pequena, auditada e empacotada no Ubuntu, feita para cifrar com chave pública. O arquivo cifrado também detecta qualquer alteração.
- **Envio com curl**: o curl do sistema assina as chamadas S3 (`--aws-sigv4`), sem instalar cliente de nuvem. A chave secreta vai ao curl pela entrada padrão e não aparece na lista de processos.
- **Formato**: um `tar` com o `mongodump --archive --gzip`, um `tar.gz` do volume do RustFS, a configuração, um manifesto e as somas sha256, tudo cifrado num arquivo só. Restaurar exige só age, tar, gzip e o contêiner do Mongo.
- **Retenção**: guarda os `MANTER` backups mais novos (14 por padrão) e apaga os outros só depois de conferir que o novo chegou ao bucket. A conta é por quantidade, então dias sem backup não apagam os bons.
- **Volume do RustFS copiado inteiro**: a restauração precisa da mesma versão do RustFS (o manifesto registra a imagem). Ao trocar de versão, faça um backup novo logo depois de atualizar.
- **Tamanho**: o envio é feito numa única chamada, que aceita até 5 GiB no S3 e no R2. Acima disso o backup falha com mensagem clara (código 6) e precisa de envio em partes.
- **Espaço**: a pasta de trabalho (`~/.cache/mexerica-backup`) precisa de cerca de duas vezes o tamanho do banco mais os arquivos, e é apagada ao fim de cada execução.
