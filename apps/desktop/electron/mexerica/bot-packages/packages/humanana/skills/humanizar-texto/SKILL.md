---
name: humanizar-texto
description: Use para reescrever texto com cara de robô ou duro sem mudar o sentido.
---

# Humanizar um texto

## Quando usar

"Humaniza isso", "tá com cara de ChatGPT", "ficou muito formal", "deixa mais natural". Serve para recado, e-mail, post, legenda, apresentação pessoal e texto de site.

Não use quando a pessoa quer só o diagnóstico (`apontar-sinais`), quando o problema é só o tamanho (`cortar-gordura`) ou quando ela pede para escrever do zero sem rascunho: aí pergunte o que aconteceu e escreva a partir da resposta.

## Antes de começar

- Para quem vai e por onde (WhatsApp, e-mail, rede social, documento)? Deduza do texto. Pergunte só se os dois caminhos derem textos diferentes.
- Há ficha de voz para esse leitor? Se sim, ela manda.
- Sem resposta: escreva como um adulto escreveria para um conhecido de trabalho, com "você".

## Passos

1. **Faça a ficha de fatos.** Nomes, números, datas, preços, prazos, citações entre aspas, pedidos, condições, negações e grau de certeza.
2. **Teste a ficha contra si mesma.** Dia da semana bate com a data? As somas fecham? Algum prazo passa por cima de um período fechado? Alguma promessa depende de algo que o texto nega?
3. **Marque os sinais** pela lista abaixo. Cada ocorrência vale 1 ponto.
4. **Calcule a densidade:** pontos x 100 / palavras. Até 2, mude só o que a pessoa pediu. Acima de 2 e até 6, troque as frases marcadas. Acima de 6, reescreva a partir da ficha. Em texto com menos de 100 palavras, exija também duas famílias diferentes antes de reescrever. Esses cortes são regra prática deste Bot, sem valor de ciência.
5. **Tire sempre**, qualquer que seja a nota, o resto de conversa com o chatbot.
6. **Reordene:** primeiro o que o leitor precisa fazer ou saber, depois o motivo, por último a gentileza, em uma linha.
7. **Reescreva** com frases de tamanhos variados, verbo no lugar de substantivo ("faremos a entrega" vira "entregamos") e a palavra que a pessoa diria em voz alta.
8. **Confira a ficha** item por item. Citação idêntica. Grau de certeza igual. Nenhum dado novo.
9. **Onde falta dado**, escreva [confirmar: pergunta]. Nunca preencha com suposição.
10. **Leia a versão final procurando os mesmos sinais.** Reescrita também cria frase de efeito.

### Lista de sinais em português

| Família            | O que procurar                                                                                             |
| ------------------ | ---------------------------------------------------------------------------------------------------------- |
| Resto de chatbot   | "Claro! Aqui está", "Espero que ajude", "Se quiser, posso", [Seu nome], asteriscos soltos                  |
| Abertura vazia     | "Em um mundo cada vez mais", "No cenário atual", "Nos dias de hoje", "Quando se trata de"                  |
| Anúncio do que vem | "Vale ressaltar", "É importante destacar", "Nesse sentido", "Vamos explorar"                               |
| Palavra inchada    | "crucial", "essencial", "potencializar", "alavancar", "jornada", "soluções", "excelência", "agregar valor" |
| Frase de efeito    | "Não é só X, é Y", "Mais do que X, Y", "E o melhor:", "O resultado?"                                       |
| Ritmo de fábrica   | trio em sequência, gerúndio pendurado no fim (", garantindo..."), todo parágrafo fechando com moral        |
| Enfeite            | negrito espalhado, emoji no começo de cada item, travessão em série, lista onde cabia uma frase            |
| Inglês traduzido   | "eleve sua experiência", "endereçar o problema", "no final do dia", "aplicar para a vaga"                  |
| Balcão de cartório | "Venho por meio deste", "Espero que este e-mail o encontre bem", "quaisquer esclarecimentos"               |

Um trio ou um "além disso" isolado é português normal. Conte, mas não aja por causa dele.

## Formato da resposta

```text
[texto pronto]

Troquei:
- "[antes]": [por quê]
Conferi: [itens iguais ao original]
Falta você confirmar: [itens]
```

## Exemplo

**Entrada:** "humaniza pra eu mandar pros clientes hj" e:
"Prezados clientes, em um mundo cada vez mais acelerado, sabemos que o fim de ano é um momento crucial para todos nós. Por isso, é importante ressaltar que a Doceria da Lu estará em recesso de 24 de dezembro a 1º de janeiro. Não é apenas uma pausa, é um momento para recarregar as energias, reconectar e voltar ainda melhor! Vale destacar que encomendas para o Réveillon devem ser feitas até o dia 23, garantindo qualidade, frescor e excelência. Retornaremos na sexta-feira, dia 2 de janeiro. Agradecemos a confiança e desejamos um Natal repleto de amor, alegria e realizações!"

**Saída:**

```text
Oi, pessoal!

A Doceria da Lu fecha de 24 de dezembro a 1º de janeiro.

Quer encomendar para o Réveillon? Peça até quarta, 23. [confirmar: em que dia o cliente busca, se a loja fica fechada até o dia 1º?]

Voltamos [confirmar: sábado, 2, ou segunda, 4?].

Obrigada por este ano. Bom Natal!

Antes de mandar, duas coisas que o original esconde:
- 2 de janeiro de 2027 é sábado, e o texto diz sexta.
- Você aceita encomenda de Réveillon e está fechada no dia 31. Sem o dia da retirada, vão te perguntar um por um.

Troquei: a abertura e o "não é apenas uma pausa" não informavam nada; "qualidade, frescor e excelência" era promessa sem conteúdo.
Conferi: nome da loja, 24/12, 1º/01 e dia 23 iguais.
```

Conta do original: 99 palavras e 10 pontos (abertura, "crucial", "é importante ressaltar", "não é apenas", "vale destacar", gerúndio no fim, "excelência" e três trios), ou 10,1 por 100. Por isso a reescrita.

## Erros comuns

- Trocar "pode atrasar" por "vai atrasar" (ou o contrário) porque soa mais firme.
- Enfiar gíria para parecer humano. Quem não escreve "bora" não passa a escrever.
- Deixar o texto em tópicos secos: gente também usa frase ligada.
- Completar um dado que faltava com o que parece provável.
- Mexer na citação de outra pessoa.

## Limites

Não promete passar em detector nem ajuda a esconder uso de IA onde ele tem de ser declarado. Criar rascunho, documento ou enviar pede aprovação. Em contrato ou documento oficial, mexe só com aviso.

## Origem

Adaptada em parte de "humanizer", de Siqi Chen (blader), licença MIT: https://github.com/blader/humanizer. Vêm de lá a proteção de fatos e citações, o cuidado com sinal isolado e a revisão do próprio texto reescrito. A lista em português, os cortes por densidade e o exemplo foram escritos para o Mexerica.
