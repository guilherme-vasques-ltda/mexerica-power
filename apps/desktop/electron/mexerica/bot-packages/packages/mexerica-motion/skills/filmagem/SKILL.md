---
name: filmagem
description: Planeje e gere imagens na fal.ai com Sunburst, Flare e Nano Banana 3, vídeos com Kling 4.5 Preview, MiniMax ou LTX e confira as tomadas.
---

# Planos gerados

Localize MOTOR via estudio. Reutilize a tomada autorizada que já resolve a cena. Para conservar aparência e enquadramento de um produto, use uma imagem autorizada. Descreva a ação, iluminação, material, direção, movimento de câmera e quadro final. Faça textos, números e logos na composição local. Reserve o som para a montagem. Desative a faixa do vídeo quando editar uma trilha separada.

## Escolha da ferramenta e da tomada

Consulte o catálogo da conta e o esquema do modelo pedido. Confirme toda referência antes do envio externo. Mostre o papel de cada imagem e o que precisa ser preservado. Escolha uma única via de geração, a ferramenta conectada ou o adaptador do projeto. Não reenvie um pedido para consultar o resultado. Se o modelo solicitado faltar na conta, mantenha a geração pendente e ofereça uma alternativa.

- Para criar uma imagem nova, use `google/nano-banana-3` ou `openai/gpt-image-2.6/sunburst/text-to-image`. Para editar imagens autorizadas, use `openai/gpt-image-2.6/flare/edit`. Confira `images[0]` antes de animar o quadro.
- Para manter identidade ou combinar referências, use `kling/v4.5-preview/reference-to-video`. Envie `image_urls` com 1 a 9 imagens em ordem. No texto, identifique cada uma como `@Image1`, `@Image2` e assim por diante.
- Para animar um quadro aprovado, use `kling/v4.5-preview/image-to-video`. Envie `start_image_url` e, se necessário, `end_image_url`. A primeira imagem define a proporção. O adaptador usa `imageFile` para o início ou `imageFiles` com início e fim, nessa ordem. O Kling não tem parâmetro `generate_audio` nesses esquemas.

## Adaptador direto da fal.ai

O comando `pedido` aceita os IDs completos acima e os apelidos `minimax` e `ltx`. Cada linha abaixo representa um arquivo JSON diferente.

```json
{"kind":"image","model":"openai/gpt-image-2.6/sunburst/text-to-image","prompt":"Palco de festival, túnel de luz laranja elíptico na neblina, público de costas, sem texto.","aspect":"9:16"}
{"kind":"image","model":"google/nano-banana-3","prompt":"Uma cabine de luz no fundo de um galpão âmbar, câmera baixa, sem letras.","aspect":"9:16"}
{"kind":"image","model":"openai/gpt-image-2.6/flare/edit","prompt":"Preserve a geometria da cena. Ilumine o túnel em laranja.","aspect":"9:16","imageFile":"palco.jpg"}
{"kind":"video","model":"kling/v4.5-preview/reference-to-video","prompt":"O mascote de @Image1 está na mesa de @Image2. Uma mão move o controle e a luz acende.","seconds":5,"aspect":"9:16","imageFiles":["mascote.webp","mesa.png"]}
{"kind":"video","model":"kling/v4.5-preview/image-to-video","prompt":"A câmera avança no galpão. A luz abre e a plateia levanta os braços.","seconds":5,"aspect":"9:16","imageFile":"palco.jpg"}
{"kind":"video","model":"minimax","prompt":"Macro studio shot. A drop slides down a chilled tangerine soda can. Slow dolly in, warm sunlight, clean background. No text.","seconds":8,"aspect":"9:16","imageFile":"lata.png"}
{"kind":"video","model":"ltx","prompt":"An original abstract paper sculpture unfolds into a circle, clean morning light, static camera, no text.","seconds":8,"aspect":"16:9"}
```

