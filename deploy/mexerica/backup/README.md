# Backup e restauração do servidor

Backup diário, cifrado, do servidor montado com a receita de [`deploy/compose`](../../compose/README.md) e os ajustes de [`deploy/mexerica`](../README.md), e a restauração dele numa máquina limpa.

| Arquivo                            | Para que serve                                                 |
| ---------------------------------- | -------------------------------------------------------------- |
| `backup.sh`                        | Faz o backup, cifra, envia ao bucket e apaga os antigos        |
| `restaurar.sh`                     | Baixa, decifra, confere e grava banco, arquivos e configuração |
| `lib.sh`                           | Funções usadas pelos dois scripts                              |
| `backup.conf.exemplo`              | Modelo da configuração, sem nenhum valor real                  |
| `testes/arquivos-dos-bots.test.sh` | Ensaio de ponta a ponta (bots e Cofre) numa pilha descartável  |
| `systemd/mexerica-backup.service`  | Serviço do usuário que roda o `backup.sh`                      |
| `systemd/mexerica-backup.timer`    | Agenda o serviço todo dia (03:30 no exemplo)                   |

## O que o backup guarda

Cada execução gera um único arquivo `backup-AAAAMMDDTHHMMSSZ.tar.age` (data e hora em UTC) com:

- **Banco**: cópia do MongoDB feita com `mongodump` de dentro do contêiner. Como o banco roda em conjunto de réplicas, a cópia leva o oplog e fica consistente num único instante, sem parar o servidor. Vai junto a contagem de documentos de cada coleção, usada na conferência da restauração.
- **Arquivos**: todo o volume do RustFS (os buckets de arquivos do produto), com a soma de verificação (sha256) de cada arquivo. O RustFS fica pausado durante a cópia, de alguns segundos a poucos minutos, para a cópia não pegar um arquivo pela metade.
- **Arquivos dos bots**: quando o backend tem a pasta `MEXERICA_BOT_STORAGE_DIR` num volume (o `bot-storage` do override), todo esse volume, com a soma de cada arquivo, na pasta `arquivos-bots/`. O backend continua no ar durante a cópia: ele grava cada arquivo num `.<nome>.partial` e só depois o renomeia, então a cópia deixa os `.partial` (envios ainda no meio) de fora e a soma é tirada da própria cópia. Se o volume tiver link ou arquivo especial, que a restauração recusaria, o backup para no mesmo dia (código 4) sem enviar nada. O manifesto marca `arquivos_bots: sim`. Um backup de antes disso restaura normalmente e deixa o volume dos bots como está, com um `AVISO`.
- **Arquivos dos Documentos do Cofre**: quando o backend tem a pasta `MEXERICA_VAULT_FILES_DIR` num volume (o `vault-files` do override), todo esse volume, com a soma de cada arquivo, na pasta `arquivos-cofre/`. É copiado como o dos bots: sem pausar o backend, sem os `.partial`, e com a mesma recusa de link ou arquivo especial. Os arquivos já chegam cifrados do aparelho de cada pessoa, e o backup os cifra de novo junto com o resto. A restauração devolve cada arquivo com o dono e a permissão que tinha (o usuário do backend), a pasta de cima inclusive. O manifesto marca `arquivos_cofre: sim`. Um backup de antes disso restaura normalmente e deixa o volume do Cofre como está, com um `AVISO`.
- **Arquivos fora da pilha**: quando os arquivos de transferência e as skills estão no Cloudflare R2 ([arquivos-r2.md](../arquivos-r2.md)), uma cópia de cada um desses buckets, na pasta `arquivos-fora/`. O manifesto lista esses buckets na linha `arquivos_fora:`; sem R2, ela fica vazia.
- **Configuração**: o `.env` da pilha (com os segredos gerados pelo `init-env.sh`), o `docker-compose.override.yml` e a pasta do túnel (`config.yml` e a credencial). Sem eles não dá para remontar o servidor do zero.

