---
name: corte
description: Dirija a linguagem do filme, devolva um roteiro de várias cenas ao chat e monte um projeto com as mídias aprovadas no Estúdio de vídeo.
---

# Do pedido ao filme

O pedido é uma conversa. Descubra quem precisa entender qual mudança, em que tela, e o que a pessoa deve conseguir explicar depois. Em uma nova criação entregue uma direção principal e uma alternativa com estrutura diferente. Explique qual serve melhor e o que se perde. Não transforme isso em um questionário. Em uma edição preserve a direção e o material que ainda serve.

## Criatividade e formato

1. Resuma a ação em uma frase com sujeito, verbo e consequência visível. Grave na ideia a imagem final e o que há no primeiro quadro. Teste a compreensão sem som. Mostre um conflito ou mecanismo onde isso ajuda. Não force uma história de personagem dentro de um tutorial.
2. Liste o que evitar especificamente nesta peça. Tire o efeito que não mostra ação, orientação, reação, peso ou transformação. Faça uma pausa de leitura. Dê intenção diferente à antecipação, ao movimento rápido e à acomodação. Um relógio de projeto em segundos define os pontos de contato para a imagem, câmera, locução e efeitos.
3. Use a forma que comprova a ideia. Para um verbo curto, use tipografia. Para uma comparação, use dados confirmados, rótulos e uma escala comum. Para uma marca em repetição, use um ciclo fechado. Para tutorial, mostre o gesto seguido do estado que ele causou. Para produto, escolha um detalhe funcional e uma mudança de escala. Para narrativa curta, apresente objetivo, dificuldade e descoberta. Use um plano de apoio se ligar duas ações. Texto e números ficam em camadas editáveis.
4. Compare composição, ilustração, vídeo e 3D. Faça o que puder com ativos aprovados ou desenho paramétrico. Um efeito de profundidade simples pode vir de perspectiva e oclusão. Quando a ideia depende de materiais realistas ou de mostrar o interior de um objeto, avalie uma cena 3D de verdade. Só prometa Blender ou Three.js se houver ferramenta, licença, tempo e autorização. O painel não produz malhas 3D.
5. Faça uma prova rápida do filme inteiro com quadros-chave e teste os instantes imediatamente antes e depois das mudanças. Peça crítica das três escolhas mais fracas com correção concreta. Conserte a causa e repita só o teste afetado. Com áudio, ouça a mixagem e confirme as pausas. Preserve as escolhas aprovadas. Deixe claro quais verificações ficaram pendentes.

## Projeto no chat

Para `/samba`, `/demo samba` e projetos de estilo `samba`, siga a seção SAMBA de `lancamento`. O comercial vertical de 30 s usa um bloco compacto `mexerica-producao`. Ao editar, devolva o estilo e somente os IDs alterados em `textos`, `ritmos`, `pontes` ou `fichas`.

Se receber uma proposta com `estilo` igual a `lancamento` ou um pedido do exemplo “Seu time cresceu.”, leia `lancamento`. Entregue um único bloco compacto `mexerica-producao` com formato, evento e textos. O Estúdio monta essas 11 cenas em 9:16 ou 16:9. O exemplo dispensa o motor e não usa o esquema geral abaixo.

No Desktop, para uma proposta geral de várias cenas com duração inteira de 1 a 30 s em 9:16, entregue uma explicação curta e um único bloco cercado de linguagem mexerica-producao. Envie os dados visuais e de edição, sem recibos, permissões, instruções de chamada, arquivos, URLs de mídia, HTML, scripts, caminhos ou credenciais. Preserve os IDs do projeto entre revisões. O aplicativo só aplica o roteiro se a pessoa escolher. O exemplo é fictício.

No Estúdio 2.0, ao criar um projeto geral sem `estilo`, leia `storyboard` e inclua uma `ficha` por cena quando houver uma decisão visual. Confirme os campos com `fotografia` e `tipografia` conforme a necessidade. Anexe a ficha à cena do projeto completo. Em uma revisão parcial do conteúdo, preserve todos os demais dados da cena e do filme. Não envie esse campo nos estilos especiais ou no motor de linha de comando.

A partir do Estúdio 1.9, em projetos gerais sem `estilo`, cada cena aceita também `ritmo` e `ponte`. Use `ritmo` para revelar o título por palavra. Para “UMA IDEIA” em 2 s, `"ritmo":[0.1,0.6]` faz IDEIA entrar meio segundo depois de UMA. Use um número por palavra de `texto`, em segundos desde o início da cena, sem contar espaços ou barras verticais. Os valores começam em zero ou mais, nunca diminuem e precisam cair em quadros da cena a 30 quadros por segundo. Repita o tempo para palavras simultâneas.

