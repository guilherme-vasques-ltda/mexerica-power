# Drive, Documentos e Wiki (MEP-412)

O Drive reúne arquivos e documentos. Em **Documentos**, o editor trabalha com Markdown e mantém versões. A **Wiki** mostra à equipe uma versão escolhida por uma pessoa. Os três acessos usam o armazenamento configurado no Power. Encerrar ou remover a conversa que originou um texto não apaga a cópia salva no Drive pessoal.

## Disponibilidade

O servidor precisa de MongoDB com transações, armazenamento gravável e das opções existentes `MEXERICA_BOT_STORAGE=true` e `MEXERICA_BOT_STORAGE_SHARED=true`. O Desktop só oferece as entradas quando a resposta de `GET /agent/mexerica-storage/capabilities` inclui `botStorageDocuments: true`. Desligar o compartilhamento oculta o recurso e interrompe o acesso às rotas do Drive. Isso preserva os arquivos já gravados.

## Do chat à publicação

1. Em um resultado Markdown concluído no chat, escolha **Salvar no Drive**. A cópia é pessoal. Também é possível criar um documento, importar um arquivo de texto em UTF-8 ou começar com um modelo.
2. Escolha um espaço e uma pasta. Uma pasta como `Projetos/Lançamento` organiza o conteúdo e mantém as permissões do espaço.
3. Edite o Markdown e confira a prévia. Documentos pessoais têm salvamento automático. Para os outros espaços, use **Salvar**. Se alguém salvar uma nova versão enquanto você edita, compare as versões antes de decidir o que manter. Restaurar uma versão cria uma nova revisão.
4. Selecione um trecho para comentá-lo ou fazer uma pergunta a um bot seu. A pergunta abre a conversa com o trecho preenchido. Confira o destinatário e o conteúdo antes de enviar.
5. Confira o texto inteiro e confirme **Publicar na Wiki**. A equipe poderá ler aquela versão mesmo sem acesso ao documento. Uma edição posterior fica fora da Wiki até a próxima publicação. A busca considera as palavras do título e do conteúdo publicados, sem diferenciar caixa e acentos.
6. Retirar a publicação ou arquivar o documento remove a página da Wiki. Restaurar o documento não publica novamente. A retirada não apaga cópias que leitores já tenham feito.

## Quem pode acessar

- **Pessoal.** O dono pode compartilhar com membros da equipe e com seus próprios bots, como leitores ou editores. O compartilhamento com uma pessoa permite ver o histórico e os comentários. Apenas editores humanos podem comentar. O dono pode publicar se tiver permissão de escrita na equipe.
- **Equipe.** Membros leem. Editores e administradores podem editar, gerenciar e publicar.
- **Grupo.** Leitura e escrita acompanham as permissões do canal. O criador do documento e o dono do canal podem gerenciá-lo enquanto puderem escrever. Conversas individuais com bots ficam fora da lista de grupos.
- **Bot.** O proprietário acessa os documentos do próprio bot. Em um turno privado autorizado, o bot pode consultar a Wiki publicada, criar documentos em seu espaço, ler os próprios e os compartilhados com ele e alterar um trecho único sob versão esperada. Não recebe o histórico, comentários ou lista de permissões. As ferramentas não concedem publicação ou compartilhamento.
- Para publicar algo que nasceu em um grupo ou bot, prepare uma cópia pessoal, revise o público e confirme a publicação. O original permanece no espaço de origem.

## Armazenamento e limites

Cada revisão guarda o Markdown como um objeto separado, validado por tamanho e SHA-256. A cota é do dono do espaço. As versões anteriores continuam consumindo cota depois de arquivar. O editor aceita até 250.000 caracteres, título de 160 caracteres e até 500 comentários por documento. A importação aceita `.md` e `.txt`. O envio de arquivos pelo Desktop aceita até 100 MiB, sujeito também ao limite do servidor e à cota livre.

O banco mantém metadados, comentários, referências às revisões e termos derivados da publicação. O histórico é acessado pela API de documentos. As rotas comuns de arquivos não oferecem esses objetos. A transação vincula a revisão pronta à versão esperada. Uma gravação concorrente que perder a disputa libera a reserva, com recuperação de objetos abandonados pela rotina de limpeza.

## Verificação

Em `apps/backend`, execute `bun test src/mexerica/drive/tools.test.ts`. Para `bun test src/mexerica/drive/drive.mongo.test.ts`, use uma réplica descartável com `MONGODB_DB=nuphos_test` e `TEST_MONGODB_URI` e `MONGODB_URI` apontando para a mesma réplica de teste.

Em `apps/desktop`, execute os testes de interface em processos separados, pois cada um simula módulos diferentes.

```sh
bun test src/mexerica/drive/Editor.test.tsx
bun test src/mexerica/drive/Library.test.tsx
node --experimental-strip-types --experimental-test-module-mocks --test electron/mexerica/drive.test.ts src/mexerica/drive/library.test.ts
```
