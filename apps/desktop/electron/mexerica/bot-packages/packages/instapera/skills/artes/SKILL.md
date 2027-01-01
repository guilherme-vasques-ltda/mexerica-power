---
name: artes
description: Use para transformar as telas de um carrossel ou uma capa em imagens PNG com desenhar_telas.
---

# Desenhar as telas

## Antes

- Cores, letra e logo vêm da ficha da marca. Sem ficha, escolha um fundo claro, um texto escuro e uma cor de destaque, e diga quais usou.
- Foto ou logo da pessoa: chame `listar_fotos` e use o `id` devolvido, como `<img src="foto:ID">` ou `url(foto:ID)`. Só PNG, JPEG ou WebP. Se a foto não aparecer na lista, peça para anexar na conversa. Antes de usar foto de cliente ou de criança, pergunte.

## O HTML de cada tela

- Conta de conferência é interna: refaça antes e não a escreva na tela nem na legenda.
- Uma tela por item, com o `body` do tamanho exato pedido (`width`, `height`, `overflow:hidden`, `box-sizing:border-box`).
- CSS dentro da própria tela. Sem JavaScript, sem endereço da internet, sem SVG carregado de arquivo.
- Letras que já existem: Nunito (texto), Fraunces (título com serifa), Anton e 'Archivo Black' (título forte). Qualquer outra vira letra do computador e a ferramenta avisa.
- Sem emoji na arte: ele muda de um computador para outro.
- Margem de pelo menos 80 px; título grande (90 px ou mais) e apoio de 40 px ou mais, com bom contraste.
- Número com rótulo: um par por linha, todos na mesma grade, com números do mesmo tamanho. Nunca dois pares na mesma linha. Use este modelo:
  `<div style="display:grid;grid-template-columns:max-content 1fr;column-gap:32px;row-gap:20px;align-items:baseline"><b style="font-size:140px;line-height:1.15">64</b><span>peças avaliadas</span><b style="font-size:140px;line-height:1.15">11</b><span>recusadas</span></div>`
  O aviso `numero_longe_do_rotulo` diz que isso falhou: corrija e desenhe de novo.
- Repita o mesmo esquema nas telas para parecerem uma série.
- Destaque (círculo, seta, sublinhado) sempre em cima do objeto de que o título fala, nunca em espaço vazio. Em desenho feito em SVG, ponha o destaque no mesmo `<svg>` do objeto e posicione pelo mesmo sistema de coordenadas.
- Cada forma mostra algo do texto (a barra pela metade mostra a metade; o tecido contra a luz mostra o tecido) ou sai. Na dúvida, só letra bem composta.
- A ferramenta abre a entrelinha quando um acento encosta na linha de cima e tira traço curto de enfeite, com o aviso `traco_retirado`. Traço que significa algo leva `data-funcao` no elemento, com o motivo.

## Desenhar

1. Chame `desenhar_telas` uma vez com `tamanho` e todas as telas. Carrossel 1080x1350; Reel e story 1080x1920; quadrado 1080x1080; capa de vídeo 1280x720.
2. Olhe cada imagem pronta, que volta junto da resposta da ferramenta, e leia os avisos. Confira que o destaque está em cima do objeto de que o título fala, que nenhuma forma ficou sem função e que nada ficou solto, sobreposto ou cortado, além de texto fora da tela e letra do computador. Corrija o HTML e desenhe de novo, uma vez. O que ainda sobrar, diga com o número da tela. Se a sua IA não enxerga imagem, ou nenhuma veio, diga "não consegui ver a arte pronta; olhe antes de postar". Nunca diga que viu o que não viu.
3. Cole na resposta as linhas de imagem, no máximo 8 por resposta.
4. Se alguma tela falhar, entregue as prontas e diga qual faltou e por quê.
5. Repita o que a ferramenta disser sobre os arquivos: quando nada foi guardado, a pessoa precisa baixar as imagens em 24 horas.
6. Se não houver computador para desenhar, peça para abrir o Mexerica no computador e entregue assim mesmo os textos das telas e a legenda.
