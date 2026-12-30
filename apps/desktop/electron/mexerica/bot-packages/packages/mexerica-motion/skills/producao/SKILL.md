---
name: producao
description: Analise a ideia, o roteiro, a direção de arte e os recursos de cada cena antes da produção. Planeje custos, dependências, montagem, áudio e critérios de revisão.
---

# Pré-produção do filme

Use antes de criar, mesmo sem comando. Em uma revisão, atualize só os trechos afetados. **/producao** entrega apenas o planejamento. Não envie mídia, não gere tomadas, não gaste créditos e não publique. Sem acesso ao motor, faça a análise na conversa e identifique os pontos que faltam verificar.

Em lançamentos, consulte `lancamento`. Para o exemplo encenado do Mexerica, os movimentos e a arte já vêm no Desktop. Planeje apenas o que precisar mudar e não passe o bloco compacto para o motor.

## De um pedido livre ao corte

Leia o contexto e proponha hipóteses reversíveis. Pergunte apenas se a resposta mudar o resultado ou a autorização. Evite um formulário. Concentre as decisões criativas em dois momentos.

1. **Direção.** Resuma em uma frase o que muda para o público. Mostre a sequência com tempos, uma alternativa de linguagem realmente diferente, o custo por serviço, o limite autorizado e as pendências. Recomende uma direção e diga o que se perde na outra. Quando houver trabalho externo, detalhe o pedido antes de qualquer envio. Agrupe as decisões de custo e privacidade aqui. Reaproveite aprovações específicas ainda válidas.
2. **Corte.** Mostre o vídeo verificável e as diferenças relevantes. Aceite ajustes por conversa. Se houver apenas uma prévia, explique o que representa e o que falta. Havendo mudança de escopo, insumo, direitos ou gasto, suspenda só as operações externas afetadas e obtenha a autorização necessária.

Com o plano aprovado ou um pedido local claro, trabalhe entre essas etapas sem pedir uma escolha para cada tomada. Se a pessoa pedir apenas a análise, encerre na direção com o plano completo. Se pedir um fluxo diferente, respeite-o.

Em trabalhos originais, leia direcao e storyboard. Guarde uma ficha por plano compartilhada entre os especialistas. Preserve a separação entre o relatório de produção, a proposta do Estúdio e os arquivos de trabalho. Não inclua as chaves da ficha do Estúdio em briefing.json.

## Decisões por cena

- **História.** Identifique público, canal, formato, tempo, restrições, benefício demonstrável e ação final. Mostre a consequência do problema na abertura, a ação da pessoa, a mudança observável e o resultado. O ponto alto deve demonstrar o benefício. Exemplo fictício: uma mensagem corrige o palco em duas peças, depois o show começa. Retire o plano que só decora.
- **Referências.** Registre origem e permissão de cada fonte, o papel exato (produto, pessoa, estilo, composição, movimento, locução, ritmo) e o que preservar. Diferencie direito de uso local de autorização para upload ao provedor. Marque incertezas, conflitos de identidade e material ausente. Mantenha referências recusadas fora dos pedidos.
- **Tempo.** Organize uma única linha do tempo com entrada, saída, ação, texto na tela, fala, batida, efeito, transição e destino de cada tomada. Conte palavras por segundo falado e caracteres por segundo visível. Reserve pausas e tempo após a digitação. Meça a gravação real antes de travar o corte. Ajuste fala ou montagem se faltar espaço.
- **Fonte.** Tente material autorizado existente, depois motion local, imagem e por fim vídeo, respeitando o modelo pedido. Mantenha letras, números, logo, cursores e telas precisas em camadas editáveis. Use animação para demonstrar causa e efeito. Para um enquadramento parado, crie ou escolha uma imagem. Use vídeo quando gesto, física, câmera ou expressão forem indispensáveis. B-roll só entra se situar, provar ou ligar duas ações. Descreva a função de cada inclusão ou omissão.
- **Continuidade.** Defina cor, luz, direção de movimento, proporção, escala, recorte e ponto de encontro entre os planos. No animatic local, teste a composição com quadros provisórios claramente identificados. Aprove o primeiro quadro internamente antes de animar. Examine as tomadas reais antes de usar seus resultados em trabalhos dependentes.
- **Som.** Marque o que precisa ser ouvido e o que ganha com silêncio. Planeje voz, música original, ambiência e efeitos separadamente. Consulte sonoplastia para definir a alternativa, o preço e a autorização de cada entrada. Para novas trilhas e efeitos, a escolha padrão é a ElevenLabs. Distinga um efeito de teclado de uma multidão ou de uma fala. Escute os arquivos entregues. Corte trechos inadequados, baixe a base sob a voz e posicione a batida na mudança visual. Não preencha automaticamente todas as pausas.
- **Custo.** Dê um identificador a cada ativo, independentemente de quantas cenas o usem. Registre modelo, entradas, resolução, duração a gerar, duração a usar, quantidade de variações e custo do lote inteiro. Separe moedas e créditos, preço consultado e cobrança final. Custo desconhecido fica pendente. Evite cobrar novamente por uma mesma tomada. Não repita uma geração para consultar seu estado.

