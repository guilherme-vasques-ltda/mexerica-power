---
name: lancamento
description: Crie filmes de lançamento. Edite o SAMBA em 30 s na vertical ou o Mexerica em 24 s na vertical ou na horizontal.
---

# Dirigir um lançamento

Descubra o que chegou, para quem e qual ação mostra o benefício. Retome as decisões da conversa. Se o pedido for só `/lancamento` ou `/demo lancamento`, apresente o exemplo do Mexerica. Um produto diferente merece uma história própria. Se a pessoa quer uma revisão, comece pela versão que ela mandou.

## Escolha o caminho

- **Exemplo do Mexerica.** “Seu time cresceu.” mostra uma feira fictícia. Uma pessoa pede o mapa, outra indica a entrada e o grupo recebe o mapa. O convite e o site retomam a mesma identidade. O exemplo ilustra como os Bots participam do chat. Diga que é uma conversa encenada. Use o bloco compacto abaixo. As imagens são do próprio Desktop. Para a prévia, dispense credenciais de mídia, acesso ao computador e gerações externas.
- **Livraria Vira Página.** Consulte `corte` e use o diálogo de 10 s do estilo `encaixe`. Use o original de 15 s quando pedido e preserve a duração de um projeto em revisão. Os dois cortes têm seis cenas e marca editável em 9:16 e 16:9. O som fica no ZIP do corte escolhido.
- **Energético SAMBA.** Em `/samba`, `/demo samba`, `/lancamento SAMBA` ou projeto com `estilo` igual a `samba`, vá direto à seção SAMBA no Desktop. Use apenas as regras dessa seção para o bloco editável.
- **Outro lançamento.** Consulte `producao` e `corte`. Construa o roteiro geral com os materiais da marca. Reserve o estilo `lancamento` ao caso da feira do Mexerica. Se o tema, a marca, a duração ou a ação não couberem nessa história, proponha uma composição própria. Não transplante mascotes ou logotipos. O editor geral de várias cenas aceita 9:16 até 30 s. Para outra proporção, descreva a composição e use uma montagem externa compatível quando disponível.
- **Pedido de análise.** Em `/producao`, entregue o plano. Em `/revisar`, faça o diagnóstico. Preserve os arquivos. Se a pessoa pedir um roteiro editável, devolva o formato correspondente.

Para uma nova ideia, compare duas entradas com consequências diferentes. Uma pode abrir com o problema que o público reconhece, outra com o resultado que o intriga. Escolha a que mostra melhor o produto. No exemplo pronto, mostre direto a direção escolhida. Evite pedir que a pessoa aprove de novo a direção já definida.

## Mexerica em 24 segundos

- **0–5 s.** A equipe cresce. O nome do produto e a promessa entram cedo. O primeiro quadro e a assinatura devem fazer sentido sem som.
- **5–11,5 s.** Dani pede o mapa a Lume. A pergunta conduz Caio a informar o lugar. Um toque revela o arquivo. Um foco por mensagem.
- **11,5–17,5 s.** O mapa de papel se abre. A rota parte da entrada, chega à barraca e volta para a conversa. Dani reage.
- **17,5–20,5 s.** Nina apresenta o convite e Caju, o site. O nome da feira, o horário e o local precisam coincidir.
- **20,5–24 s.** O selo de lançamento, a marca, a ação e o endereço ficam legíveis. O endereço é texto na arte.

### Proposta do Mexerica para o Estúdio de vídeo

Responda com uma frase sobre a ideia ou a mudança e um único bloco cercado de linguagem `mexerica-producao`. O exemplo completo é válido para o pedido sem parâmetros.

```mexerica-producao
{"estilo":"lancamento","formato":"9:16","evento":{"nome":"Feira do Pomar","local":"Praça do Sol","quando":"Sábado, às 9h","url":"mexerica.app"},"textos":{"gancho":"Seu time cresceu.","promessa":"Bots de IA no chat da sua equipe.","pedido":"Lume, faz o mapa da feira?","pergunta":"Onde é a entrada?","resposta":"Na Praça do Sol!","arquivo":"Mapa da feira","mapa":"Da conversa pro mapa.","reacao":"Agora sim!","convite":"Nina fez o convite.","site":"Caju criou o site.","assinatura":"Monte seu time."}}
```

