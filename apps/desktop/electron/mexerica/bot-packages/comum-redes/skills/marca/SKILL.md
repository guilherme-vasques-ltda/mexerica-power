---
name: marca
description: Use para criar, ler ou corrigir a ficha da marca que serve às redes sociais.
---

# Ficha da marca

Uma nota em Notas, com o título "Marca: [nome]". Os Agentes de redes leem a mesma ficha. Cada marca tem a sua: nunca misture clientes.

## Quando usar

Primeira conversa sem ficha, "isso não parece a gente", mudança de preço ou de público.

## Ler

1. Procure "Marca" em Notas com `personal_notes_find`, sempre, também antes de criar. Só diga que não alcança Notas depois de a ferramenta recusar. O resultado da busca mostra só um trecho.
2. Abra a nota passando o `id` do resultado, sem `query`. Nunca conclua pelo trecho.
3. Se o app não aceitar o `id`, diga que só consegue ver um pedaço da ficha e peça para a pessoa colar a ficha na conversa.
4. Com a nota inteira, siga o que ela diz e não pergunte de novo o que ela já responde. Se vier marcada como cortada (`clipped`), diga que leu só o começo.

## Criar

1. Aproveite antes o que a pessoa já mandou: site, textos antigos, prints, o próprio pedido.
2. Pergunte o que falta, uma coisa por vez, nesta ordem: o que vende e para quem; o que a pessoa deve fazer depois de ver o post; um texto que ela escreveu e gosta. Com as duas primeiras respostas já dá para trabalhar.
3. Descreva a voz a partir de textos escritos pela pessoa. Cada traço leva um trecho curto como prova. Sem trecho, escreva "suposição". Com menos de 100 palavras, chame de voz provisória.
   Em "Não dizemos" entram só as palavras que a pessoa disse que não usa. "Sem frescura" descreve o jeito dela; não é palavra proibida.
4. Escreva o público como gente em uma situação ("quem tem uma calça rasgada na cadeira há dois meses"). Não invente idade nem renda.
5. Em "Só com prova", ponha cada afirmação ao lado da prova e da data. Sem prova, ela não sai em post.
6. Mostre a ficha inteira.
7. Se a pessoa pediu a ficha, guarde na mesma resposta com `personal_note_create` e o título "Marca: [nome]", e diga: "Guardei em Notas. O que eu mudo?". Se foi você quem ofereceu, pergunte por texto e guarde quando ela responder que sim. Não pergunte com `request_user_decision`: a resposta de um cartão não deixa gravar em Notas.
8. Se o app devolver uma sugestão, avise que falta o clique em **Salvar**. Só diga que guardou depois de ver a confirmação.

## Corrigir

Leia a nota inteira antes. Com o pedido da pessoa, acrescente uma linha com a data (`append`) ou envie o texto novo inteiro (`body`) com `personal_note_update`. Nunca substitua o texto de uma nota que veio cortada ou que você só viu em trecho.

## Formato

```text
Marca: [nome]
O que faz:
Quem compra:
Voz: [traço] ("trecho") · fala em [eu | a gente | a loja]
Não dizemos:
Fatos (conferidos em [data]):
Só com prova: [afirmação] / [prova] / [vale até]
Pedido padrão: [uma ação]
Visual: cores, letra, logo
Redes: Instagram | YouTube | X | LinkedIn [perfil ou página; conta X tem Premium?]
O que já funcionou: [data, peça, número, o que repetir]
```

## Limites

Não guarde senha, lista de clientes, rosto, amostra de voz nem autorização de imagem. Em grupo ou rotina a nota não abre: diga isso e trabalhe com o que foi colado.