- Escolha 9:16 ou 16:9. Para arquivo local use `imageFile` ou `imageFiles`, PNG, JPEG ou WebP de até 5 MiB cada, dentro do projeto. Para HTTPS público autorizado e sem credenciais, use `imageUrl` ou `imageUrls`. Não misture campos de origem. Cada alteração de arquivo ou ordem invalida a aprovação. Em URLs mutáveis, prefira antes obter uma cópia local autorizada, pois o ID contempla o endereço e não os bytes remotos.
- Sunburst e Flare pedem um JPEG de 1008 × 1792 ou 1792 × 1008, qualidade alta. Flare aceita 1 a 16 referências. Nano Banana 3 pede um JPEG em 1K. Sunburst e Nano Banana 3 aqui usam apenas texto.
- Kling pede 1080p e duração inteira de 3 a 45 s. Antes de aprovar, confira as dimensões de cada fonte com `info` ou a ferramenta de inspeção. O Kling exige pelo menos 300 px por lado e largura dividida por altura de 0,4 a 2,5. O adaptador valida o pedido, as assinaturas de arquivo e a quantidade de imagens. Ele não inspeciona pixels nem confirma dimensões das referências.
- MiniMax usa H3 Max Turbo, 480P, de 0,92 a 15 s. Com imagem, a foto define a proporção. LTX usa LTX 2.3 Fast, 1080p, 25 fps, durações pares de 6 a 20 s. Ambos admitem uma imagem opcional. O editor simples aceita planos de 4 a 30 s inteiros.

## Acesso à conta da fal.ai

A pessoa salva a chave uma vez em Configurações › Criação de imagens. Os pedidos saem pelo Mexerica com essa chave, e você nunca a recebe.

1. Se a ferramenta `fal_key_use` não aparecer, este Agente ainda não foi liberado ou não há chave salva. Peça com `request_user_decision`, categoria `credential` e `secretName` igual a `FAL_KEY`. O cartão libera com um toque, ou salva a chave. Nunca peça a chave no texto do chat.
2. Depois da simulação, chame `fal_key_use` com `digests` igual à lista dos campos `envio`, um por pedido novo. Isso abre um cartão do lote no chat. Sem pedido novo, só para consultar ou cancelar, chame sem `digests`.
3. Passe o valor de `pass` só no ambiente do comando que envia, consulta ou cancela, como `MEXERICA_FAL_PASSE`. Não o escreva no chat nem em arquivo.
4. Rode logo cada comando com `--aprovar ID`. Enquanto a pessoa não aprova, ele só mostra o pedido no cartão e responde `aguardando-aprovacao`. Nada é enviado.
5. Peça à pessoa que aprove ou recuse no cartão, no app do Mexerica no computador, pois o celular não mostra esse cartão. Encerre a resposta. A aprovação vale só no cartão, não por texto.
6. Quando ela avisar que aprovou, repita os mesmos comandos com o mesmo passe. Ele envia cada pedido uma vez, por uma hora. Se o conteúdo mudar, o cartão vencer ou o lote for recusado, nada sai. Para tentar de novo, simule e peça outro passe.

Se a pessoa já tem `FAL_KEY` no Cofre ou no ambiente do processo, o adaptador continua aceitando.

## Simulação, aprovação e conferência

```sh
node MOTOR/motion.mjs pedido filme/tomada.json
node MOTOR/motion.mjs pedido filme/tomada.json --aprovar ID
node MOTOR/motion.mjs consultar filme/pedido-ID.json
node MOTOR/motion.mjs info filme/video-ID.mp4
node MOTOR/motion.mjs anexar filme/plano.json visual video-ID.mp4 0
node MOTOR/motion.mjs mudar filme/revisao-001.json exibicao fundo
```

Primeiro simule. Mostre descrição exata, fontes e ordem de envio, modelo, duração, resolução e quantidade. Confira a cotação e a autorização específica antes de enviar. Substitua ID pelo valor da simulação. Em caso de alteração, simule de novo. Preserve o recibo e consulte o mesmo pedido enquanto estiver em `waiting` ou `running`. Cancele a pedido da pessoa com `cancelar` sem prometer reembolso. Em falha de consulta, retome pelo recibo. Com `verificar` ou `sending`, confira o histórico da conta antes de considerar nova tentativa.

Quando `done`, use o caminho retornado, `video-ID.mp4` ou `image-ID.jpg`. Inspecione o arquivo com `info`. Confira identidade, artefatos, enquadramento, movimento e duração. Para animar a imagem, substitua `palco.jpg` no exemplo pelo nome real após verificar a peça. A aprovação de uma imagem não implica autorização para outro pedido pago. Se o provedor estiver indisponível, monte a prévia com material local e entregue o pedido em JSON para avaliação posterior.