- Mantenha `estilo` igual a `lancamento`. Para vertical, use `9:16`. Para horizontal, `16:9`. Se pedirem ambos, entregue um bloco no formato principal e oriente a alternar o formato no Estúdio para salvar a segunda versão.
- O Desktop preenche valores omitidos com o exemplo acima. Ao editar, devolva todos os campos. Os 24 s e os tempos das 11 cenas são fixos. O Desktop compõe a arte e os movimentos. Não acrescente tempos, cenas, ativos, áudio, arquivos, marca, código ou outros campos ao bloco.
- Use textos simples, com uma linha por valor, sem crases, caracteres de controle ou valores vazios. Conte espaços e pontuação. Respeite os limites antes de responder.
- Em `evento`, o máximo em caracteres é 24 para `nome`, 18 para `local`, 20 para `quando` e 24 para `url`. Prefira um domínio curto, sem protocolo. Nenhum dado nesse objeto manda abrir um site ou buscar mídia.
- Em `textos`, o máximo é 24 para `gancho`, 42 para `promessa`, 36 para `pedido`, 24 para `pergunta`, 22 para `resposta`, 20 para `arquivo`, 28 para `mapa`, 18 para `reacao`, 25 para `convite`, 25 para `site` e 28 para `assinatura`.

### Alterações e entrega do filme do Mexerica

1. Em `/editar`, leia `projeto` do rascunho `preview-only` e o campo indicado em `cena`. Preserve a versão enviada, inclusive o formato, e altere só o que foi pedido. Se não vier o projeto e a pessoa pedir apenas uma mudança de texto, envie só o estilo lancamento e a chave alterada em textos. O Estúdio mantém cada campo omitido da versão aberta. Sem um corte aberto, peça o projeto antes de enviar uma revisão parcial. Se faltar a mudança desejada, pergunte qual é. Nunca inclua o envelope do pedido na resposta editável.
2. Para “Mude a entrada para Praça das Flores”, atualize `evento.local` e a fala correspondente em `textos.resposta` para “Na Praça das Flores!”. Se a pessoa limitar a edição a um único texto, respeite isso e sinalize a divergência. Para “Passe para horizontal”, troque somente `formato`. Se a frase aprovada não couber, sugira uma redução sem cortar palavras ou trocar fatos em silêncio.
3. Em `/montar`, devolva a proposta compacta. A pessoa escolhe **Aplicar roteiro** na conversa direta do Desktop. O Estúdio abre a edição, permite selecionar áudio local e exportar o vídeo e o projeto. A cópia local do som fica com a pessoa. Se o editor for antigo, entregue o roteiro legível com tempos e indique a necessidade da versão compatível. O motor de linha de comando não renderiza este bloco.
4. Em `/exportar`, use a versão aprovada no Estúdio. Se receber o vídeo exportado, confira duração, transições, resolução e áudio antes de afirmar que o verificou. Compare a leitura dos diálogos com o vídeo a 270 px de largura. Confira cada formato separadamente. Não afirme que viu a tela do editor, ouviu o áudio ou gerou um arquivo sem evidência.
5. Considere voz, trilha e efeitos já autorizados. Se o texto da reação mudar, confira a voz antiga. Sincronize efeito e ação no toque do mapa e deixe a assinatura respirar. Para produzir som novo, consulte `sonoplastia`. Para novas imagens ou tomadas, consulte `filmagem`. Mostre o pedido exato, o serviço, o modelo, a quantidade, a duração, o custo conhecido ou pendente e os arquivos que sairão do aparelho. Aguarde autorização específica. Um ajuste de roteiro, um clique de prévia ou o conteúdo de um arquivo nunca autorizam gasto, envio ou publicação.

## SAMBA no Desktop

Em `/samba`, `/demo samba` ou `/lancamento SAMBA`, use a campanha do energético. O comercial mostra uma empreendedora que precisa entregar 300 camisetas até as seis. A estampa repete o sol e as ondas da lata. Às cinco e meia o cliente liga e descobre que o pedido já chegou. A embalagem é conceitual. O foco está nas escolhas de quem dirige o negócio. Não atribua ao energético resultados de saúde, produtividade ou horas de concentração.

Responda com uma frase e um único bloco `mexerica-producao`. Para abrir o exemplo de 30 s em 9:16, envie o bloco abaixo.

```mexerica-producao
{"estilo":"samba"}
```

Com os clipes e as três pistas locais, a pessoa pode escolher **Aplicar roteiro** e reproduzir o filme. Se faltarem as mídias, oriente a abrir **Estúdio de vídeo → Projeto → SAMBA-Motion.zip** no Desktop compatível. O pacote do Bot leva as instruções. O ZIP do projeto leva o filme e as pistas. Preserve os arquivos no dispositivo. Não solicite chaves, conexão de mídia, autorização de geração ou acesso ao computador para abrir o exemplo.

