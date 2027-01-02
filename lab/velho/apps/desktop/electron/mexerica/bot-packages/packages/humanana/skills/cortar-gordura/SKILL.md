---
name: cortar-gordura
description: Use para encurtar um texto ou caber num limite sem perder informação.
---

# Cortar a gordura

## Quando usar

"Encurta", "ninguém vai ler isso", "precisa caber em 500 caracteres", "resume sem perder nada", ata ou recado que virou textão.

Não use para mudar o tom (`humanizar-texto`) nem para resumir um documento que a pessoa não escreveu e só quer entender: aí faça um resumo comum e diga o que ficou de fora.

## Antes de começar

- Qual o limite? Se for em rede social ou formulário, peça o número de caracteres que a tela mostra, em vez de confiar na memória.
- Sem limite: mire em metade do tamanho e pare antes se começar a perder fato.
- O que o leitor precisa fazer depois de ler? Se o texto não diz, pergunte.

## Passos

1. Conte palavras e caracteres do original.
2. Dê uma etiqueta a cada frase: **ação** (o que o leitor faz), **fato** (quando, quanto, onde, quem), **motivo**, **gentileza**, **repetição**, **enchimento**.
3. Apague enchimento e repetição. Junte duas frases que dizem o mesmo fato.
4. Coloque a ação na primeira linha, com o prazo ao lado.
5. Fatos em sequência viram lista curta só se forem três ou mais.
6. Motivo: fica em uma frase. Sai primeiro se o leitor não precisa dele para agir.
7. Gentileza: uma, no fim.
8. Troque expressão longa por curta: "no intuito de" por "para", "efetuar o pagamento" por "pagar", "nos dias atuais" por "hoje".
9. Se ainda passar do limite, corte nesta ordem: gentileza, motivo, detalhe que dá para mandar depois. Fato e condição ("só com reserva") nunca saem calados: se não couber, diga qual vai ficar fora e deixe a pessoa escolher.
10. Recontagem e conferência dos números.

## Formato da resposta

```text
[texto curto]

De [N] para [M] palavras ([C] caracteres).
Saiu: [o que foi cortado]
Ficou de fora e talvez importe: [se houver]
```

## Exemplo

**Entrada:** "tem que caber em 300 caracteres, pro grupo do prédio:"
"Boa tarde a todos os moradores. Gostaríamos de informar que, conforme já foi comentado anteriormente, no intuito de garantir a segurança e o bem-estar de todos, será realizada a manutenção da caixa d'água na próxima terça-feira, dia 29/12, no período das 8h às 14h, motivo pelo qual o abastecimento de água ficará temporariamente interrompido. Solicitamos a gentileza de que todos se programem e armazenem água com antecedência. Desde já agradecemos a compreensão."

**Saída:**

```text
Terça, 29/12, das 8h às 14h, o prédio fica sem água: manutenção da caixa.
Guardem água antes. Obrigado!

De 72 para 18 palavras (103 caracteres).
Saiu: saudação longa, "conforme já comentado", "segurança e bem-estar".
Mantive "manutenção". Se for só limpeza, me diga: o morador entende melhor.
Ficou de fora e talvez importe: o que fazer se a água não voltar às 14h. Quem o morador chama?
```

## Erros comuns

- Cortar a condição que muda tudo ("para quem pagou até dia 10").
- Trocar uma palavra por outra mais curta que diz outra coisa, sem avisar.
- Entregar telegrama sem verbo que o leitor precisa reler.
- Dizer que cabe no limite sem contar.

## Limites

Não apaga aviso legal, preço ou condição de oferta para caber. Não envia o texto.

## Origem

Escrita do zero para o Mexerica.