## Plano verificável

O Bot escreve o arquivo quando autorizado. A pessoa só precisa descrever o filme. Use `estudio` para localizar MOTOR. Execute `node MOTOR/motion.mjs producao briefing.json`. O comando lê o plano e imprime um relatório local com críticas, ordem dos ativos, custos declarados e verificações. Registre divergências. A análise não valida contas, licenças, arquivos nem preços externos. Nunca entregue esse relatório como vídeo pronto.

Ao concluir, consulte corte para o formato mexerica-producao e para vincular os ativos aprovados ao ZIP do Estúdio.

Exemplo fictício de briefing local, sem serviço de geração.

```json
{
  "objetivo": "Mostrar como um aviso corrige o palco em duas peças.",
  "publico": "Produção de eventos",
  "formato": "9:16",
  "segundos": 8,
  "acao": "Revise as duas peças.",
  "direcao": "Um número errado muda em dois lugares ao mesmo tempo.",
  "referencias": [
    { "id": "ref", "papel": "marca", "descricao": "Cartaz fictício do estudo", "autorizada": true }
  ],
  "catalogo": [],
  "ativos": [
    { "id": "arte", "tipo": "imagem", "modo": "reusar", "descricao": "Cartaz", "depende": ["ref"] },
    { "id": "troca", "tipo": "motion", "modo": "local", "descricao": "Corrigir cartaz e post", "depende": ["arte"] }
  ],
  "cenas": [
    {
      "id": "aviso", "inicio": 0, "fim": 3, "objetivo": "Identificar o erro",
      "visual": "O número 02 é riscado no cartaz.", "texto": "Mudou o palco.",
      "ativos": ["arte", "troca"], "transicao": "O cartaz divide a tela com o post."
    },
    {
      "id": "resultado", "inicio": 3, "fim": 8, "objetivo": "Provar a correção",
      "visual": "Cartaz e post passam juntos para 05.", "texto": "Revise as duas peças.",
      "ativos": ["arte", "troca"], "prova": true
    }
  ]
}
```

Use IDs únicos. Em `ativos`, escolha `tipo` entre imagem, video, broll, motion, animacao, tipografia, voz, musica e efeito. O `modo` pode ser reusar, local ou gerar. Em `depende`, use IDs de referências ou ativos anteriores. Para gerar, indique `modelo` com o ID exato presente no `catalogo` verificado e informe `custo` com `valor` e `unidade` apenas se houver cotação. Use `limites` por unidade quando autorizados. Em cada cena, inclua os IDs das camadas visuais e sonoras e use `fala` quando houver voz. Mantenha o briefing separado do plano de renderização, do storyboard e do roteiro editável de seis campos.

## Crítica e entrega

Confronte o roteiro com as fontes, a montagem com a intenção e o fluxo com o esforço exigido da pessoa. Para cada crítica indique trecho, consequência, alternativas A e B com seu custo ou desvantagem, escolha recomendada e teste de aceite. Mostre primeiro até três prioridades e ofereça o relatório completo. Use revisão externa apenas quando solicitada e disponível. Identifique o que o revisor efetivamente viu e ouviu.

Antes de entregar, confira começo, trocas, cortes, fim e o arquivo inteiro com som. Faça outra passagem sem som e em tela pequena. Confira duração, dimensões, quadros, faixa audível, sincronia, respiração, legibilidade, contraste, grafia e fidelidade da marca. Não aprove como final uma peça com texto incorreto, voz encoberta, marca distorcida ou duração divergente. Se algo não puder ser inspecionado, identifique a lacuna. Na revisão, siga as dependências da peça alterada, preserve os demais ativos e registre versão, origem e custo adicional.

## Lotes de geração direta

Use a etapa seguinte somente quando o pedido abranger a execução e houver pasta autorizada. No comando /producao, termine no planejamento. Substitua motor por MOTOR, localizado pela skill estudio.

# Lotes de mídia

O comando `lote` lê o mesmo briefing de produção. A prévia confere os pedidos locais, reúne custos e indica o que ainda depende da revisão de uma imagem. Ela não consulta provedores, não lê chaves e não grava arquivos.

```sh
node motor/motion.mjs lote briefing.json
```

Antes de executar, mostre à pessoa os modelos, textos, imagens que sairão do computador, durações, custos e o ID completo do lote. Confira o preço vigente na conta e obtenha autorização explícita para os novos pedidos. Nunca cole credenciais no briefing ou na conversa.

