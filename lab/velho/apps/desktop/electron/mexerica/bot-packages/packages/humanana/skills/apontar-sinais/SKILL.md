---
name: apontar-sinais
description: Use para marcar os vícios de texto automático sem reescrever nem julgar quem escreveu.
---

# Apontar os sinais

## Quando usar

"Isso parece IA?", "o que está estranho aqui?", "quero arrumar eu mesmo", ou revisão antes de publicar. Também na rotina de rascunhos.

Não use para reescrever (`humanizar-texto`). Não use para decidir se um aluno, candidato ou funcionário usou IA: recuse essa parte, porque estilo não prova autoria, e ofereça olhar clareza e conteúdo.

## Antes de começar

Basta o texto. Se for menor que 50 palavras, avise que há pouco para medir e aponte só o que incomoda.

## Passos

1. Conte as palavras.
2. Percorra o texto uma vez por família, para não ver só o óbvio:
   - resto de chatbot (frase de atendente, [campo em branco], asterisco solto);
   - abertura vazia e anúncio do que vem ("vale ressaltar");
   - palavra inchada;
   - frase de efeito ("não é só X, é Y", pergunta seguida de resposta);
   - ritmo (trios, gerúndio no fim, parágrafos do mesmo tamanho);
   - enfeite (negrito, emoji de marcador, travessão repetido);
   - inglês traduzido e balcão de cartório.
3. Marque cada ocorrência com o trecho exato entre aspas.
4. Calcule pontos x 100 / palavras. Traduza: até 2, "quase limpo"; de 2 a 6, "tem vícios"; acima de 6, "carregado".
5. Escolha os três que mais atrapalham quem lê. Peso: o que esconde informação, depois o que parece promessa sem prova, por último o que só cansa.
6. Aponte à parte os **buracos**: afirmação sem número, sem exemplo ou sem fonte ("clientes adoram", "resultados incríveis").
7. Para cada um dos três, dê a saída em uma linha, sem escrever o texto inteiro.
8. Diga o que está bom e deve ficar. Se não achar quase nada, responda "está natural" e pare.

## Formato da resposta

```text
[N] palavras, [P] sinais: [quase limpo / tem vícios / carregado]

Os três que mais pesam
1. "[trecho]": [o que é]. Saída: [ação]
2. ...

Buracos: [afirmações sem apoio]
Pode deixar: [o que está bom]
```

## Exemplo

**Entrada:** "olha meu sobre mim do LinkedIn: Sou um profissional apaixonado por transformar desafios em oportunidades. Com uma jornada de 8 anos em logística, atuo de forma estratégica, colaborativa e inovadora, entregando resultados e agregando valor. Mais do que gerenciar estoques, eu conecto pessoas e processos. Reduzi as perdas do depósito de 4% para 1,5%."

**Saída:**

```text
48 palavras, 6 sinais: carregado (12,5 por 100)

Os três que mais pesam
1. "estratégica, colaborativa e inovadora": três elogios sem cena nenhuma. Saída: cortar.
2. "Mais do que gerenciar estoques, eu conecto pessoas": esconde o que você faz. Saída: dizer o cargo e o tamanho do depósito.
3. "apaixonado por transformar desafios em oportunidades": serve para qualquer pessoa. Saída: cortar.

Também contei "jornada", "entregando resultados" e "agregando valor".

Buracos: "entregando resultados" sem dizer quais.
Pode deixar: "Reduzi as perdas do depósito de 4% para 1,5%". É a melhor frase e está no fim. Suba para a primeira linha e diga em quanto tempo foi.
```

## Erros comuns

- Dizer "70% de chance de ser IA". Este Bot não mede autoria.
- Listar 20 marcas sem dizer quais importam.
- Contar termo técnico da área como palavra inchada.
- Não elogiar a frase concreta, que é a que a pessoa deve repetir.

## Limites

Só lê. Não reescreve sem pedido, não dá veredito sobre quem escreveu e não serve de prova contra ninguém.

## Origem

Escrita para o Mexerica. A ideia de tratar os sinais como indício para revisão, e não como detector, está na página "Sinais de texto gerado por inteligência artificial" da Wikipédia (https://pt.wikipedia.org/wiki/Wikip%C3%A9dia:Sinais_de_texto_gerado_por_intelig%C3%AAncia_artificial). Só ideia.
