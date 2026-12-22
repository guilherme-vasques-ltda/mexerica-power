# Projetos com repositórios do GitHub

Um projeto reúne os repositórios do GitHub de um sistema, cada um numa branch, junto com as instruções da equipe para trabalhar nele e a definição de quem pode vê-lo. Uma tarefa ou um Bot aberto dentro do projeto já sabe quais repositórios usar. O agente clona ou atualiza esses repositórios no computador em que roda e segue as instruções do projeto.

Esta página trata do projeto da equipe, que fica no servidor. A [memória de projeto](memoria-de-projeto.md) é outra coisa: notas e decisões privadas, guardadas num computador. Os dois convivem. A unificação está planejada na MEP-501.

## Antes de começar

- O GitHub App do Mexerica precisa estar instalado na conta ou organização dona dos repositórios. Um administrador da equipe faz a instalação nas configurações da equipe.
- A lista de repositórios mostra só os que a instalação alcança. Para ver outros, mude o acesso do app no GitHub.

## Criar e editar

- **Desktop:** em **Tarefas → Adicionar projeto → Projeto do GitHub**, ou na engrenagem do grupo do projeto.
- **Android e iPhone:** em **Tarefas → Projetos**.

| Campo                  | O que é                                                                                                                                                  |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nome                   | Até 80 caracteres. Define a pasta `~/Mexerica/<nome>` em cada computador. A pasta é fixada na criação, então um projeto renomeado não muda de pasta      |
| Repositórios do GitHub | Até 20, cada um com a sua branch. A branch é validada como o git aceita                                                                                  |
| Instruções do projeto  | Até 8.000 caracteres. Valem para toda tarefa e todo Bot do projeto, ao lado das instruções da equipe. O `AGENTS.md` de cada repositório continua valendo |
| Pasta no Drive         | Só no Desktop, em servidor com o Drive da equipe ligado. Um atalho para uma pasta do Drive da equipe                                                     |
| Quem vê                | **Toda a equipe**, **Só eu** ou **Pessoas que eu escolher**                                                                                              |

Quem criou o projeto ou um administrador que o vê pode mudar ou apagar. Apagar um projeto não apaga as tarefas, os Bots nem os clones já baixados.

### Pasta no Drive

Quem pode editar o projeto escolhe uma pasta já existente do Drive da equipe, troca ou remove o atalho e salva. Quem vê o projeto usa **Abrir pasta** para consultá-la na vista de leitura do [Drive](drive.md).

- O atalho guarda só o caminho. Ele não cria, move nem compartilha nada, e não dá acesso: ao abrir, o servidor confere o acesso da própria pessoa ao Drive.
- Se a pasta for renomeada ou esvaziada, a página avisa. Escolha outra ou remova o atalho.
- O atalho não acompanha a pasta. Se outra pasta passar a usar o mesmo caminho, ele abre essa outra.
- Pastas pessoais, de grupos e de Bots não podem ser escolhidas. Os Bots do projeto não recebem a pasta.

## Trabalhar no projeto

- **Nova tarefa:**
  - No Desktop, o **+** do grupo abre uma tarefa no projeto. Quando ela roda neste computador, a pasta de trabalho é `~/Mexerica/<projeto>`.
  - No celular, use **Nova tarefa neste projeto**.
  - Na primeira mensagem, o agente confere cada repositório: clona o que falta, na branch do projeto, e busca as novidades do que já existe, sem mexer em alterações locais. Se faltar acesso a um repositório, ele diz qual e não troca de conta.
- **Bots:** no menu do Bot, **Projeto** coloca ou tira o Bot de um projeto. Um Bot com quem outras pessoas conversam (público, de canal, com convidados ou aberto para a equipe responder) só entra em projeto que a equipe toda vê.
- **Barra lateral:** cada projeto vira um grupo no topo de **Tarefas**, com as tarefas abertas nele.

## Pela CLI

```bash
mexerica projects                                 # lista os projetos que você vê
mexerica projects "Loja Bling"                    # mostra pasta, repositórios, branches e instruções
mexerica exec --project "Loja Bling" "Rode os testes da API"
```

`--project` vale só para uma tarefa nova. O nome ou o id é procurado entre os projetos que você vê. Um servidor sem projetos responde que eles não estão disponíveis.

## Compatibilidade

O servidor anuncia os projetos em `GET /teams/:teamId/mexerica-projects/capabilities` (`{ projects: 1, botProjects: 1 }`).

- Um app novo ligado a um servidor antigo recebe 404 e esconde tudo.
- A pasta no Drive é anunciada com `projectDriveFolder: 1`. Sem isso, o app esconde o campo e não o envia. Um app antigo que salva o projeto mantém a pasta escolhida.
- Um app antigo ligado a um servidor novo continua como antes. As tarefas que ele abre ficam sem projeto.

## Privacidade e dados

- Os projetos ficam na coleção `mexerica_projects`, registrada para exclusão.
  - Quando a equipe é apagada, os projetos dela vão embora.
  - Quando uma conta é apagada, somem os projetos privados e só de membros criados por ela, o nome dela sai das listas de membros, e os projetos da equipe ficam, sem o autor.
- Os nomes dos repositórios, as branches e as instruções entram no contexto do agente das tarefas e dos Bots do projeto. Não ponha segredos nas instruções.
- O token do GitHub não fica no projeto. O agente pede um token curto ao servidor, pelo mesmo caminho de sempre.
