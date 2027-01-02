# Pacotes completos de Bot

Bots que chegam prontos: instruções, primeira mensagem, skills, comandos, notas iniciais e rotinas desligadas. Aparecem em **Novo Bot → Começar com um modelo**, em "Bots completos". Vão embutidos no app: nada é baixado da internet.

## Regras

- **Só entra aqui o que funciona inteiro hoje.** Pacote que depende de função que ainda não existe não entra em `catalog.ts`.
- **As conexões são da pessoa.** O pacote só lista do que precisa e por quê. Não leva conexão, chave, conta nem autorização. O formato recusa esses campos.
- `requirements`: `required: true` quando o trabalho principal não existe sem a conexão; `false` quando ela só melhora. `provider` é o nome do serviço em Mexerica Plugins (`gmail`, `googledrive`).
- `needs`, numa skill ou num comando: a conexão sem a qual só aquele item para. Tem de estar em `requirements`.
- Notas iniciais (`memories`) são orientação e referência para a pessoa, até 30 de 500 caracteres. O Bot não lê: o que ele precisa seguir vai em `instructions` ou numa skill. Nunca dado nem histórico de alguém. A pessoa edita nas configurações do Bot.
- Skills são só texto, com `description` no cabeçalho, até 2 MB no total. Passam pela mesma verificação de qualquer skill.
- Rotinas chegam desligadas, sempre.
- Conteúdo de terceiros leva o crédito e a licença completa num `CREDITS.md` dentro da skill, que segue junto no pacote.

## Estrutura

```
packages/<id>/
  manifest.json      O Bot, no formato de importação, com source.application "mexerica-package"
  card.json          Como a tela mostra: autor, categoria, rosto, resumo, exemplos
  skills/<nome>/     As skills, em SKILL.md e arquivos de texto
  files.json         Gerado das skills por pack.ts; não edite
comum-redes/skills/  Skills que vários pacotes de redes usam, guardadas uma vez
descriptions.json    As descrições das skills, geradas por pack.ts; não edite
catalog.ts           Os pacotes oferecidos, sem os arquivos das skills
bundle.ts            O ZIP do pacote, carregado só ao instalar ou salvar
```

Para usar uma skill comum, liste-a em `skills` no manifesto com `directory` igual a `skills/<nome>` e não crie a pasta no pacote: `pack.ts` a copia de `comum-redes/`. Ao mudar uma skill comum, aumente `source.version` de cada pacote que a usa.

## Criar ou mudar um pacote

1. Edite a pasta e aumente `source.version`.
2. Rode `node electron/mexerica/bot-packages/pack.ts` em `apps/desktop`.
3. Num pacote novo, inclua em `catalog.ts` e em `bundle.ts`.
4. Rode `pnpm test`.

No pacote `mexerica-motion`, os arquivos de `skills/estudio/motor/` têm um sufixo `.txt` para que as ferramentas do Desktop os tratem como texto. O `pack.ts` retira esse sufixo dos arquivos `.mjs`, `.js`, `.py` e `.html` ao montar `files.json`. O Bot os lê pelos nomes originais. A versão 2.0.0 permite preparar e revisar uma ficha por cena na conversa direta do Desktop. A 2.1.0 envia os pedidos à fal.ai pelo servidor, com a chave salva em Configurações e um passe curto (`fal_key_use`), sem pedir `FAL_KEY`. O servidor só envia depois que a pessoa aprova o cartão do lote.

- `/demo ficha` abre a demonstração de quatro segundos descrita em `skills/storyboard/SKILL.md`. Em roteiros gerais, use `cenas[].ficha`. No SAMBA, use `fichas` com o ID de cada plano. A função de câmera é descritiva. Apenas os projetos gerais aceitam a máscara de texto.
- `/volume` orienta o estudo em Blender. O Desktop não executa o arquivo Python. A importação do projeto aceita apenas os tipos de mídia do Estúdio.