O arquivo é cifrado na própria máquina, antes de sair dela, com a **chave pública** do [age](https://age-encryption.org). Só quem tem a **chave privada** consegue abrir. A chave privada nunca fica no servidor: quem invadir o servidor ou o bucket não lê o backup.

Não entram no backup: o volume do contêiner `runtime` (ele gera uma senha nova ao subir) e as imagens dos contêineres (vêm de novo do registro ou do código).

### Tamanho dos arquivos do Cofre no backup

Os arquivos do Cofre são cifrados, então o gzip não os diminui: cada backup carrega o volume inteiro, do tamanho que ele tem. O servidor limita cada pessoa a 200 arquivos e 500 MiB, e cada arquivo a 10 MiB. Para ter uma ideia, 50 pessoas com 10 documentos de 1 MiB somam uns 500 MiB por backup, e com `MANTER=14` uns 7 GiB guardados no bucket de backup. O pacote inteiro (banco, arquivos, bots e Cofre) vai numa única chamada, que aceita até 5 GiB: acima disso o backup falha com mensagem clara (código 6), sem enviar nada, e passa a precisar de envio em partes (veja [Escolhas e limites](#escolhas-e-limites)). Confira o tamanho real no registro de cada backup (`journalctl --user -u mexerica-backup`), que mostra o tamanho de cada parte.

## Antes de instalar: o que criar

Faça isto uma vez, no seu computador, não no servidor.

1. **Bucket de destino**, S3 compatível, só para backup e separado do bucket de arquivos do produto. No Cloudflare R2: painel da Cloudflare, R2, _Create bucket_. Anote o nome e o endereço da API S3 da conta (`https://<ID_DA_CONTA>.r2.cloudflarestorage.com`).
2. **Chave de acesso limitada a esse bucket**. No R2: R2, _Manage API tokens_, _Create API token_, permissão _Object Read & Write_ e, em _Specify bucket_, só o bucket de backup. Anote o _Access Key ID_ e o _Secret Access Key_; o segredo aparece uma vez só.
3. **Bloqueio do bucket** (obrigatório na prática; veja [Quem pode apagar ou trocar um backup](#quem-pode-apagar-ou-trocar-um-backup)). No R2: abra o bucket, _Settings_, cartão _Bucket lock rules_, _Add rule_. Use o mesmo prefixo de `DESTINO_PREFIXO` (por exemplo `servidor/`) e um prazo de **30 dias**. Pela linha de comando, com o [Wrangler](https://developers.cloudflare.com/workers/wrangler/) logado na sua conta: `npx wrangler r2 bucket lock add <BUCKET>` (as opções aparecem com `--help`) e `npx wrangler r2 bucket lock list <BUCKET>` para conferir.
4. **Par de chaves de cifragem**. Instale o age (`sudo apt-get install age` no Ubuntu, `brew install age` no macOS) e rode:

   ```sh
   age-keygen -o chave-privada-backup.txt
   ```

   Ele mostra a chave pública (começa com `age1`). Guarde o arquivo `chave-privada-backup.txt` inteiro no seu gerenciador de senhas e numa segunda cópia fora do computador (por exemplo, um pendrive guardado). **Sem a chave privada nenhum backup pode ser restaurado.** Depois apague o arquivo do computador. Para ter duas pessoas capazes de restaurar, cada uma gera o seu par e as duas chaves públicas entram na configuração.

5. **Aviso de falha** (obrigatório). Crie uma verificação num serviço de "dead man's switch", como o [healthchecks.io](https://healthchecks.io), com período de 1 dia e tolerância de algumas horas. Ele avisa por e-mail quando o backup falha **e também quando o sucesso não chega**, o que cobre a máquina desligada ou o agendamento parado, coisa que um aviso só de falha não pega. O aviso de sucesso leva o nome e o sha256 do backup. **A restauração exige esse sha256** (veja [Em quem a restauração confia](#em-quem-a-restauração-confia)), e o serviço de aviso é o lugar fora do servidor onde ele fica guardado. Sem esse aviso, um backup parado pode passar semanas sem ninguém notar e uma restauração fica sem conferência; não pule este passo. Os dois endereços precisam começar com `https://`, porque carregam a credencial do serviço: com `http://` o backup recusa ao ler a configuração (código 2), sem enviar nada.

   O endereço de aviso costuma levar uma credencial do serviço. O script o entrega ao `curl` pela entrada padrão, não pela linha de comando, e não o grava no registro: ele não aparece na lista de processos nem no `journalctl`. Mesmo assim, ele fica no `backup.conf` (permissão 600); trate-o como senha.

## Instalar no servidor

Como o usuário que roda a pilha, com o código já em `~/mexerica-power` (passo 3 do [guia do servidor](../README.md)):

```sh
sudo apt-get install -y age jq         # como administrador, uma vez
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

## Testar e confirmar a chave

Rode um backup agora e acompanhe o registro:

```sh
systemctl --user start mexerica-backup.service
journalctl --user -u mexerica-backup -n 30 --no-pager
~/mexerica-power/deploy/mexerica/backup/restaurar.sh --listar
```

Na primeira vez o backup é enviado, mas termina com o **código 9**: a chave pública ainda não foi confirmada e, por isso, nada antigo é apagado. É de propósito. Uma chave pública errada (de um par cuja chave privada se perdeu, ou copiada pela metade) gera backups que ninguém abre; se a retenção continuasse, ela apagaria aos poucos os backups bons. O script guarda a identificação da chave pública (16 caracteres, mostrada na linha `cifrado: ...`) e só volta a apagar depois que você prova que a chave funciona:

1. Para **cada** chave pública em `CHAVE_PUBLICA`, faça um ensaio de restauração desse backup numa máquina de teste, com a chave privada correspondente, como em [Ensaio de restauração](#ensaio-de-restauração). Basta uma chave abrir o backup para o ensaio passar, então ensaie todas.
2. Deram certo? No servidor, rode:

   ```sh
   ~/mexerica-power/deploy/mexerica/backup/backup.sh --confirmar-chave
   ```

A partir do próximo backup, o registro termina com `fim: ... mantidos os 14 mais novos`.

**Toda troca de `CHAVE_PUBLICA`** (chave nova, uma segunda pessoa, chave removida) volta ao código 9 até um novo ensaio e um novo `--confirmar-chave`. Fora isso, **ensaie a restauração de tempos em tempos** (por exemplo, a cada três meses), mesmo sem troca de chave. Backup que nunca foi restaurado não é backup.

**A configuração que vai no pacote é a que o backend usa.** No começo, o `backup.sh` copia o `.env`, o override e o túnel para o pacote e monta a receita a partir dessa cópia, sem as variáveis exportadas no shell, como a restauração fará. Antes de baixar qualquer arquivo e de novo antes de cifrar, ele confere que o contêiner do backend foi criado com os mesmos endereços, buckets e chaves de arquivos. Se não for, para com o código 5. Uma edição do `.env` durante o backup não entra no pacote.

Sem contêiner do backend não há como fazer essa prova, e o backup para com o código 5. Com a pilha parada de propósito (por exemplo, numa manutenção com `docker compose down`), rode à mão `backup.sh --offline`: ele faz o backup mesmo assim, depois de conferir a origem dos arquivos contra a lista de origens aprovadas, e diz no registro que rodou sem a prova.

Quando algo falha, o registro diz em qual etapa, e o `backup.sh` termina com um código próprio:

| Código | Etapa                                                                                                                                |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| 2      | Configuração (arquivo, programa, chave), outra execução ou troca de armazenamento em andamento ([arquivos-r2.md](../arquivos-r2.md)) |
| 3      | Banco                                                                                                                                |
| 4      | Arquivos                                                                                                                             |
| 5      | Configuração da pilha (`.env` ou túnel), configuração diferente da que o backend usa, ou backend ausente sem `--offline`             |
| 6      | Cifragem                                                                                                                             |
| 7      | Envio ao bucket                                                                                                                      |
| 8      | Retenção (apagar os antigos)                                                                                                         |
| 9      | Chave pública sem confirmação: backup enviado, nada apagado                                                                          |
| 10     | RustFS pausado sem prova de que foi o backup (veja Limpeza)                                                                          |

## Restaurar do zero

**Restaure numa máquina limpa sempre que puder.** Por cima de um servidor existente, a restauração **apaga os volumes atuais do banco e do RustFS** e troca a configuração (veja [Restaurar por cima de um servidor](#restaurar-por-cima-de-um-servidor)).

Numa máquina nova:

1. Faça os passos 1 e 2 do [guia do servidor](../README.md) (pacotes, usuário, Podman).
2. Faça o passo 3 **sem** rodar o `./init-env.sh` e sem copiar o override: o `.env` e o override vêm do backup. Se os arquivos estavam no R2, crie também a lista de origens aprovadas na pasta da pilha ([arquivos-r2.md](../arquivos-r2.md#antes-do-dia)): ela não vem no backup, e sem ela a restauração para antes do `APAGAR`.
3. Instale o age e crie o `~/.config/mexerica-backup/backup.conf` como na seção Instalar (com o mesmo bucket e uma chave de acesso válida).
4. Copie a chave privada para a máquina só durante a restauração, num arquivo só seu:

   ```sh
   (umask 077; cat > ~/chave-privada-backup.txt)   # cole a chave e aperte Ctrl+D
   ```

5. Pegue no serviço de aviso o sha256 do backup que vai restaurar (a mensagem `backup ok: <NOME> sha256 <SOMA>`). Restaure o backup mais novo (ou um específico com `--remoto NOME`, ou um arquivo já baixado com `--arquivo CAMINHO`) passando esse valor em `--sha256`. **A conferência é obrigatória**: sem `--sha256` o script para antes de mexer em qualquer coisa (código 2), e com um sha256 diferente do arquivo ele recusa (código 4).

   ```sh
   ~/mexerica-power/deploy/mexerica/backup/restaurar.sh --ultimo --chave ~/chave-privada-backup.txt --sha256 <SOMA>
   ```

   O script mostra a origem do backup (bucket e objeto, ou arquivo local), o sha256, a data em que foi feito e a lista do que vai mudar nesta máquina: quais volumes serão apagados (com o caminho real de cada um no disco) ou criados, se o `.env`, o override e a pasta do túnel serão criados ou trocados. Só continua se você digitar `APAGAR`.

   Se o backup tem arquivos fora da pilha, a receita final (o que o compose de fato entrega ao backend, com o `.env` do backup) tem de mandá-los ao mesmo tipo de lugar: os que estavam fora vão para um endereço da lista de origens aprovadas, com as duas chaves preenchidas. Uma linha `ARQUIVOS_S3_` vazia de fato, mesmo entre aspas ou repetida vazia mais abaixo, faz a restauração parar antes do `APAGAR` (código 6). Uma variável `ARQUIVOS_S3_` exportada no shell também (código 2): o compose a usaria no lugar do `.env`.

   Antes disso, ele recusa (código 6, nada alterado) quando a pilha, com a configuração do backup, montaria no mongo ou no RustFS volumes diferentes dos que ela monta hoje, ou quando a imagem do RustFS ou do Mongo difere da registrada no backup (no Mongo, vale também a imagem da receita de hoje, que grava o banco). A mensagem mostra as duas listas ou as imagens; ajuste o `.env`, o override ou a imagem e rode de novo.

   No passo 7, ele sobe o mongo e o RustFS com os mesmos arquivos que conferiu (`-f docker-compose.yml`, mais `-f docker-compose.override.yml` se existir) e com o `.env` que gravou (`--env-file .env`), e confere de novo os volumes montados (`/data` do RustFS, `/data/db` e `/data/configdb` do mongo). Um `COMPOSE_FILE` no `.env` não muda o que sobe. Se a restauração falhar daqui em diante, ela para a pilha com esses mesmos `-f` e `--env-file`.

6. Apague a chave privada da máquina:

   ```sh
   shred -u ~/chave-privada-backup.txt
   ```

7. Se a restauração foi sobre um servidor que já rodava com Redis, apague primeiro o volume do Redis com o bloco da [troca para produção](../producao.md#o-que-muda), para a fila de depois do backup não rodar contra o banco restaurado. O bloco só segue no mesmo motor Docker e com o mesmo mongo que a restauração registrou ao terminar, e com o backend ainda parado; mostra o volume e só apaga depois que você digita o nome dele. Se algo não bater, ele para sem apagar. Depois suba o resto da pilha (passo 5 do guia do servidor) com o comando que a restauração mostra no fim, que traz os mesmos `-f` e `--env-file` da conferência. Com override, ele fica assim:

   ```sh
   cd ~/mexerica-power/deploy/compose
   docker compose --env-file .env -f docker-compose.yml -f docker-compose.override.yml up -d --build --wait --wait-timeout 600
   ```

8. Só nesta máquina, que passa a ser o servidor: ligue o backup diário de novo, como na seção Instalar, e confirme a chave (`backup.sh --confirmar-chave`), já que a restauração acabou de provar que ela funciona.

O túnel volta com a mesma credencial, então o endereço público passa a apontar para a máquina nova assim que o `cloudflared` sobe. Desligue a máquina antiga antes, para as duas não atenderem ao mesmo tempo.

### Ensaio de restauração

Para ensaiar (troca de chave ou de tempos em tempos) sem mexer na produção, use uma máquina de teste e pare antes de subir a pilha inteira:

1. Faça os passos 1 a 6 de [Restaurar do zero](#restaurar-do-zero), com `--ensaio` no comando do `restaurar.sh`. Com `--ensaio`, a pilha de teste fica isolada da produção: o `.env` que ela grava não tem o endereço nem as chaves do R2 (`ARQUIVOS_S3_ENDPOINT`, `ARQUIVOS_S3_CHAVE_ID` e `ARQUIVOS_S3_CHAVE_SECRETA`), e a credencial do túnel do backup fica de fora. Os arquivos de fora que o backup traz vão para o RustFS da própria pilha de teste, com os mesmos nomes de bucket (`ARQUIVOS_S3_BALDE_*` fica, porque o banco guarda o bucket de cada anexo), e nada é enviado ao R2. Se o shell exportar alguma variável `ARQUIVOS_S3_`, que o `docker compose` usaria no lugar do `.env`, a restauração para com erro antes de mexer em qualquer coisa, com ou sem `--ensaio`. Ela também para se o override da pilha ainda mandar os arquivos para fora do RustFS da pilha. A restauração sobe só o mongo e o RustFS, confere a contagem e termina sem mostrar comando para subir o resto. Sem `--ensaio`, ela enviaria a versão do backup aos buckets da produção e poderia trocar uma skill editada depois do backup pela versão antiga.
2. **Não** faça o passo 7: o `cloudflared` entraria no túnel de produção e passaria a receber parte do tráfego.
3. **Não** faça o passo 8: não ligue o temporizador nem rode `--confirmar-chave` na máquina de teste. Um backup dela iria para o mesmo prefixo e entraria na retenção da produção. A confirmação é feita no servidor.
4. Ao terminar, apague tudo da máquina de teste: `cd ~/mexerica-power/deploy/compose && docker compose down -v`, depois `shred -u .env` e apague a pasta do túnel e o `~/.config/mexerica-backup`.

### Em quem a restauração confia

A cifragem do age garante que só quem tem a chave privada **lê** o backup. Ela **não** garante quem o fez: a chave pública fica no servidor e na configuração, então **quem consegue gravar no bucket consegue montar um backup falso** que decifra com a sua chave privada. E o backup traz o `.env`, o override do compose e o túnel, que a pilha usa ao subir. As somas sha256 que vão dentro do backup só detectam estrago, não falsificação.

O que reduz esse risco:

- **O sha256 é obrigatório.** O `restaurar.sh` só segue com `--sha256 <SOMA>` e só se o arquivo tiver exatamente essa soma. Tire o valor do aviso de sucesso: ele sai do servidor no momento do backup, não do bucket, e fica guardado no serviço de aviso, fora do servidor. O registro do servidor (`journalctl --user -u mexerica-backup`) também mostra a soma, mas só sirva-se dele se o servidor for confiável.
- **Depois de uma invasão**, não use `--ultimo`: o invasor pode ter gravado backups e avisos novos. Escolha com `--remoto` um backup de antes da invasão e passe o sha256 que o serviço de aviso recebeu naquela data.
- **Bloqueio do bucket** (passo 3 de "Antes de instalar"): um backup já gravado não pode ser trocado por outro com o mesmo nome enquanto durar o prazo.
- **Desconfie** de backup com data estranha (o script avisa se a data estiver no futuro) ou que você não esperava ver na lista.
- A chave de acesso fica só no servidor e na máquina de restauração. Trate-a como senha.

**Sem registro do sha256** (o serviço de aviso perdeu o histórico, por exemplo), existe a opção `--sem-sha256-por-minha-conta`, no lugar de `--sha256`. Ela imprime o risco e pede uma confirmação própria (digitar `SEM SHA256`) antes do `APAGAR`. Use só se não houver outro jeito e se você confiar em quem pode gravar no bucket: nada prova que o arquivo foi feito pelo servidor.

Antes do `APAGAR`, o script não para a pilha nem altera seus volumes. Ele decifra o backup em `~/.cache/mexerica-backup`, confere as somas externas e lê o manifesto. O pacote e as cópias dos três volumes não podem conter links, arquivos especiais, caminhos absolutos ou `..`.

Cada cópia de volume é conferida separadamente em um contêiner descartável, sem rede, com sistema de arquivos somente leitura e sem montar o volume de destino. Em uma máquina limpa, obtenha antes a imagem do Mongo indicada na receita; a prévia não baixa imagens. A conferência lê o conteúdo dos arquivos em fluxo; só as listas de somas usam o espaço temporário em memória, limitado a 32 MiB. Se as listas não couberem, a restauração recusa o backup antes de parar a pilha. A lista `arquivos.sha256` precisa existir e corresponder exatamente aos arquivos e às suas somas. Uma lista vazia só vale se a cópia não tiver nenhum arquivo; ela ainda pode conter diretórios vazios.

### O que acontece depois do APAGAR

Primeiro vêm todas as conferências. Depois do `APAGAR`, os passos seguem esta ordem, e cada um aparece no registro como `passo N/8`:

1. Para a pilha inteira.
2. Se o backup tem arquivos fora da pilha, prepara os buckets de fora **antes de tocar no mongo e no RustFS**. Primeiro grava e apaga um objeto de teste em cada bucket, para provar que a chave escreve nos dois. Depois envia cada pasta ao seu bucket sem trocar nem apagar nada que já esteja lá e confere a cópia arquivo por arquivo, baixando o conteúdo. Um objeto que já exista com conteúdo diferente do backup para a restauração aqui, com a lista dos objetos, e os volumes ficam intactos: confira cada um antes de decidir. Um arquivo que já está lá e é igual ao do backup não é enviado de novo. Com `--ensaio`, ou sem arquivos fora, o passo não envia nada.
3. Cria os contêineres do mongo e do RustFS, sem subir.
4. Confere de novo as somas dos pacotes de volume antes de limpar qualquer volume. Limpa o volume do RustFS, grava os arquivos e confere de novo o inventário e as somas. Faz o mesmo nos volumes dos bots e dos Documentos do Cofre presentes no backup (numa máquina limpa, cria cada volume com o rótulo do projeto do compose).
5. Apaga os volumes do banco e grava o banco com um mongo **provisório e sem rede**. Confere a contagem de documentos e para o provisório.
6. Grava a configuração: `.env`, override (só se não existir) e túnel. Os que existiam ficam ao lado com o sufixo `.antes-da-restauracao-<data>`.
7. Sobe o mongo e o RustFS da pilha e confere a contagem de novo.
8. Só com `--ensaio`: grava os arquivos de fora do backup no RustFS da pilha de teste e confere a cópia.

**Se falhar no meio** (erro, Ctrl+C, máquina desligada), o script para, tenta parar a pilha e mostra:

- em que passo parou;
- se os volumes antigos já foram apagados e se a configuração já foi trocada;
- o comando exato para retomar, com o mesmo backup e o `--sha256` dele.

**A pilha não fica necessariamente parada.** O script tenta pará-la, mas a máquina pode ter desligado antes, e a marca de restauração incompleta só impede o `backup.sh`: ela não impede o Podman, o `podman-restart` depois de um boot (política `always`) ou alguém de subir os serviços com dados pela metade. Antes de retomar, rode `docker compose ps` na pasta da pilha e pare o que estiver de pé.

Retomar refaz todos os passos do começo. Enquanto isso, a máquina fica marcada em `~/.local/state/mexerica-backup/restauracao-incompleta`, e o `backup.sh` se recusa a rodar (código 2), para não mandar ao bucket um servidor pela metade. A marca some quando uma restauração termina bem.

Para **voltar ao estado de antes** em vez de retomar, restaure do mesmo jeito o backup feito antes desta restauração. Os arquivos `.antes-da-restauracao-<data>` guardam só a configuração antiga, não os volumes.

### Restaurar por cima de um servidor

Funciona, mas **apaga os volumes atuais do banco e do RustFS**. Antes, faça um backup do estado atual (`systemctl --user start mexerica-backup.service`) e anote o nome dele: é o caminho de volta. Se puder, prefira uma máquina limpa e troque o endereço do túnel depois de conferir.

Códigos de saída do `restaurar.sh`:

| Código | O que houve                                                 |
| ------ | ----------------------------------------------------------- |
| 2      | Configuração, uso, falta do `--sha256` ou outra execução    |
| 3      | Download ou listagem do bucket                              |
| 4      | Decifragem, soma, sha256 diferente ou conteúdo recusado     |
| 5      | Cancelado (resposta diferente da pedida)                    |
| 6      | Pilha ou configuração da pilha                              |
| 7      | Arquivos do RustFS ou dos buckets fora da pilha             |
| 8      | Banco                                                       |
| 10     | RustFS pausado sem prova de que foi o backup (veja Limpeza) |

Os códigos 2 a 5 acontecem antes do `APAGAR` (ou na recusa dele) e não mudam nada. O código 6 também pode vir antes do `APAGAR`, quando a receita da pilha não confere com a do backup, e aí diz que nada foi alterado. Os códigos 6 a 8 depois do `APAGAR` vêm com a mensagem de passo descrita acima.

## Conferir que a restauração deu certo

O próprio `restaurar.sh` já confere e para com erro se algo não bate:

- as somas de verificação de cada parte do backup, logo depois de decifrar;
- a soma de verificação de cada arquivo do RustFS e dos arquivos dos bots, depois de gravar;
- a contagem de documentos de cada coleção, comparada com a tirada na hora do backup (a linha `banco gravado: a contagem ... confere`). Se o backup não levou o oplog, qualquer diferença para com erro (código 8). Com oplog, a contagem é tirada antes da cópia e documentos gravados durante ela podem mudar o número; aí a diferença vira só um `AVISO` no log, para você conferir;
- a mesma contagem depois de subir o mongo da pilha.

Depois de subir a pilha, confira também por fora:

```sh
docker compose ps                                  # todos "healthy"
curl -s http://127.0.0.1:3000/health/ready         # {"status":"ok"}
```

E entre no Desktop com uma conta conhecida: conversas, times e arquivos anexados devem estar lá.

### Teste automático

`env -i PATH="$PATH" HOME="$HOME" bash deploy/mexerica/backup/testes/arquivos-dos-bots.test.sh`, na raiz do repositório e em um Docker isolado, monta uma pilha falsa (mongo de verdade, RustFS local no papel do bucket de destino). O ambiente limpo não herda configurações de armazenamento. O teste verifica os três volumes com e sem arquivos, a recusa de listas inválidas e de espaço temporário insuficiente antes de parar a pilha, a recusa de alterações no pacote antes de limpar volumes e a volta pelo backup anterior. Confere banco, conteúdo, dono e permissões. Não toca na pilha real e apaga tudo no fim. Precisa de docker, age, jq e curl; sem eles, é pulado.

## Trava, limpeza e pasta de trabalho

- **Uma execução por vez.** O backup e a restauração usam a mesma trava (`~/.local/state/mexerica-backup/trava`). Não rodam dois backups juntos, nem backup e restauração, nem duas restaurações. Quem chega depois sai com código 2.
- **Limpeza.** Se uma execução morrer no meio (kill, tempo esgotado, máquina reiniciada), a próxima começa desfazendo o que sobrou, **só quando há prova de que foi o próprio script**. Sem prova, ela não mexe e escreve um `AVISO` no registro. O serviço do systemd também roda `backup.sh --limpar` ao fim de toda execução (`ExecStopPost`), mesmo quando o backup morreu.
  - **RustFS pausado**: só despausa se a pasta de estado tiver o registro `pausado`. O backup grava no registro a intenção antes de pausar e a confirmação só depois que o `docker pause` dele deu certo (cada gravação troca o arquivo inteiro de uma vez). Ao sair, ele só despausa a pausa que ele mesmo fez. Se o RustFS já estava pausado, ou se o `docker pause` falhar, o backup falha (código 4) sem despausar nada. Na execução seguinte, registro confirmado com o RustFS pausado é desfeito sozinho. Registro só com a intenção e o RustFS pausado **não** é desfeito: a pausa pode ser de outra pessoa ou processo, então o script para com o código 10 e uma mensagem que diz como conferir (`docker inspect`) e despausar à mão (`docker unpause`, depois apagar o registro). Enquanto isso não for resolvido, nenhum backup roda, e você fica sabendo porque o aviso de sucesso deixa de chegar e o serviço de aviso de falha dispara.
  - **Mongo provisório**: o nome leva um identificador sorteado a cada restauração, que também vai num rótulo do contêiner e no registro `mongo-provisorio`. Só é removido o contêiner cujo rótulo bate com o registro.
  - **Pasta de trabalho**: só é limpa se tiver o arquivo de marca `.pasta-de-trabalho-do-mexerica-backup`, que o script cria numa pasta vazia, e só nos nomes que ele mesmo cria. Uma pasta com outro conteúdo e sem a marca é recusada (código 2).
- **Pasta de trabalho.** `~/.cache/mexerica-backup` guarda cópias **em claro** do banco, dos arquivos e da configuração durante a execução. Ela e a pasta de estado são criadas com permissão 700 (só o usuário), não podem ser link simbólico e são esvaziadas ao fim de cada execução. Use uma pasta só para isso.

## Quem pode apagar ou trocar um backup

A chave de acesso do servidor lê, grava **e apaga** objetos no bucket de backup, porque a retenção apaga os antigos. Quem roubar essa chave (por exemplo, invadindo o servidor) poderia apagar todos os backups ou trocá-los, sem precisar da chave privada.

A proteção fica **no bucket**, configurada por você, fora do alcance do servidor. É o **bloqueio do bucket** (_bucket lock_) do R2, passo 3 de "Antes de instalar":

- Durante o prazo da regra, o R2 recusa apagar ou sobrescrever o objeto, venha o pedido de quem vier, e o ciclo de vida do bucket também não apaga. O R2 responde `409` com o código `ObjectLockedByBucketPolicy`.
- A chave _Object Read & Write_ do servidor não muda as regras do bucket. Só você, logado no painel ou no Wrangler, muda.
- A retenção do script respeita o bloqueio. Um backup antigo ainda protegido aparece no registro como `retencao: ... esta protegido pelo bloqueio do bucket e fica ate o fim do prazo`, e o backup segue normal. Na prática o bucket guarda o maior entre `MANTER` backups e os dos últimos 30 dias.
- Escolha um prazo maior do que o tempo que você levaria para perceber uma invasão. 30 dias é um bom começo. O custo é guardar cerca de 30 backups em vez de 14.
- Para tirar o bloqueio (por exemplo, ao encerrar o servidor): painel, _Settings_, _Bucket lock rules_, `...`, _Delete_, ou `npx wrangler r2 bucket lock remove <BUCKET> --id <ID_DA_REGRA>`.

**O script não confere se o bloqueio está ligado.** A chave do servidor não lê as regras do bucket, e uma resposta vinda do servidor valeria tão pouco quanto o próprio servidor invadido. Confira por fora, no seu computador: no painel (_Settings_, _Bucket lock rules_) ou com `npx wrangler r2 bucket lock list <BUCKET>`, ao instalar e a cada ensaio de restauração.

Sem bloqueio, o risco continua: quem tem a chave de acesso apaga tudo. Num provedor S3 sem esse recurso, use o _Object Lock_ do S3 (pede versionamento ligado no bucket) ou uma segunda cópia puxada por outra máquina, com uma chave que o servidor não tem.

## Escolhas e limites

- **Cifragem com age**: ferramenta pequena, auditada e empacotada no Ubuntu, feita para cifrar com chave pública. O arquivo cifrado também detecta qualquer alteração, mas não prova quem o fez (veja [Em quem a restauração confia](#em-quem-a-restauração-confia)).
- **Envio com curl**: o curl do sistema assina as chamadas S3 (`--aws-sigv4`), sem instalar cliente de nuvem. A chave secreta vai ao curl pela entrada padrão e não aparece na lista de processos.
- **Formato**: um `tar` com o `mongodump --archive --gzip`, um `tar.gz` do volume do RustFS, um do volume dos arquivos dos bots, a cópia dos buckets fora da pilha (se houver), a configuração, um manifesto e as somas sha256, tudo cifrado num arquivo só. Restaurar exige só age, tar, gzip, jq e o contêiner do Mongo, mais a imagem do rclone quando há arquivos fora da pilha.
- **Retenção**: guarda os `MANTER` backups mais novos (14 no exemplo) e apaga os outros só depois de conferir que o novo chegou ao bucket e que a chave pública está confirmada. A conta é por quantidade, então dias sem backup não apagam os bons. Se o bucket tiver `MANTER` backups com data posterior à do novo (relógio atrasado), nada é apagado (código 8). Com `MANTER=0`, o script não apaga nada e deixa a limpeza para o ciclo de vida do bucket.
- **Banco e arquivos em momentos diferentes** (limite conhecido): o banco é copiado primeiro, consistente no instante em que o `mongodump` termina, e os arquivos logo depois, com o RustFS pausado. Os dois não saem do mesmo instante. Um arquivo enviado nesse intervalo fica no backup sem registro no banco, o que não atrapalha. Um arquivo apagado nesse intervalo fica citado no banco e ausente nos arquivos. O intervalo dura segundos, de madrugada. Fechar essa janela exigiria parar o servidor durante todo o backup.
- **Volume do RustFS copiado inteiro**: a restauração precisa da mesma versão do RustFS (o manifesto registra a imagem). Ao trocar de versão, faça um backup novo logo depois de atualizar.
- **Tamanho**: o envio é feito numa única chamada, que aceita até 5 GiB no S3 e no R2. Acima disso o backup falha com mensagem clara (código 6) e precisa de envio em partes.
- **Espaço**: a pasta de trabalho precisa de cerca de duas vezes o tamanho do banco mais os arquivos.
- **Exemplos, não regras**: o horário do temporizador (03:30), a topologia (um servidor, um bucket S3 compatível separado, o túnel da Cloudflare), o `MANTER=14` e o prazo de 30 dias do bloqueio são exemplos. Ajuste ao seu caso no `backup.conf`, no `.timer` e na regra do bucket.
- **A chave de acesso também apaga** (limite conhecido): a retenção precisa apagar, então a chave do servidor apaga. A proteção contra quem roubá-la é o bloqueio do bucket (veja [Quem pode apagar ou trocar um backup](#quem-pode-apagar-ou-trocar-um-backup)).
- **Retomar refaz do zero** (limite conhecido): uma restauração interrompida não continua de onde parou; todos os passos são refeitos, com o mesmo backup.
- **O temporizador sozinho não avisa** (limite conhecido): se a máquina ficar desligada ou o temporizador parar, ninguém roda o script para avisar. Quem percebe é o serviço de aviso, quando o sucesso diário não chega. Por isso o passo 5 de "Antes de instalar" é obrigatório.