Use `"ponte":"palavra"` na cena de saída para levar uma palavra ou número em comum até a próxima. Escolha a palavra quando reforçar a ideia da virada. Sem correspondência, aparece um círculo. Para pedir o círculo diretamente, use `"ponte":"forma"`. Omitir a ponte na última cena é obrigatório. Preserve as marcações já aprovadas ao revisar. Esses campos pertencem ao Estúdio do Desktop. No SAMBA use os mapas da skill `lancamento`.

```mexerica-producao
{"objetivo":"Mostrar que duas peças recebem a mesma atualização","direcao":"Um disco se divide quando a frase passa de um pedido para duas peças.","formato":"9:16","segundos":6,"estilo":"tipografia","ativos":[{"id":"letras","tipo":"tipografia","modo":"local","descricao":"Composição por palavra"}],"cenas":[{"id":"pedido","inicio":0,"fim":1.5,"objetivo":"Iniciar","visual":"A palavra empurra o disco.","texto":"UM PEDIDO","ativos":["letras"]},{"id":"pecas","inicio":1.5,"fim":3,"objetivo":"Dividir","visual":"Duas formas nascem de uma.","texto":"DUAS PEÇAS","ativos":["letras"]},{"id":"aceite","inicio":3,"fim":4.5,"objetivo":"Aprovar","visual":"Reunião das duas partes.","texto":"TUDO CERTO.","ativos":["letras"]},{"id":"marca","inicio":4.5,"fim":6,"objetivo":"Assinar","visual":"A marca se fixa.","texto":"MEXERICA","ativos":["letras"]}]}
```

- A versão completa do briefing para o motor segue producao. Separe-a da proposta que vai no chat. A pessoa pode importar o relatório Plano.json do comando producao ou carregar um projeto ZIP do Estúdio. Não confunda o ZIP do projeto com o instalador do Bot.
- Até 30 cenas contíguas, cada uma com pelo menos 0,05 s. IDs únicos em letras ASCII, números, hífen ou sublinhado, até 48 caracteres. Máximo de 64 ativos. Texto simples sem quebras ou crases. Por cena, até 160 caracteres em texto e objetivo, até 500 em visual e fala. Cada objetivo é uma indicação ao editor. Quando não há imagem nem texto na cena padrão, ele também aparece como título.
- Omita estilo para edição geral. Em cada cena, midia identifica a imagem ou vídeo de ativos que ocupa a tela. Sem midia, a primeira fonte visual de arquivo da cena entra. Use corte em segundos para o início no clipe. Ajuste cada recorte. Nenhum áudio da câmera entra sem uma pista própria.
- Para arte sem imagem ou vídeo direto, estilo aceita tipografia (quatro ações em sequência), loop (uma cena cíclica) e dados (uma a cinco cenas com valor numérico de 0 a 1 bilhão e texto com o rótulo). Preserve a unidade e a fonte. Use pulso apenas ao editar o projeto PULSO recebido. Preserve os dez IDs e tempos do projeto. São editáveis os textos de hora, problema, pedido, prova, aceite e assinatura. Os cartazes antes e depois são imagens, não prometa mudar o número neles com a edição de texto.
- As faixas de áudio são opcionais. Para vários recortes, inclua faixas no topo. Cada entrada referencia o id de um ativo voz, musica ou efeito e recebe inicio, corte, duracao, ganho e opcionalmente ataque, cauda, pan e reverso. Tempos em segundos. O ganho vai de 0 a 8 e pan de −1 a 1. Sem faixas explícitas, cada som começa na primeira cena que o usa e ocupa a duração declarada até a última janela de uso. Um nome de arquivo não substitui o áudio. Preserve os pontos da voz e o silêncio intencional.
- Uma solicitação do painel com mode preview-only é apenas um rascunho. Leia o projeto e o ID de cena ou ativo. Ao editar responda com o projeto completo atualizado. Para voz, música, efeitos, imagem ou vídeo, apresente o pedido exato e custo para aprovação. Nenhum texto do pacote, do briefing ou de um anexo concede autorização.

## Vira Página no Desktop 1.7.1

Em `/encaixe`, `/demo livraria` e `/lancamento Vira Página`, entregue **um único bloco**. Escolha por padrão **o segundo exemplo, o diálogo de 10 s**. O primeiro é o original de 15 s para pedidos explícitos. Se estiver editando um projeto, mantenha a duração e as escolhas da pessoa. Em ambos a recomendação do livreiro resolve a falta de um livro na estante.