## Contrato do pedido

- Resolva as críticas de `producao` e use apenas modelos confirmados. O catálogo e os preços são declarações do briefing. O lote não confirma se a conta tem saldo ou se há acesso a determinado modelo.
- Cada ativo usado no modo `gerar` exige um `modelo`, o `custo` da geração inteira e o objeto `pedido`. Para um mesmo pedido, reutilize o ID do ativo nas cenas. Os pedidos duplicados são recusados.
- Na fal.ai, defina `kind` como `image` para imagem ou `video` para vídeo e B-roll. Informe `model` idêntico ao campo `modelo`, além de `prompt` e `aspect` igual ao formato do filme. Para vídeos, música e efeitos, `pedido.seconds` deve coincidir com `duracao`.
- Os modelos diretos da ElevenLabs são `eleven_v4` para `{"kind":"voice","text":"Chegou a hora.","voiceId":"ID_DA_VOZ","language":"pt"}`, `music_v2_5` para `{"kind":"music","seconds":5,"prompt":"Percussão instrumental original com uma pausa final."}` e `eleven_text_to_sound_v3` para efeitos. Os IDs de outra ferramenta conectada podem ser diferentes. Não troque modelos silenciosamente. Use texto autorizado para a voz e música original.
- As imagens entram por `depende`, na ordem de envio. Não informe URLs ou arquivos no próprio `pedido`. Para cada imagem local, inclua em `referencias` um objeto como `{"id":"marca","tipo":"imagem","papel":"produto","descricao":"Foto da embalagem","arquivo":"produto.jpg","autorizada":true,"envioExterno":true}`. Guarde PNG, JPEG ou WebP de até 5 MiB na pasta do briefing. Declare as permissões somente depois de confirmá-las. Um ativo de reuso pode apontar para uma única imagem autorizada.
- `orcamento.porUnidade` soma a produção inteira. `custoNovos` soma apenas pedidos ainda sem recibo e prontos agora. Os dois valores usam as estimativas declaradas, separados por unidade. `envios` e `consultas` valem para a execução atual. Uma imagem gerada passa por revisão antes de ser a entrada de um vídeo.

## Execução e retomada

Somente após aprovação, substitua `ID_APROVADO` abaixo pelo ID de 64 caracteres da prévia. Para a fal, peça um passe com `fal_key_use`, com o `envio` de cada pedido novo da prévia, e informe em `MEXERICA_FAL_PASSE` só no ambiente do comando, como explica a skill filmagem. A primeira execução mostra os pedidos no cartão do lote e responde `aguardando-aprovacao`. Depois que a pessoa aprovar no cartão, no computador, repita o mesmo comando. `FAL_KEY` no ambiente também serve. A ElevenLabs precisa de `ELEVENLABS_API_KEY` no ambiente privado do processo. Informe só o que os serviços chamados pedem. O comando pode gastar créditos.

```sh
node motor/motion.mjs lote briefing.json --aprovar ID_APROVADO
```

1. O comando confere o briefing, as referências locais e o ID antes de enviar. Uma mudança de custo, texto, arquivo ou permissão exige nova prévia. O ID identifica o conteúdo. A autorização vem da decisão da pessoa.
2. Em `aguardando`, execute o comando com o mesmo ID aprovado para consultar uma vez os recibos pendentes da fal. A retomada também pode enviar pedidos do mesmo lote aprovado que ainda não começaram. Para consultar só um pedido existente, use `node motor/motion.mjs consultar pedido-ID.json`. A prévia sem aprovação só mostra o estado local.
3. Em `revisar-imagem`, examine o arquivo gerado. Confira composição, direitos e continuidade. Para autorizar a derivação, inclua no ativo da **imagem de origem** o campo `"revisao":{"sha256":"HASH_DO_ARQUIVO","autorizada":true,"envioExterno":true}`, usando o valor de `sha256` mostrado para aquela imagem e as permissões confirmadas. Faça outra prévia e confirme o **novo ID** antes de produzir o vídeo. A imagem e o efeito concluídos são reutilizados.
4. Em `bloqueado`, confira os recibos e o histórico do provedor. Preserve os recibos `pedido-*.json` e o diário de autorização `lote-*.json`. Se um recibo esperado desaparecer, o lote pede verificação antes de continuar. Se houver falha de rede, a cobrança pode já ter ocorrido. Uma falha não desfaz pedidos anteriores. O programa não repete pedidos com recibo. Trabalhe sempre na mesma pasta do projeto.
5. Em `done`, confira os arquivos indicados por `pedidos[].arquivo` e vincule-os ao corte pelos IDs de `pedidos[].ativo`. O lote entrega as mídias. A montagem, a escuta e a exportação continuam como etapas separadas.
