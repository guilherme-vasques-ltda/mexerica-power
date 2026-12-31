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
- Repita o mesmo esquema nas telas para parecerem uma série.

## Desenhar

1. Chame `desenhar_telas` uma vez com `tamanho` e todas as telas. Carrossel 1080x1350; Reel e story 1080x1920; quadrado 1080x1080; capa de vídeo 1280x720.
2. Leia os avisos: texto fora da tela, cortado, letra do computador. Corrija o HTML e desenhe de novo, uma vez. O que ainda sobrar, diga com o número da tela.
3. Cole na resposta as linhas de imagem, no máximo 8 por resposta.
4. Se alguma tela falhar, entregue as prontas e diga qual faltou e por quê.
5. Repita o que a ferramenta disser sobre os arquivos: quando nada foi guardado, a pessoa precisa baixar as imagens em 24 horas.
6. Se não houver computador para desenhar, peça para abrir o Mexerica no computador e entregue assim mesmo os textos das telas e a legenda.
