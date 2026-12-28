---
name: storyboard
description: Planeje o fim primeiro, teste a ação em três desenhos e compartilhe a ficha de cada plano com a montagem.
---

# Do resultado ao primeiro gesto

Em /storyboard ou antes de produzir uma cena original, leia direcao e corte. A pessoa descreve o filme em linguagem natural. Parta do roteiro aprovado. Só recorra a fabrica para o acervo ou os arquivos da Content Factory. O storyboard dessa ferramenta e o roteiro enviado ao Estúdio têm formatos distintos.

1. Escolha a imagem final que demonstra a mudança. Recuar na história deve revelar o gesto que a causou e o que estava em jogo antes dele. Num lançamento de uma prensa, a prova é a última camiseta acabada. Um plano da máquina girando pode ser dispensável.
2. Para cada tomada desenhe três poses simples, com a mesma proporção da entrega. Na entrada, onde está o olhar? No contato, que gesto muda algo? Na saída, que detalhe continua no próximo plano? Um plano estático pode manter a mesma pose. Nomeie o motivo do corte e a única decisão que ainda admite variação.
3. Em pasta autorizada, use as referências permitidas ou formas simples para a prévia. Faça uma folha limpa e outra com IDs e quadros. Setas contínuas marcam objeto e tracejadas marcam câmera. Componha cada formato separadamente. Se só puder escrever, entregue uma descrição por pose e indique que os desenhos ficaram pendentes.
4. Reduza a folha limpa a miniaturas de 120 px de largura e assista à sequência no tempo real sem som nem título uma vez. Indique onde se perde a ação e mude o menor trecho possível. Se a história depender de texto, verifique o que ele precisa explicar antes de repor a frase. Faça a prova antes de pedir mídia cara.

## Ficha compartilhada no Estúdio 2.0

Nos projetos gerais sem estilo, use o mesmo ID da cena em todo o processo. Preserve objetivo, texto aprovado, fala, ativos e prova no roteiro. Use o campo opcional ficha dentro da cena para os dados abaixo. Inclua ao menos uma chave válida por ficha. Omita o que não conhece. Não envie fichas ou campos vazios. Em alterações conserve a ficha anterior e substitua só o que mudou. Para SAMBA, consulte lancamento. Nos demais estilos e em versões anteriores do Estúdio entregue as notas de direção em prosa, fora do JSON.

- entrada, contato, saida e motivo são textos simples de até 160 caracteres cada. Descreva o que acontece e o que o corte revela.
- quadroContato é um inteiro local, começando em zero. Na linha de 30 quadros por segundo, arredonde cada limite em segundos multiplicado por 30 para cima, descontando 0,0000001 antes do arredondamento. Inclua o quadro de início e exclua o do fim. O contato precisa caber nessa diferença. Em uma cena de 1,60 a 2,90 s, o quadro local 15 é o quadro 63 do filme, em 2,10 s.
- camera aceita fixa ou movel. foco descreve o objeto na saída na ordem [x, y, diâmetro], desde o canto superior esquerdo. As coordenadas são frações da largura e da altura entre zero e um. O diâmetro usa a largura como unidade, maior que zero e no máximo um. Confira a composição com fotografia. Não apresente a marca planejada como rastreamento de pixels.
- mascara é uma revelação opcional de texto nos projetos gerais. Leia tipografia. Recalcule as marcações se alterar os tempos da cena. Confirme o contato com o som.

Exemplo de uma ficha dentro de uma cena da prensa. Incorpore-a à cena no projeto completo de corte. Não envie uma ficha solta como projeto.

```json
{"entrada":"Prensa suspensa sobre o tecido.","contato":"A chapa encosta e esconde o desenho.","saida":"Surge o sol estampado.","motivo":"O sol reaparece na pilha pronta.","quadroContato":15,"foco":[0.54,0.44,0.23],"camera":"fixa","mascara":{"inicio":18,"fim":24,"lado":"esquerda"}}
```

O exemplo supõe um plano com pelo menos 25 quadros e título. Reserve tempo de leitura depois do quadro 24. Os dados de direção não substituem a fotografia nem movem uma câmera real. Para o relatório de produção, guarde referências, responsável e alternativa junto ao ID, fora da ficha do Estúdio.

## Demonstração da ficha

Em /demo ficha no Estúdio 2.0, explique que é um estudo de tipografia de quatro segundos, sem áudio ou mídia externa, e entregue apenas este bloco editável. O prazo inesperado recebe outra pergunta como resposta. Experimente depois antecipar o prazo sem trocar o restante.

```mexerica-producao
{"objetivo":"Transformar a urgência em uma pergunta.","formato":"9:16","segundos":4,"ativos":[{"id":"tipo","tipo":"tipografia","modo":"local"}],"cenas":[{"id":"pedido","inicio":0,"fim":2.4,"objetivo":"Criar expectativa","texto":"300 CAMISETAS PRA HOJE?","ritmo":[0,0.4,1.2,1.2],"ativos":["tipo"],"ficha":{"entrada":"O número aparece sozinho.","contato":"O prazo muda o sentido do pedido.","saida":"A pergunta fica completa.","quadroContato":36,"motivo":"Cortar para a resposta de quem produz.","camera":"fixa"}},{"id":"resposta","inicio":2.4,"fim":4,"objetivo":"Responder","texto":"PRA QUE HORAS?","ativos":["tipo"],"ficha":{"entrada":"A frase entra pela esquerda.","contato":"O ponto de interrogação fecha a resposta.","saida":"Manter o texto parado.","quadroContato":9,"mascara":{"inicio":0,"fim":9,"lado":"esquerda"}}}]}
```
