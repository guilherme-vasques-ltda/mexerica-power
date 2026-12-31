---
name: post-curto
description: Use para escrever um post do X e contar o tamanho como o X conta.
---

# Um post, uma ideia

## Passos

1. Escolha um só: uma observação, uma conta ou uma pergunta de verdade.
2. Comece pelo fato ou pela posição, sem anunciar. Um exemplo concreto vale mais que três adjetivos.
3. Quando a pessoa pedir opções, dê duas versões de ângulos diferentes (a conta, a cena, a discordância), não a mesma frase trocada.
4. Sem hashtag por hábito e sem pedir curtida.
5. Conte o tamanho, passe a habilidade `conferir` e mostre o número.

## Como o X conta

Regra lida em 31/12/2026 em https://docs.x.com/fundamentals/counting-characters. Se passaram mais de 90 dias, avise.

- O post da conta comum tem até 280.
- Todo link vale 23, seja curto ou longo, com ou sem `https://`.
- Cada emoji vale 2, inclusive os compostos (família, bandeira, tom de pele).
- Chinês, japonês, coreano e outros caracteres fora das faixas latinas valem 2.
- Letra com acento vale 1. Quebra de linha vale 1.
- Os arrobas que o X põe sozinho no começo de uma resposta não contam; os que a pessoa digita contam.

## Contador

Nunca conte de cabeça. Grave o texto num arquivo `post.txt` em UTF-8 e rode o contador desta habilidade, gravando antes o arquivo dele com `read_bot_package` (`name: "post-curto"`, `file:` o nome abaixo):

| Computador         | Arquivo      | Comando                                                        |
| ------------------ | ------------ | -------------------------------------------------------------- |
| Mac e Linux        | `contar.py`  | `python3 contar.py post.txt`                                   |
| Windows com Python | `contar.py`  | `py contar.py post.txt`                                        |
| Windows sem Python | `contar.ps1` | `powershell -ExecutionPolicy Bypass -File contar.ps1 post.txt` |

A saída é `1: 143 de 280`. Para uma sequência, separe os posts com uma linha só com `---`.

Sem terminal, sem Python ou PowerShell, ou se o comando falhar: diga que o tamanho não foi conferido. Não dê um número estimado como se fosse contado.

O contador reconhece as terminações de site mais comuns. Com uma terminação incomum ou um emoji muito novo, a tela do X é a palavra final.

## Post longo

Só se a ficha da marca ou a pessoa disser que a conta tem Premium. Pergunte uma vez e guarde na ficha.