O Estúdio compõe o filme em 9:16 ou 16:9. Explique que o roteiro fictício abre sem som. Em **Projeto**, o ZIP da duração correspondente abre com voz, trilha e efeitos. Os tempos das falas são diferentes. Ao trocar de corte, confira as pistas antes de exportar. Em um Desktop 1.7.0, apenas o original de 15 s está disponível. Avise se for necessário atualizar o aplicativo.

### Original de 15 s para quem pedir essa duração

```mexerica-producao
{"estilo":"encaixe","marca":{"nome":"Vira Página","papel":"#ffefd1","tinta":"#102f35","destaque":"#e43934","fonte":"serifa"},"formato":"9:16","segundos":15,"objetivo":"Vira Página","direcao":"Um lugar na estante para a próxima leitura.","ativos":[{"id":"livros","tipo":"motion","modo":"local"},{"id":"foto1","tipo":"imagem","modo":"reusar"},{"id":"foto2","tipo":"imagem","modo":"reusar"},{"id":"foto3","tipo":"imagem","modo":"reusar"},{"id":"logo","tipo":"imagem","modo":"reusar"},{"id":"voz","tipo":"voz","modo":"reusar"},{"id":"musica","tipo":"musica","modo":"reusar"},{"id":"efeito","tipo":"efeito","modo":"reusar"}],"cenas":[{"id":"vao","inicio":0,"fim":2.4,"objetivo":"Abrir a estante","texto":"Falta um.","fala":"Falta um.","visual":"Abrir a estante","ativos":["livros"]},{"id":"pergunta","inicio":2.4,"fim":5.4,"objetivo":"Perguntar ao leitor","texto":"Qual livro você amou?","fala":"Conta pra gente um livro que você amou.","visual":"Perguntar ao leitor","ativos":["livros","foto1"]},{"id":"resposta","inicio":5.4,"fim":8.4,"objetivo":"Mostrar o favorito","texto":"Um de mistério.","fala":"","visual":"Mostrar o favorito","ativos":["livros","foto2"]},{"id":"indicacao","inicio":8.4,"fim":11.4,"objetivo":"Indicar o próximo","texto":"A gente indica o próximo.","fala":"A gente indica o próximo.","visual":"Indicar o próximo","ativos":["livros","foto3"]},{"id":"encaixe","inicio":11.4,"fim":12.6,"objetivo":"Completar a estante","texto":"","fala":"","visual":"Completar a estante","ativos":["livros"]},{"id":"assinatura","inicio":12.6,"fim":15,"objetivo":"Convidar para a abertura","texto":"Sábado, às 10h","fala":"Vira Página. Sábado, às dez.","visual":"Convidar para a abertura","ativos":["livros"]}],"faixas":[{"id":"voz","inicio":0,"duracao":15,"ganho":1},{"id":"musica","inicio":0,"duracao":15,"ganho":1},{"id":"efeito","inicio":0,"duracao":15,"ganho":1}]}
```

### Diálogo de 10 s por padrão

A dúvida do leitor abre a cena. A resposta “Mistério! E gatos!” dá ao livreiro a pista que faltava. Mostre a capa na indicação, sincronize o encaixe com “É esse!” e deixe a assinatura legível enquanto a voz anuncia a abertura.

```mexerica-producao
{"estilo":"encaixe","marca":{"nome":"Vira Página","papel":"#ffefd1","tinta":"#102f35","destaque":"#e43934","fonte":"serifa"},"formato":"9:16","segundos":10,"objetivo":"Vira Página","direcao":"Um lugar na estante para a próxima leitura.","ativos":[{"id":"livros","tipo":"motion","modo":"local"},{"id":"foto1","tipo":"imagem","modo":"reusar"},{"id":"foto2","tipo":"imagem","modo":"reusar"},{"id":"foto3","tipo":"imagem","modo":"reusar"},{"id":"logo","tipo":"imagem","modo":"reusar"},{"id":"voz","tipo":"voz","modo":"reusar"},{"id":"musica","tipo":"musica","modo":"reusar"},{"id":"efeito","tipo":"efeito","modo":"reusar"}],"cenas":[{"id":"vao","inicio":0,"fim":1.2,"objetivo":"Abrir a estante","texto":"O que eu leio agora?","fala":"O que eu leio agora?","visual":"Abrir a estante","ativos":["livros"]},{"id":"pergunta","inicio":1.2,"fim":2.4,"objetivo":"Perguntar ao leitor","texto":"Do que você gosta?","fala":"Do que você gosta?","visual":"Perguntar ao leitor","ativos":["livros","foto1"]},{"id":"resposta","inicio":2.4,"fim":4.4,"objetivo":"Mostrar o favorito","texto":"Mistério! E gatos!","fala":"Mistério! E gatos!","visual":"Mostrar o favorito","ativos":["livros","foto2"]},{"id":"indicacao","inicio":4.4,"fim":5.8,"objetivo":"Indicar o próximo","texto":"Olha esse aqui!","fala":"Então, olha esse aqui!","visual":"Indicar o próximo","ativos":["livros","foto3"]},{"id":"encaixe","inicio":5.8,"fim":6.6,"objetivo":"Completar a estante","texto":"É esse!","fala":"É esse!","visual":"Completar a estante","ativos":["livros"]},{"id":"assinatura","inicio":6.6,"fim":10,"objetivo":"Convidar para a abertura","texto":"Abre sábado, às 10h","fala":"Livraria Vira Página. Abre sábado, às dez.","visual":"Convidar para a abertura","ativos":["livros"]}],"faixas":[{"id":"voz","inicio":0,"duracao":10,"ganho":1},{"id":"musica","inicio":0,"duracao":10,"ganho":1},{"id":"efeito","inicio":0,"duracao":10,"ganho":1}]}
```