- O editor rápido recebe um bloco `mexerica-motion` com seis campos. O exemplo fica em `skills/estudio/SKILL.md`.
- Projetos gerais recebem `mexerica-producao` com até 30 cenas em 9:16. Veja `skills/corte/SKILL.md`. O plano completo do motor é um arquivo separado.
- `/lancamento` abre a proposta de “Seu time cresceu.”, um exemplo encenado do Mexerica. `skills/lancamento/SKILL.md` traz o bloco compacto `mexerica-producao` com `estilo` igual a `lancamento`, formato, evento e textos. O Estúdio prepara a animação de 11 cenas e 24 s em 9:16 ou 16:9. `/editar` e `/montar` preservam esse contrato. Para lançar outro produto, use o roteiro geral e a identidade da marca.
- `/samba` e `/demo samba` usam a seção SAMBA da skill `lancamento`. O bloco `{"estilo":"samba"}` abre a proposta vertical de 30 s. Para editar, envie em `textos` somente as cenas alteradas entre `plano01` e `plano21`. Cada valor aceita até 50 caracteres. Para alterar a entrada das palavras e a transição de saída, use os mapas opcionais `ritmos` e `pontes` por cena. Nos projetos gerais sem estilo, use `ritmo` e `ponte` em cada cena. A comparação usa a mixagem local e antecede a aplicação do roteiro. Os clipes e as três pistas ficam no dispositivo. Quando faltarem, abra `SAMBA-Motion.zip` em **Projeto**.
- `/encaixe` usa o diálogo de Vira Página em 10 s. Para a versão anterior, use `/encaixe 15 s`. O exemplo em `skills/corte/SKILL.md` traz os seis IDs, as imagens opcionais e três pistas. O áudio entra pelo ZIP de projeto ou pela escolha de arquivos locais.

A pessoa confere a proposta, seleciona as alterações e escolhe **Aplicar roteiro**. O áudio selecionado no painel é local. A conversa e os rascunhos `preview-only` não recebem a mídia do painel. As conexões de mídia são opcionais. `/producao` analisa o filme sem iniciar gerações.

Para testar, rode `node --test electron/mexerica/bot-packages/bot-packages.test.ts` em `apps/desktop` após gerar `files.json`. Confira também a leitura dos exemplos no Estúdio.

## Agentes para o dia a dia

O catálogo inclui os doze pacotes de `everyday.ts` quando `EVERYDAY_AGENTS_ENABLED` está ativo. Cada um funciona separadamente. Para experimentar, use um exemplo da ficha no chat privado. A busca também encontra comandos com a barra.

| Agente            | Experimente                                   | Rotinas opcionais                                        |
| ----------------- | --------------------------------------------- | -------------------------------------------------------- |
| Agenda            | `/meu-dia`, `/conflitos`, `/preparar-reuniao` | Prioridades, preparação das reuniões e revisão semanal   |
| Triagem de E-mail | `/triagem`, `/pendencias`, `/limpar-caixa`    | Triagem e resumo semanal de limpeza                      |
| Contas e gastos   | `/gastos`, `/contas`, `/fora-do-normal`       | Verificação diária de vencimentos em três dias e desvios |
| Treino            | `/meu-treino`, `/ajustar-semana`              | Revisão do treino                                        |
| Alimentação       | `/cardapio`, `/lista-do-mercado`              | Planejamento de refeições                                |
| Estudos           | `/plano-de-estudos`, `/me-pergunte`           | Bloco de estudos do dia                                  |
| Escrita e ideias  | `/juntar-notas`, `/escrever`                  | Revisão das notas                                        |
| Compras           | `/minha-lista`, `/conferir-compras`           | Lista antes das compras                                  |
| Casa              | `/casa-hoje`, `/anotar-conserto`              | Tarefas e consertos pendentes                            |
| Viagens           | `/comparar-viagem`, `/roteiro`                | Conferência das cotações fornecidas                      |
| Clientes          | `/cliente`, `/cobranca`                       | Revisão de entregas e saldos                             |
| Recursos Humanos  | `/integracao`, `/regra`, `/conversa`          | Revisão de prazos administrativos                        |

### Agenda e Triagem de E-mail

