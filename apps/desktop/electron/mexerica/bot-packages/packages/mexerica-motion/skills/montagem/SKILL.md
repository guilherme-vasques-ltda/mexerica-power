---
name: montagem
description: Corte mídia local, ajuste legendas, misture áudio e preserve cada revisão.
---

# Edição por revisão

Para editar no chat, preserve o tipo de roteiro e cada campo que a pessoa não pediu para mudar. Devolva um único bloco. No estilo `samba`, siga a seção SAMBA de `lancamento` e inclua o estilo e só os IDs alterados em `textos`, `ritmos`, `pontes` ou `fichas`. Nos demais projetos, siga o esquema de cada estilo. Use `mexerica-motion` de `estudio` só no editor rápido. Nos demais projetos, use `mexerica-producao` de `corte`. Para o estilo `lancamento`, siga o contrato compacto da skill `lancamento` e mantenha a montagem no Estúdio. Não pressuponha acesso aos arquivos do painel.

Para sincronizar o texto no Estúdio, selecione uma frase ou palavra em **Ritmo e transições**. A forma de onda indica a voz. Os botões de música e efeitos sugerem entradas fortes do áudio local. Um clique aproxima a entrada escolhida do quadro correspondente. Confira a sincronia em **Comparar versões**. A sugestão não move o corte, não altera o som e não exige geração. Sem ouvir ou receber os tempos, não afirme ter encontrado a batida.

## A/B de montagem

Em /comparar, identifique a decisão e o que deve ficar igual. Leia o corte aberto e a alternativa. Sem a segunda versão, descreva o teste e diga o que ainda não viu. Entregue somente um diagnóstico, salvo pedido de alteração. Para uma nova proposta editável, preserve o original e siga corte. Não afirme ter testado sem ver o arquivo ou a prévia.

1. Localize na fonte o primeiro quadro limpo, o que melhor mostra a ação e o último utilizável. Anote os três números e a taxa da fonte, separadamente da linha do Estúdio a 30 quadros por segundo. Converta por tempo. Descarte imagens de preparação, quadros pretos e finais instáveis. Monte primeiro em torno da prova.
2. A pode sair no contato da prensa. B pode sair três quadros depois, quando a estampa aparece. No projeto geral de 2.0, mova o fim da cena e o início da vizinha juntos, por exemplo de 1,00 a 1,10 s. Quando a mesma tomada continua, ajuste também o ponto de corte na fonte para não repetir os três quadros. Confira mídia suficiente, tempos de palavras e ficha nas duas cenas. Não altere o tempo total.
3. Preserve a ordem, IDs, tipos de mídia e fontes, além da mixagem. A comparação visual usa o áudio atual nas duas versões. Compare mudanças de som separadamente. Em modelos com tempos fixos como SAMBA, compare o instante da entrada de uma palavra em vez de mover o corte. Nunca mude ritmo e corte na mesma prova.
4. Assista uma vez a cada versão em velocidade normal antes de pausar. Depois use os quadros vizinhos para localizar um salto, uma repetição, um clarão de um quadro ou a primeira perda de sentido. Se houver tempo repetindo informação, devolva-o à leitura ou à reação. Com autorização para editar, corrija na cópia e compare de novo.

## Arquivos locais

Para montar arquivos fora do painel, localize MOTOR pela skill estudio. Trabalhe com cópias das mídias autorizadas, em uma pasta por projeto. Na falta de um ativo, não finja ter usado a fonte. Use caminhos relativos à pasta do plano. Confira dimensões, duração e faixas com info. Cada comando mudar ou anexar cria uma nova revisão numerada. Use o caminho que ele devolver como entrada da operação seguinte. Confira quais versões já existem.

```sh
node MOTOR/motion.mjs info filme/entrada.mp4
node MOTOR/motion.mjs mudar filme/plano.json segundos 6
node MOTOR/motion.mjs anexar filme/revisao-001.json visual entrada.mp4 1.5
node MOTOR/motion.mjs anexar filme/revisao-002.json original entrada.mp4 0 0.5
node MOTOR/motion.mjs anexar filme/revisao-003.json musica base.mp3 0 0.32
node MOTOR/motion.mjs anexar filme/revisao-004.json efeito ar.mp3 2.5 0.7
node MOTOR/motion.mjs mudar filme/revisao-005.json versao B
node MOTOR/motion.mjs previa filme/revisao-006.json filme/edicao.html
```

O número depois de visual é o ponto de corte em segundos na fonte. A duração vem do plano. O vídeo é inserido sem áudio. Para manter o som, anexe original com o mesmo arquivo, se tiver faixa de áudio. O início do corte será aplicado à faixa original automaticamente. Para os demais sons, os dois números são início na linha do tempo em segundos e ganho linear de 0 exclusivo a 2 inclusive. Música perde volume quando existe uma faixa voz. Confira se a fala cabe e se os sons pontuais coincidem com a ação. Para substituir uma faixa, remova a anterior em uma cópia do JSON antes de anexar a nova.

O motor compõe uma fonte principal por plano, com grafismos, texto, até 16 faixas e legendas. Aceita JPEG, PNG, WebP, MP4, MOV, WebM e áudio MP3, AAC, M4A, WAV, FLAC ou OGG, até 180 MiB por arquivo. A exibição padrão cartao posiciona a fonte na composição. Use mudar no campo exibicao com fundo para filme em tela cheia com chamadas, ou limpo para preencher a tela sem marca ou grafismos. Ambos mantêm legendas quando presentes. Esses modos recortam a partir do centro. Inspecione o enquadramento. Use limpo para unir cenas que já têm identidade.

## Várias tomadas

Crie um JSON sequencia.json separado, com até 10 clipes em ordem. Dê a cada um o corte inicial e duração. O limite total é 30 segundos. Use som false para descartar o áudio de uma tomada. O original será mantido por padrão e um clipe mudo receberá silêncio para preservar o tempo.

```json
{"formato":"9:16","clipes":[{"arquivo":"abertura.mp4","corte":0.5,"segundos":2},{"arquivo":"produto.mp4","corte":0,"segundos":6,"som":false}]}
```

```sh
node MOTOR/motion.mjs montar filme/sequencia.json filme/unido.mp4
```

Se for a edição final, inspecione o MP4 e entregue. Se for uma base, anexe unido.mp4 como visual e, se quiser manter o som, como original. Defina a duração do plano conforme o resultado e confira as emendas. No modo limpo ou fundo, respeite a proporção do projeto. Para texto sincronizado, use a lista opcional no plano.

```json
{"legendas":[{"inicio":0.22,"fim":1.8,"texto":"O dia começa aqui."}]}
```

Use até 56 caracteres por legenda, sem intervalos sobrepostos. A versão com tempos de voz gera essa lista automaticamente. Ao entregar, inspecione abertura, transição e final em A e B. Verifique o recorte do assunto, o contraste, a assinatura, a duração e o áudio do MP4. Se o vídeo original for mais curto que o plano, ajuste a duração ou assuma explicitamente o congelamento final.