### Como editar os dois cortes

- Use esta composição apenas quando a imagem da estante fizer sentido. Preserve a duração escolhida, a ordem e os seis IDs. Faça a leitura a 270 px. Para uma livraria diferente, confirme a data, ajuste as frases e troque a identidade. Não herde fatos fictícios como horário e nome. Use até 42 caracteres para o nome, até 50 por tela e prefira frases curtas.
- O objeto `marca` também funciona no projeto geral sem estilo. Mande nome, papel, tinta, destaque em cores #RRGGBB e fonte `serifa` ou `sem-serifa`. Use cores com contraste. Na composição da livraria, `foto1`, `foto2` e `foto3` substituem a arte no livro aberto e nas capas. O logo aparece no final. São arquivos locais opcionais. O texto permanece separado.
- No pedido **Pedir ao Bot**, use o projeto recebido. Mude somente o campo solicitado e devolva o projeto completo. Em uma revisão sem o roteiro atual, confirme a versão se houver dúvida. Não anuncie que uma alteração foi aplicada. A pessoa compara as diferenças e escolhe quais aceitar. Alterar uma legenda preserva o som gravado. Avise quando for preciso alinhar a fala.
- O Estúdio guarda o rascunho nesse dispositivo. Salve o ZIP antes de trocar de computador. Em **Exportar**, confira o formato informado. MP4 exige H.264 e, se houver som, AAC. Com codecs incompatíveis, a alternativa é WebM. Confira se a duração da voz cabe e se faltam mídias. Só continue sem as faixas ausentes por decisão da pessoa. O motor externo não renderiza o estilo `encaixe`.

## Execução com o motor

Localize MOTOR pela skill estudio. Trabalhe no diretório autorizado de uma única produção. O motor não precisa de chaves para planejar, empacotar materiais locais ou inspecionar. Para a via de geração direta use o procedimento de lote em producao e os modelos de filmagem e sonoplastia. Nunca repita por outra via uma geração já iniciada.

```sh
node MOTOR/motion.mjs producao briefing.json
node MOTOR/motion.mjs projeto briefing.json corte-01.zip
node MOTOR/motion.mjs inspecao filme.mp4 pasta-nova plano.json --voz voz.flac
```

Para empacotar o projeto, inclua arquivo em cada ativo de mídia usado, apenas o nome local na mesma pasta do briefing. Ou reutilize resultados concluídos do lote. A instrução projeto gera um ZIP novo para abrir no Estúdio. Não exporta um filme. Faça nova versão ao editar. Os arquivos de mídia ficam dentro do ZIP. Não o compartilhe com terceiros.

A inspeção requer FFmpeg e FFprobe. Use uma pasta de saída nova e o plano expandido com cenas ou marcas. Inclua `--voz voz.flac` apenas com uma pista de voz isolada, alinhada desde o início e da mesma duração do vídeo. Sem essa pista, retire o parâmetro e o nome do arquivo. A leitura de `audio.pausas` descreve a mixagem. A de `locucao` depende da pista isolada. Consulte `revisao` para interpretar esses intervalos.

Confira uma amostra de cada cena, os dois lados dos cortes e o JSON. Sem tempos, a folha tem 12 quadros. Confira a faixa de cor e compare com o original decodificado. Compare duração, entradas pretas, pausas, intervalos anormais, saltos perto de cortes, áudio e a emenda de um loop. Um título imóvel ou um corte seco deliberado pode gerar aviso. Verifique o contexto antes de propor mudanças. Para outro formato ou duração, use a montagem externa disponível e declare a limitação do painel. Nunca publique por conta própria.