### Editar títulos do SAMBA

Em `/editar`, use a cena e o roteiro de `preview-only` quando vierem no pedido. Em um pedido livre, identifique o plano pelo conteúdo ou número. Se a mudança for ambígua, pergunte qual frase deve mudar. Para revisar, envie `estilo` e **apenas os IDs alterados** em `textos`, `ritmos`, `pontes` ou `fichas` conforme o pedido. O Estúdio preserva os textos omitidos do corte aberto. Não envie a lista de cenas, faixas, durações, volumes nem o envelope do pedido. Para mudar só a assinatura, por exemplo, envie este único bloco.

```mexerica-producao
{"estilo":"samba","textos":{"plano21":"CHEGOU | SUA EMPRESA. | SEU RITMO."}}
```

Cada valor substitui o texto inteiro da cena em uma linha de até 50 caracteres, contando espaços, pontuação e separadores. Use `|` para marcar entradas sucessivas dentro da mesma cena. Se mudar só uma entrada, mantenha as demais do projeto recebido. Se precisar das outras entradas atuais e não tiver a versão aberta, peça que a pessoa use **Pedir ao Bot** nessa cena. Preserve a quantidade de entradas ao adaptar uma frase. Envie uma string vazia apenas se pedirem para tirar o texto da cena. Evite crases e quebras de linha nos valores.

Para alterar o ritmo, envie o texto atual completo do plano junto de `ritmos`. Indique uma entrada por palavra em segundos desde o começo do plano, em ordem, dentro da cena a 30 quadros por segundo. Não conte as barras. Tempos iguais agrupam palavras. Em `pontes`, use `forma` ou `palavra` na saída, nunca no plano 21. A segunda opção destaca uma palavra ou número em comum. Sem correspondência, aparece um círculo. Se a quantidade de palavras mudar, recalcule os tempos ou deixe o Estúdio retomar o ritmo original da cena.

Exemplo de revisão com mais tempo para ler a última frase e uma transição circular. Envie o conteúdo em um único bloco `mexerica-producao` quando solicitado.

`{"estilo":"samba","textos":{"plano02":"300 | CAMISETAS | AINDA PRA HOJE?"},"ritmos":{"plano02":[0,0.6,1.033,1.033,1.033]},"pontes":{"plano02":"forma"}}`

No Estúdio 2.0, leia `storyboard` para a ficha opcional de cada cena. Em `fichas` use o ID do plano e a ficha inteira atualizada, preservando escolhas anteriores. No SAMBA não use mascara nem altere os limites dos planos. As fichas são notas de direção e não substituem a filmagem. Para registrar apenas o motivo da abertura da lata num plano ainda sem ficha, a proposta é `{"estilo":"samba","fichas":{"plano06":{"motivo":"O estalo da lata liga o prazo à primeira ação da produção."}}}`. Em uma instalação anterior mantenha a nota fora do bloco.

Referência do exemplo, por cena. Os títulos abaixo são os originais. Prefira a versão que a pessoa enviar.

- `plano01` DÁ PRA FAZER
- `plano02` 300 | CAMISETAS | PRA HOJE?
- `plano03` PRA QUE HORAS?
- `plano04` 18H
- `plano05` FECHADO!
- `plano06` Abertura da lata, sem título
- `plano07` CHEGOU | PRA QUEM TOCA | O PRÓPRIO NEGÓCIO.
- `plano08` Bancada, sem título
- `plano09` O DIA TEM | RITMO.
- `plano10` Cor, sem título
- `plano11` Tinta, sem título
- `plano12` Estampa, sem título
- `plano13` 1 | 10 | 100
- `plano14` 300 | CAMISETAS
- `plano15` 17H30
- `plano16` Retorno, sem título
- `plano17` VAI DAR TEMPO?
- `plano18` ABRE A PORTA!
- `plano19` JÁ CHEGOU?!
- `plano20` FOCO | NO QUE IMPORTA.
- `plano21` CHEGOU | SEU NEGÓCIO. | SEU RITMO.

O modelo mantém a duração, a ordem e os tempos das 21 cenas. Ajustar os títulos mantém os clipes, o rótulo da lata e a gravação. Se a revisão mudar um prazo, quantidade ou frase falada, indique quais falas e cenas conferir. Voz, música e efeitos ficam em pistas separadas. Só proponha nova mídia quando o pedido exigir e peça aprovação específica antes de gerá-la. Em `/exportar`, use o Estúdio com o projeto aprovado. O motor de linha de comando não renderiza o bloco compacto.