As cinco rotinas usam o agendador do Power e as habilidades adaptadas do [Spark CLI Skills](https://github.com/readdle/spark-cli-skills/tree/674efbd62158f8544209a00c01a43d7b78cdfb8c/skills). Cada habilidade inclui origem e licença MIT. Para agendar, abra **Automações**, edite a rotina do Agente e indique nas instruções a fonte, conta e calendários ou pastas permitidos. Escolha horário e fuso. Verifique o destino privado, as permissões do Agente e o custo das execuções antes de ligar cada rotina. Preparação é uma consulta no horário escolhido. Não há disparo relativo ao início de cada reunião.

- Para Google Calendar ou Gmail, escolha uma conexão do Mexerica Plugins liberada ao Agente. A conta aberta na área E-mail ou Calendário por si só não habilita o acesso.
- Para Spark, indique expressamente a sessão local, a conta e as pastas ou calendários. Use uma sessão autorizada no macOS ou Windows com o Spark Desktop aberto, a CLI configurada para leitura e um executor local autorizado. Para as listagens, `preparar_leitura_spark` confere o formato da conta, da pasta ou calendário e do período. Devolve os argumentos e a linha correspondente para zsh, bash ou PowerShell. O servidor não roda comandos. As consultas adicionais exigem suporte a argumentos separados. A instalação não inclui o Spark. Um servidor Linux isolado não alcança essa sessão.
- Mantenha a rotina separada do modo de leitura privada de Notas, que não oferece ferramentas. Não troque de fonte ou de conta quando a indicada estiver indisponível. As ações de limpeza ficam para revisão.
- `conferir_agenda` e `conferir_triagem` são cálculos no servidor, só para o respectivo pacote. Não consultam provedores. As habilidades explicam como fazer a conferência se o servidor ainda não tiver essas ferramentas.

### Leitura de Notas

A rotina de Recursos Humanos lê só **Minhas tarefas**. As outras nove usam a leitura privada de Notas, quando o servidor a oferece. Em **Editar automação**, selecione uma categoria restrita, confira o que será enviado à IA e autorize a leitura para aquela rotina. O relatório fica no histórico privado. Esse modo recebe o recorte e o texto da rotina, sem ferramentas, memória ou histórico de conversa. Por isso cada instrução agendada descreve a análise inteira. Sem a função, use os comandos com os dados escolhidos no chat.

## Contabilidade Brasil

Com `CONTABILIDADE_BRASIL_ENABLED`, o catálogo mostra o Conta. A própria busca encontra “fiscal” e “DRE”. O pacote de conteúdo em português do Brasil traz os guias fiscais, os comandos e as quatro rotinas opcionais. O arquivo `skills/normas/virada.md` registra a data de consulta e as fontes da transição. Para revisá-lo, confira a norma e o início dos efeitos, preserve regras históricas, atualize as versões do guia e do pacote e gere `files.json` novamente.

Use `/demo` para conferir os três exemplos de `skills/conferir/demo.md`. O servidor oferece `conferir_conta` apenas ao pacote e aos seus trabalhos. A ferramenta recebe os totais mensais em centavos e devolve os cálculos sem consultar sistemas. Em um servidor sem a ferramenta, o guia explica a conferência manual. A revisão independente usa trabalhos sob demanda quando disponíveis. Rotinas só preparam rascunhos. A gravação de memória exige a participação do dono.

## Gestão Tributária BR

Com `MEXERICA_FISCAL_BR_ENABLED`, procure **Fiscal Brasil** nos Agentes completos. Instale sem conectar contas e teste `/inicio` e `/guia`. O roteiro da primeira conversa e o guia ficam em `skills/empresa-br/`. O guia lista os comandos. Mantenha a lista alinhada com o manifesto ao atualizar o pacote.

As referências têm data de pesquisa. Revise a vigência por competência e marque a data de cada revisão. Os exemplos de cálculo são fictícios. Os scripts são texto para uso opcional em ambiente privado e não rodam na instalação. As seis rotinas chegam desligadas e pedem apenas resumos. A instrução não limita as ferramentas da automação. Use um Agente privado por empresa; não grave fichas nas memórias pessoais ou da equipe.

## Gravatanga

Agente de LinkedIn, sempre no catálogo e sem conexão obrigatória. O Otto é um conector próprio, não um serviço de Mexerica Plugins, por isso não entra em `requirements`. Usa as quatro skills de `comum-redes/` (`marca`, `ideia`, `conferir`, `aprender`). A leitura da ficha da marca pelo `id` precisa de um servidor atualizado. O limite de 3.000 caracteres nas instruções tem data: revise a data junto com o número. O tamanho é contado pela ferramenta `contar_post` do servidor (`bot-packages/contar-post.ts`), que só os pacotes de redes recebem: alguns motores não dão terminal ao Agente. No LinkedIn ela conta unidades UTF-16, porque a ajuda deles não diz como conta. A rotina de sexta chega desligada e só pergunta.

## Xuxu

Agente do X, posts e comentários, sempre no catálogo e sem conexão obrigatória. Usa as quatro skills de `comum-redes/`. Os comentários chegam só por print ou texto colado.

A contagem é a ferramenta `contar_post` do servidor, com a regra de https://docs.x.com/fundamentals/counting-characters lida em 31/12/2026. `contar-post.test.ts`, no backend, tem os tamanhos dados pela biblioteca `twitter-text`. A lista de terminações de site sem `https://` é curta de propósito.

## Atualização

A versão nova troca skills e comandos e atualiza instruções e notas que a pessoa não mudou. O que ela editou ou apagou fica como está. Rotina nova chega desligada; as que já existem não mudam. Nome, rosto, conversas e memória do Bot não são tocados.
