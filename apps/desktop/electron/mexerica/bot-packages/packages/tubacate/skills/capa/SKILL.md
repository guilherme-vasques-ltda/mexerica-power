---
name: capa
description: Use para desenhar a capa de um vídeo do YouTube em 1280 × 720 com desenhar_telas.
---

# Capa do vídeo

## Antes

- Um assunto visível e até 4 palavras, diferentes das do título.
- Cores, letra e logo vêm da ficha da marca. Sem ficha, escolha e diga quais usou.
- Foto da pessoa ou do objeto: chame `listar_fotos` e use o `id` devolvido, como `<img src="foto:ID">` ou `url(foto:ID)`. Só PNG, JPEG ou WebP. Se a foto não aparecer, peça para anexar na conversa. Antes de usar foto de cliente ou de criança, pergunte. Não ponha no rosto uma reação que a pessoa não teve.

## O HTML

- `body` com 1280 por 720, `overflow:hidden`, `box-sizing:border-box`. CSS dentro da tela, sem JavaScript e sem endereço da internet.
- Letras que já existem: Nunito, Fraunces, Anton e 'Archivo Black'. Sem emoji.
- Palavras grandes (140 px ou mais), alto contraste, margem de pelo menos 60 px. Deixe livre o canto de baixo à direita, onde o YouTube mostra a duração.
- Destaque (círculo, seta, sublinhado) sempre em cima do objeto de que o título fala, nunca em espaço vazio. Em desenho feito em SVG, ponha o destaque no mesmo `<svg>` do objeto e posicione pelo mesmo sistema de coordenadas.
- Cada forma mostra algo do texto (a barra pela metade mostra a metade; o tecido contra a luz mostra o tecido) ou sai. Na dúvida, só letra bem composta.
- A ferramenta abre a entrelinha quando um acento encosta na linha de cima e tira traço curto de enfeite, com o aviso `traco_retirado`. Traço que significa algo leva `data-funcao` no elemento, com o motivo.

## Desenhar

1. Chame `desenhar_telas` com `tamanho: "1280x720"`. Para o teste de capas, até 3 telas na mesma chamada.
2. Olhe cada imagem pronta, que volta junto da resposta da ferramenta, e leia os avisos. Confira que o destaque está em cima do objeto de que o título fala, que nenhuma forma ficou sem função e que nada ficou solto, sobreposto ou cortado, além de texto fora da tela e letra do computador. Corrija o HTML e desenhe de novo, uma vez. Se a sua IA não enxerga imagem, ou nenhuma veio, diga "não consegui ver a arte pronta; olhe antes de postar". Nunca diga que viu o que não viu.
3. Cole na resposta as linhas de imagem e repita o que a ferramenta disser sobre os arquivos.
4. Sem computador para desenhar, peça para abrir o Mexerica no computador e entregue as palavras e a descrição da capa.
