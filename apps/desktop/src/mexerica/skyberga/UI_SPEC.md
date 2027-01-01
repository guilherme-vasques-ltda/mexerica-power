# Skyberga: especificação de UI/UX (Onda A)

Especificação visual e de interação do **Mexerica Skyberga**: o painel flutuante (HUD), o cartão de
aprovação de 20 s, o overlay nativo, o fluxo Apontar e Pedir e a tela de Configurações.

- **Dono:** UI/UX (Fable). **Implementa:** Fable em `apps/desktop/src/mexerica/skyberga/` (React);
  Sol no overlay e nos gestos em Swift e na janela do HUD no Electron.
- **Plano:** `.planejamento/06-MODO-SKYDIVE.md`. As regras marcadas como **[congelada]** vêm de lá
  e não mudam aqui.
- **Protótipos:** [`prototypes/`](prototypes/README.md), quatro páginas HTML com os tokens reais.
  Onde este texto e o protótipo divergirem, vale este texto.
- **Estado:** proposta para aprovação. Os itens que dependem do Spike (Etapa 0) estão em
  [Pendências](#13-pendências-para-o-spike-e-para-os-contratos).

## 1. Princípios

1. **O controle é da pessoa, e isso se vê.** Parar está sempre no mesmo lugar. Pausa nunca se
   desfaz sozinha. Nada sensível acontece sem um sim explícito: senha, Cofre e pagamento
   passam pela trava fixa e pedem o cartão de aprovação (seção 5).
2. **Abrir para agir.** Com “Permitir os modos que agem” ligado, toda sessão abre em Agir:
   é para isso que a pessoa abre o Skyberga. Mostre-me e Segundo plano ficam no seletor. Com o
   ajuste desligado, a sessão abre em Mostre-me e só mostra.
3. **O Laranja é o Skyberga.** Na tela, tudo que é Laranja é algo que o Skyberga vê, aponta ou vai
   tocar. O que ele **não** vê usa Noite e Creme (o escudo), nunca Laranja.
4. **Contorno mostra, cheio age.** Mostre-me usa contorno e banho de cor. Agir usa preenchimento.
   A diferença é de forma, não só de cor.
5. **Erro honesto.** Cada falha diz o que houve, o que o Skyberga **não** fez e o que a pessoa pode
   fazer. Nenhuma troca silenciosa de origem, de modo ou de sessão.
6. **Enter só confirma o que está em foco e à vista.** Na aprovação, o cartão. No recorte, a
   pergunta, com o recorte à vista.

## 2. Identidade reutilizada do Mexerica

Nada novo foi criado onde o Mexerica já tinha resposta.

| O que                   | De onde vem                                                         | Uso no Skyberga                                                                   |
| ----------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Cores                   | `packages/design-tokens/src/tokens.mjs`                             | Só tokens semânticos, nos dois temas. Nenhum hex novo no React.                   |
| Fonte                   | Nunito Variable (`index.css`), 13 px, `letter-spacing: -0.005em`    | Todo o HUD e os cartões.                                                          |
| Superfície elevada      | `.surface-raised` (`index.css`)                                     | Composer do HUD e do popup.                                                       |
| Cartão dentro do chat   | `device-apps/DeviceAppCard.tsx` (`bg-surface-sunken`, `rounded-lg`) | Cartão de aprovação e avisos do HUD, com a mesma grade `dl`.                      |
| Seletor lado a lado     | `device-apps/AccessChoice.tsx` (Base UI `RadioGroup`)               | Mostre-me × Agir e as duas origens do Jev.                                        |
| Botões                  | `components/ui/button.tsx` (`primary`, `secondary`, `ghost`)        | Todos. Raio de 10 px, alturas `xs` 24 e `sm` 32.                                  |
| Interruptor             | `components/ui/Switch.tsx`                                          | Configurações.                                                                    |
| Tecla                   | `components/ui/kbd.tsx`                                             | Dicas de atalho.                                                                  |
| Grupo e linha de ajuste | `voice/SettingsCard.tsx` (`SettingsCard`, `SettingsRow`)            | Toda a tela `SkybergaSettings`.                                                   |
| Chave do provedor       | `voice/VoiceKeys.tsx` (testa, guarda, mostra só os 4 últimos)       | Chave própria da TypeSafe.                                                        |
| Barra de chamada        | `voice/live-call/LiveCall.tsx` (`LiveCallBar`)                      | Linha de status + ações à direita do cabeçalho do HUD.                            |
| Mascote                 | `brand/assets/mexeriquinhas/berga/` (9 quadros)                     | O Berga é o rosto do Skyberga. Um quadro por estado.                              |
| Fio Laranja sob a barra | `line.brand`                                                        | A **linha de estado** do HUD.                                                     |
| Movimento               | `--dropdown-ease`, `--dropdown-open-dur` (`index.css`)              | Entradas e saídas do HUD e, convertidas em mola, do overlay.                      |
| Ícones                  | `lucide-react`                                                      | `eye`, `mouse-pointer-click`, `hand`, `shield`, `key-round`, `cloud`, `mic`.      |
| Texto                   | `t('…')` em inglês + `i18n/locales/pt-BR.json`                      | Ver [Texto](#11-texto). Vocabulário já em uso: Aprovar uma vez, Recusar, Retomar. |

Só o Skyberga tem: a sombra de painel flutuante (`--hud-shadow` no protótipo), a linha de estado e
o overlay nativo, que usa as cinco cores fixas da marca (`brand/assets/logo/LEIA-ME.txt`): Laranja
`#F58A1F`, Folha `#5C9B3A`, Marrom `#2A1C14`, Creme `#FFF8EE`, Noite `#1B1511`.

## 3. Mapa das superfícies

| Superfície           | Onde vive                                      | Recebe foco?                      | Protótipo                 |
| -------------------- | ---------------------------------------------- | --------------------------------- | ------------------------- |
| HUD                  | `BrowserWindow({ type: 'panel' })`             | Não, até a pessoa pedir           | `01-hud-states.html`      |
| Cartão de aprovação  | Dentro do HUD                                  | Só por clique ou `⌃⇧Espaço`       | `01-hud-states.html`      |
| Overlay              | `NSPanel` por tela (Swift) ou `cursor-overlay` | Nunca. Ignora o mouse.            | `02-show-me-overlay.html` |
| Rastro e escudo      | O mesmo `NSPanel`                              | Nunca                             | `03-point-and-ask.html`   |
| Popup de conferência | Segundo `BrowserWindow({ type: 'panel' })`     | Sim: soltar o atalho é a intenção | `03-point-and-ask.html`   |
| Chip no composer     | Janela principal do Mexerica                   | Já está em foco                   | `03-point-and-ask.html`   |
| Configurações        | Janela principal, Configurações › Computadores | Sim                               | `04-settings-panel.html`  |

## 4. HUD

### 4.1 Janela

- `type: 'panel'`, sem moldura, transparente, não redimensionável, sem ícone no Dock.
  **[congelada]**
- **Largura fixa de 392 pt.** A altura acompanha o conteúdo (de 132 a 460 pt) e cresce para
  baixo, a partir da barra.
- A janela tem 28 pt de margem transparente para a sombra. Cliques na margem atravessam para o app
  de baixo.
- Flutua sobre qualquer app, em todos os Spaces e sobre tela cheia.
- **Posição padrão:** barra no centro do topo do monitor em que o Skyberga trabalha. O HUD abre para
  baixo a partir dela. Pode ser arrastada, o lugar é lembrado por tela, e o duplo clique devolve ao
  topo.
- **Recolhida, com a sessão livre:** **Apontar** fica à vista ao lado de Pausar. A barra espera 350 ms
  sob o ponteiro antes de crescer, e não cresce com ele em cima de **Apontar**: o botão nunca foge
  do clique.
- **Antes de enviar ou excluir de vez:** a barra não encolhe. Mostra o tipo ou a quantidade, o
  destino único, a contagem de 3 s e **Cancelar** ao lado, acima da conversa. Para um formulário,
  mostra o domínio confirmado pelo navegador, sem caminho, parâmetros nem dados a enviar.
  O botão funciona desde o primeiro desenho. A contagem só começa depois que o tamanho da barra e
  a posição de Cancelar se estabilizam com os controles visíveis. Pausar interrompe a
  contagem. Continuar confere a janela e, nos apps do Mac em modo Agir, o rascunho da mensagem
  antes de contar de novo. Parar encerra a sessão. Se a barra deixar de responder, o passo
  não sai e o Live não atribui o cancelamento à pessoa. O cartão de aprovação continua separado.
- **Não atrapalha:** se o anel ou o rótulo do overlay encostar no HUD, o HUD desliza para o canto
  oposto da mesma tela em 220 ms. Ele nunca cobre o alvo.
- **Não aparece na captura:** o HUD e o overlay ficam fora do que o `cua-driver` e o recorte
  enxergam.

### 4.2 Foco

- **Passivo por padrão:** `focusable: false`. Mostrar o HUD, trocar de estado ou abrir o cartão de
  aprovação **nunca** tira o foco do app da pessoa. **[congelada]**
- Cliques nos botões funcionam sem dar foco de teclado ao painel (`acceptFirstMouse`).
- **O teclado só entra no HUD por intenção explícita:**
  1. clique no composer;
  2. clique dentro do cartão de aprovação;
  3. atalho **Trazer o foco para o Skyberga** (`⌃⇧Espaço`, configurável).
- Ao ganhar foco, o painel vira janela-chave **sem ativar** o Mexerica: o app da pessoa continua
  na frente.
- O foco sai com `Esc` (fora do cartão de aprovação), ao enviar a mensagem ou ao clicar em outro
  app. O painel volta a `focusable: false`.
- **Sem falso takeover:** o movimento do ponteiro e os cliques dentro dos limites do HUD são
  informados ao controller como interação com o HUD. Ver [Retomar](#46-parar-e-retomar).
  **[congelada]**

### 4.3 Anatomia

De cima para baixo:

1. **Cabeçalho** (57 pt): disco do Berga (36 pt, `avatar.sand`) com o ponto de estado (11 pt);
   título (13,5 px, peso 700) e subtítulo (12 px, `text.secondary`); botão **Parar**.
2. **Linha de estado** (2 pt, recuo de 12 pt): a cor diz o estado. Ver a tabela abaixo.
3. **Miolo** (opcional): o que o estado pede. Cartão de aprovação, aviso de pausa, erro, passos.
4. **Composer** (`.surface-raised`, raio 14): uma linha de texto e, embaixo, como no composer do
   Mexerica: seletor **Mostre-me | Agir**, chip da **origem do Jev**, microfone e enviar.

Raio externo de 18 pt, fundo `surface.sheet` **opaco**. Sem translucidez: os tokens de texto só têm
contraste garantido sobre superfícies opacas.

### 4.4 Os sete estados

`state` vem do `SessionSnapshot`. O HUD é uma função pura do snapshot: não guarda estado próprio
além de foco e rascunho do composer.

| `state`             | Berga              | Linha e ponto                 | Título                     | Subtítulo (exemplo)                        | Miolo                                              |
| ------------------- | ------------------ | ----------------------------- | -------------------------- | ------------------------------------------ | -------------------------------------------------- |
| `idle`              | `livre-1`          | Neutra, ponto `text.tertiary` | Pronto para ajudar         | Segure `⌃⇧` e aponte, ou escreva abaixo.   | Nenhum                                             |
| `pointing`          | `trabalhando-2`    | `line.brand`                  | Apontando                  | Solte `⌃⇧` para conferir e perguntar.      | Nenhum. O composer mostra a transcrição ao vivo.   |
| `observing`         | `trabalhando-1`    | `line.brand`                  | Mostrando onde clicar      | Numbers · clique você em “Compartilhar”.   | Passo N de M, **Mostrar de novo**, **Pular**       |
| `acting`            | `trabalhando-2`    | `line.brand`, em movimento    | Agindo no Safari           | Passo 2 de 3 · preenchendo o endereço.     | Lista de passos + “Mexa o mouse ou tecle…”         |
| `awaiting_approval` | `precisa-resposta` | `status.attention`            | Aguardando a sua aprovação | Nada acontece sem o seu sim.               | [Cartão de aprovação](#5-cartão-de-aprovação-20-s) |
| `paused_human`      | `piscar`           | `status.warning`              | Pausado por você           | Você mexeu no mouse às 14:32.              | Aviso “O controle é seu” + **Retomar**             |
| `stopped`           | `dormindo-1`       | Neutra                        | Sessão encerrada           | Você parou às 14:36. Nada mais será feito. | Resumo do que foi mostrado, feito e cancelado      |

Regras:

- `observing` enquanto o alvo ainda não foi achado: título **Olhando a tela**, sem passos.
- `acting`: a linha de estado corre (gradiente de 1,6 s). Com movimento reduzido fica parada e
  cheia.
- `acting` mostra no máximo três passos: o feito, o atual (ícone girando) e o próximo.
- `paused_human` diz **por quê** em uma frase, a partir de `pauseReason`: mouse, teclado, `Esc`,
  atalho de apontar, campo de senha, perda do sinal de entrada, queda do túnel.
- `stopped`: Parar vira **Fechar**. O HUD some sozinho 12 s depois, a não ser que o ponteiro esteja
  sobre ele. Uma ação com `uncertainExecution` aparece no resumo como **“1 ação pode ter sido
  feita pela metade. Confira no Safari.”**, em `status.warning`.
- **Resultado de um pedido longo:** aparece no painel abaixo da barra, sem cobrir **Pausar** ou
  o campo de mensagem. Se a lista crescer, só ela rola. **Entendi** fecha o aviso final de um
  pedido sem limpar dúvidas de outro. Pausar, desconectar o computador, pedir outra coisa ou
  encerrar a sessão fecha o aviso. Envios, salvamentos e exclusões sem confirmação continuam na
  barra até **Entendi** ou fim da sessão; cliques e teclas comuns não ficam ali. Nenhum passo é repetido.
- Troca de título e subtítulo: `--text-swap-dur` (150 ms), como no resto do app.

### 4.5 Mostre-me × Agir

- Seletor de duas opções (`RadioGroup`), sempre visível no rodapé do composer.
- **Mostre-me aceso:** banho de Laranja (`state.selected`), ícone `eye`.
  **Agir aceso:** preenchido (`action.primary`), ícone `mouse-pointer-click`.
- **A sessão abre em Agir** quando “Permitir os modos que agem” está ligado (e o recurso existe
  nesta versão); com ele desligado, abre em Mostre-me. Depois disso, o modo só troca por clique da
  pessoa (ou setas, com o HUD em foco). O agente não troca o modo.
- Em Agir, o Skyberga age sem perguntar, exceto na trava fixa (seção 5).
- Se **Permitir o modo Agir** estiver desligado nas Configurações, a opção Agir fica apagada, com a
  dica “Ligue em Configurações › Skyberga”.
- Na **primeira vez** neste Mac, escolher Agir abre uma confirmação dentro do HUD: “No modo Agir o
  Skyberga move o mouse e digita por você. Mexer o seu mouse não o interrompe. Esc duas
  vezes pausa. Parar encerra.” Botões **Ligar o Agir** e **Agora não**.
- Agir → Mostre-me é imediato e cancela o que estava pendente.
- Apagado durante `pointing` e nos erros sem sessão (`409`).

### 4.6 Parar e Retomar

- **Parar** fica sempre na barra, ao lado de Pausar ou Continuar, em todos os estados com sessão viva.
  Mesmo lugar, mesmo tamanho (30 pt de altura), quadrado `status.danger` + “Parar”. Um clique para
  tudo, sem confirmação. **[congelada]**
- **Continuar** aparece no lugar de Pausar e vale 500 ms depois de poder ser usado. Cliques seguidos
  que começaram em Pausar nunca continuam: depois de um instante sem clicar, um clique novo vale. A
  tecla mantida apertada não conta. Pausar vale na hora, menos no segundo clique de um clique duplo
  em Continuar.
- **`Esc` `Esc`** (duas vezes em 400 ms) para tudo de qualquer app. É fixo, não configurável.
- **Retomar** só existe em `paused_human`, como botão primário dentro do aviso. O Skyberga **nunca**
  retoma sozinho: nem por tempo, nem quando o mouse para, nem ao soltar o atalho de apontar.
  **[congelada]**
- **Pausando…** aparece até o trabalho no Chrome responder que parou; só então a barra diz
  **Pausado**. Sem confirmação em 3 s, ou com recusa, a barra se abre com “Preciso de você” e “Não
  consegui confirmar que parei no Chrome. Confira lá.” Se a confirmação chegar depois, volta a
  **Pausado**. A pausa se renova a cada 20 s: uma renovação que acha trabalho no Chrome, ou três
  seguidas sem resposta, também tira o **Pausado**. Continuar e Parar seguem disponíveis nos três casos.
- **Trabalho em etapas:** a barra lê o registro das etapas, não o que o Bot disse. Na pausa, diz o que
  falta enviar, salvar ou excluir (“Falta: Mensagem · Nota”). No fim, mostra cada um com a marca e o
  texto do resultado da conversa: só diz enviado ou salvo quando o registro tem a prova; sem ela,
  “Não confirmado”. Se parou em tela protegida, abre com “Preciso de você”. Com algo sem confirmação ou
  tela protegida, a barra não encolhe até a pessoa tocar em “Entendi”, que só fecha o aviso. Os
  envios, salvamentos e exclusões sem confirmação vêm primeiro e continuam na barra durante
  outros pedidos, até “Entendi” ou Parar. Nenhum clique ou tecla comum fica na barra. Nunca mostra
  o destino nem o texto.
- Ao clicar em Retomar, o subtítulo vira **Retomando…** e a execução só é rearmada quando o
  ponteiro sai do HUD, ou depois de 600 ms parado. Esse intervalo impede que o próprio clique em
  Retomar seja lido como takeover. O teclado continua pausando na hora.
- Retomar sempre reobserva a tela. Se o alvo mudou, vem um novo cartão de aprovação.
- Retomar fica **desligado** (não escondido) enquanto a causa da pausa persistir: campo de senha em
  foco, sinal de entrada perdido, túnel fora. Uma nota diz o que falta.

### 4.7 Microfone (segure para falar)

- Botão `mic` no composer. **Segurar** grava; **soltar** transcreve para o composer. Nunca envia
  sozinho.
- Enquanto grava: o botão ganha `state.selected` + ícone em `action.primary`, e o campo mostra as
  barras de onda e o texto reconhecido.
- Toque curto (menos de 250 ms): nada é gravado; a dica “Segure para falar” aparece por 2 s.
- Com o HUD em foco, `Espaço` segurado sobre o botão faz o mesmo.
- Durante `pointing`, o microfone grava junto se **Ouvir enquanto você aponta** estiver ligado.
- Usa a transcrição que o Mexerica já tem (Configurações › Voz). Sem voz configurada, o botão fica
  apagado, com a dica “Ligue a voz em Configurações › Voz”.
- Conversa por voz em tempo real é da Fase 2.

### 4.8 Origem do Jev

- Chip sempre visível ao lado do seletor de modo: ícone `cloud` + **Mexerica Cloud**, ou
  `key-round` + **Chave própria**. Vem de `jevSource`. **[congelada]**
- Nome acessível: “Origem do Jev: Mexerica Cloud”. Clicar abre Configurações › Skyberga.
- Origem com falha: o chip fica em `status.danger` e o HUD entra no erro de origem (tabela abaixo).
  O chip **não muda de nome**: continua dizendo a origem que a pessoa escolheu.
- Sem consentimento de envio de rótulos: chip **Só neste Mac**, ícone `shield-check`.

### 4.9 Erros honestos

Todos usam o Berga `erro`, a linha em `status.danger` e um aviso com `role="alert"`.

| Caso                           | Título                      | O que o aviso diz                                                                                           | Ações                                        |
| ------------------------------ | --------------------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `409` outra sessão             | Este Mac já está em uso     | Qual conversa, com qual Bot, desde quando. “Não tiro a vez de ninguém.”                                     | **Ir para a conversa**, **Tentar de novo**   |
| `409` a pessoa está usando     | Você está usando o Mac      | “Espero você terminar. Peça de novo quando quiser.”                                                         | **Tentar de novo**                           |
| `403` app protegido            | Não ajo neste app           | Nome do app. “Essa regra vem com o Mexerica e não pode ser desligada.” (ou “Você protegeu este app.”)       | **Ver apps protegidos**                      |
| Chave própria indisponível     | Chave própria sem resposta  | Código e hora. “Não troquei para o Mexerica Cloud: essa escolha é só sua.” O que segue funcionando.         | **Testar a chave**, **Abrir Configurações**  |
| Mexerica Cloud indisponível    | Mexerica Cloud sem resposta | O mesmo, espelhado: “Não usei a sua chave própria.”                                                         | **Tentar de novo**, **Abrir Configurações**  |
| Teto de gasto do mês           | Teto do mês atingido        | Valor do teto. “Sigo sem o Jev e paro se ficar em dúvida.”                                                  | **Abrir Configurações**                      |
| Campo de senha (`secureInput`) | Campo de senha em foco      | É uma **pausa** (`status.warning`), não um erro. “Aqui eu não olho nem digito.” Retomar desligado até sair. | **Retomar** (desligado), **Encerrar sessão** |
| Sinal de entrada perdido       | Perdi o sinal de segurança  | Pausa. “Sem ele não sei quando você assume, então parei.”                                                   | **Retomar** (quando voltar), **Encerrar**    |
| Falha de comunicação           | Perdi a conexão com o Mac   | Pausa limpa. Diz se alguma ação ficou incerta.                                                              | **Tentar de novo**, **Encerrar sessão**      |

- Sem o Jev, a sessão **continua**: alvos claros seguem resolvidos neste Mac. Em um empate, o
  Skyberga para e pergunta. Ele nunca chuta e nunca troca de origem.
- No `409` sem sessão não há o que parar: o botão do cabeçalho é **Fechar**.

## 5. Cartão de aprovação (20 s)

Aparece no miolo do HUD quando chega um `ApprovalChallenge`. É descartável: vale para **uma** ação,
com **aqueles** argumentos, naquele alvo, por 20 s.

Fora da trava fixa, o Skyberga age sem cartão. A trava fixa (`confirm-policy.ts`) pede o cartão só
em três casos, e nenhum ajuste a desliga: **campo de senha** (rótulo de senha), **Cofre** (alvo ou
janela que nomeia o Cofre ou um código de verificação) e **pagamento** (rótulo de campo de cartão,
ou app, janela ou site da lista fechada em `payment-surfaces.ts`). O main decide sobre a observação
local, antes de anonimizar, com o identificador do app vindo do sistema; o cartão recebe só o motivo
(`lock`), nunca o texto. O painel, o Live e o Rápido passam pela mesma trava. Apps protegidos,
entrada segura e o próprio campo de entrada segura continuam barrados antes, como sempre.

### 5.1 Conteúdo

1. **Ação e alvo**, em uma frase: “Clicar em **Enviar pedido**”. O alvo vem numa etiqueta Laranja
   com um quadradinho de contorno, o mesmo desenho do anel na tela.
2. **Grade de fatos** (`dl`, como em `DeviceAppCard`):
   - **Por quê:** o motivo da trava: “Campo de senha”, “Cofre” ou “Pagamento”.
   - **App:** ícone + nome.
   - **Janela:** título, com o meio cortado em 48 caracteres.
   - **Alvo:** papel + rótulo + onde fica (“Botão ‘Enviar pedido’, no rodapé do formulário”).
   - **Ação:** os argumentos exatos, em fonte mono: `clique esquerdo · 1 vez · sem teclas`.
     Para digitação, o **texto inteiro** que será digitado; mais de três linhas ganham “Ver tudo”.
     Nada é cortado em silêncio: a aprovação está presa a esses argumentos (`argsHash`).
3. **Contagem:** barra de 4 pt em `status.attention` que esvazia em 20 s + “Expira em 14 s” com
   algarismos tabulares.
4. **Botões:** **Aprovar uma vez** (primário) e **Recusar** (secundário).

Enquanto o cartão espera, o overlay mostra o anel de pré-clique **parado** no alvo, com o rótulo
“Aguardando a sua aprovação”.

### 5.2 Regra de foco **[congelada]**

- O cartão **não recebe foco ao aparecer.** A pessoa pode estar digitando em outro app, e nenhum
  Enter dela chega aqui.
- **Sem foco:** borda `line.control`, botões sem dica de tecla, e a nota “`⌃⇧Espaço` traz o foco.
  Sem foco, Enter não aprova.” O clique do mouse funciona sem foco: em
  Recusar, na hora; em Aprovar, 500 ms depois de o cartão aparecer. Sem foco, o app só aceita
  Aprovar se o guarda do Mac viu a pessoa clicar no painel com o botão do mouse; clique simulado por
  outro programa não vale. Se o app não aceitar a resposta, o cartão diz isso e segue respondendo.
- O lugar das dicas de tecla e da nota fica sempre reservado: ganhar ou perder foco não move nem
  redimensiona nenhum botão.
- **Em foco** (clique no cartão ou `⌃⇧Espaço`): borda de 2 px em `action.primary`, subtítulo
  “Cartão em foco. Enter aprova, Esc recusa.”, e os botões ganham `↵` e `esc`.
- O foco pousa no **contêiner do cartão**, não em um botão.
  - `Enter` no cartão: aprova.
  - `Esc` em qualquer ponto do cartão: recusa.
  - `Tab`: Aprovar → Recusar. `Enter` ou `Espaço` em um botão ativa **aquele** botão.
- `Enter` é ignorado se: a tecla veio em repetição (`event.repeat`); o cartão ganhou foco há menos
  de 250 ms; há composição de IME; o foco está no composer.
- **Composer e cartão nunca disputam o Enter:** com um cartão pendente, `Enter` no composer envia a
  mensagem e não aprova nada.
- `Esc` `Esc` continua parando tudo, com ou sem foco.

### 5.3 Fim do cartão

| Desfecho          | O que se vê                                                                                                                                                                                                                                   |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Aprovado          | O cartão vira uma linha “Aprovado. Conferindo o alvo…” e o HUD passa a `acting`.                                                                                                                                                              |
| Alvo mudou        | Só quando um pedido de vários passos desiste: aviso “Não consegui continuar. Neste passo a janela não estava como eu esperava, então parei ali. Confira no app antes de pedir de novo.” Num passo avulso, a barra volta ao repouso sem aviso. |
| Recusado          | Linha “Recusado. Nada foi feito.” O HUD vai a `paused_human`.                                                                                                                                                                                 |
| Expirado          | Linha “A aprovação expirou. Nada foi feito.” + **Pedir de novo**. Nada pausa: o resto segue.                                                                                                                                                  |
| Parar ou takeover | O cartão some; vale o estado novo.                                                                                                                                                                                                            |

- O relógio que vale é o do processo principal (`expiresAt`). O cartão só desenha.
- Pedido sem resposta: a barra mostra “Preciso de você” e que o passo não foi feito, até o próximo
  pedido, uma pausa ou **Entendi**, que só fecha o aviso e não repete o passo. O texto aparece uma
  vez só. No segundo seguido sem resposta, o Skyberga pausa até **Continuar**. Uma
  resposta ou **Continuar** zera a conta. Ignorar nunca faz o passo nem tira da pausa.
- Passar o ponteiro por cima **não** pausa a contagem.
- Nos últimos 5 s o texto da contagem fica em `status.attention`, peso 700.
- Sem som na v1.

## 6. Overlay nativo (para o Swift)

Especificação para o `OverlayPanel` (`NSPanel` pré-aquecido por tela) ou para o `cursor-overlay` do
`cua-driver`, o que o Spike aprovar. Medidas em **pontos**.

### 6.1 Painel

- Um `NSPanel` por `NSScreen`, do tamanho de `screen.frame`, criado antes de ser preciso.
- `styleMask: [.borderless, .nonactivatingPanel]`, `isOpaque = false`, `backgroundColor = .clear`,
  `hasShadow = false`, `ignoresMouseEvents = true`.
- `level = .statusBar`, abaixo do HUD.
  `collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]`.
- Fora da árvore de acessibilidade (`setAccessibilityElement(false)`): o que o overlay diz é falado
  pelo HUD.
- Fora das capturas: `sharingType = .none` e exclusão explícita na captura do `cua-driver`.

### 6.2 Anel (Mostre-me)

Um retângulo de cantos contínuos em volta dos limites do alvo.

| Camada, de fora para dentro | Espessura | Cor                                              |
| --------------------------- | --------- | ------------------------------------------------ |
| Halo                        | 6 pt      | Laranja a 18%                                    |
| Contorno                    | 1 pt      | Noite `#1B1511` a 90%                            |
| Miolo                       | 3 pt      | Laranja `#F58A1F`                                |
| Fio interno                 | 1 pt      | Creme `#FFF8EE` a 95%                            |
| Sombra                      | —         | Preto a 28%, desfoque 14 pt, deslocamento y 3 pt |

- **Folga:** a borda interna do anel fica a 6 pt do alvo.
- **Raio:** raio do alvo + 6 pt quando conhecido; senão 10 pt. Canto contínuo
  (`cornerCurve = .continuous`).
- **Tamanho mínimo:** 28 × 28 pt. Alvo menor: o anel é centrado nele.
- **Alvo grande** (mais de 480 pt em um lado): miolo de 2 pt e o rótulo vai para **dentro**, no
  canto superior esquerdo.
- **Alvo fora da área visível:** em vez do anel, uma seta de 28 pt na borda da tela mais próxima,
  com o rótulo “Role para baixo” (ou a direção certa).

### 6.3 Rótulo e seta

- Cápsula de 32 pt de altura, raio 10 pt, fundo **Laranja**, texto **Marrom** (6,7:1).
- Fio interno Creme a 55% (1 pt), contorno Noite a 90% (1 pt), sombra preta a 32% (desfoque 18,
  y 6).
- **Número do passo:** disco Marrom de 20 pt com o algarismo em Creme, 11,5 pt, peso 800. Sem
  passos numerados, um ícone no mesmo disco.
- **Texto:** 13 pt, peso 700, uma linha, no máximo 44 caracteres (depois, reticências no meio).
  Fonte Nunito Bold embutida no helper; se não der, a do sistema em desenho arredondado
  (`.rounded`), peso `.bold`.
- **Seta:** bico de 12 × 7 pt na borda do rótulo, apontando para o anel, com o mesmo contorno.
- **Distância:** 12 pt entre o anel e o rótulo.
- **Onde fica:** abaixo do anel, alinhado à esquerda dele. Se não couber ou cobrir conteúdo vizinho
  mais importante: alinhado à direita; depois acima; depois ao lado. Sempre a 12 pt ou mais das
  bordas da área útil, nunca sobre o alvo e nunca sobre o HUD (o HUD sai da frente).
- **Verbo:** no imperativo em Mostre-me (“Clique em ‘Compartilhar’”), na primeira pessoa no
  pré-clique (“Vou clicar aqui”).

### 6.4 Pré-clique (Agir)

Antes de cada clique ou digitação no modo Agir, o Skyberga avisa onde vai tocar.

- O mesmo anel, **sem halo e sem pulso**, com o miolo apagado (Laranja a 35% sobre Creme).
- O miolo Laranja **percorre o anel** no sentido horário, a partir do meio do lado de cima, em
  **450 ms** (`strokeEnd` de 0 a 1, linear). O evento só sai quando a volta fecha.
- **Mira:** ponto Laranja de 7 pt no ponto exato do clique, com fio Creme de 1 pt e contorno Noite
  de 1 pt.
- Rótulo com o ícone `mouse-pointer-click` no disco: “Vou clicar aqui”, “Vou digitar aqui”.
- Um takeover durante a volta cancela a ação **antes** do despacho: o anel some em 120 ms.
- Com cartão de aprovação pendente, o anel fica parado em 0% até o sim.
- Contorno mostra, cheio age: o pré-clique se distingue do Mostre-me pela mira, pela volta e pela
  ausência de pulso, não pela cor.

### 6.5 Contraste sobre qualquer fundo

- O anel é um sanduíche de três tons. Para **qualquer** cor de fundo, o contorno Noite ou o fio
  Creme tem pelo menos 3:1 contra ela (WCAG 1.4.11): Noite cobre fundos de luminância acima de
  0,12 e Creme cobre abaixo de 0,28.
- Entre o miolo e o contorno: Laranja sobre Noite, 7,3:1.
- Laranja sobre branco tem só 2,5:1. Por isso o Laranja nunca é a única coisa que separa o anel do
  fundo.
- Rótulo: Marrom sobre Laranja, 6,7:1; algarismo Creme sobre Marrom, 15,6:1.
- **Aumentar contraste** ligado no macOS: contorno de 2 pt a 100%, miolo de 4 pt, sem halo.

### 6.6 Movimento

| Momento           | Animação                                                                              |
| ----------------- | ------------------------------------------------------------------------------------- |
| Entrada do anel   | Escala 1,18 → 1 + opacidade 0 → 1, mola de 280 ms (amortecimento 0,8).                |
| Entrada do rótulo | 80 ms depois: opacidade + 6 pt de deslocamento vindo do anel, 180 ms.                 |
| Pulso             | Um eco de 2 pt sai do anel até 10 pt de distância, opacidade 0,6 → 0, a cada 1,8 s.   |
| Descanso          | Depois de 8 s no mesmo alvo o pulso para; o anel fica.                                |
| Troca de alvo     | O anel desliza e muda de tamanho em 260 ms (mola); o texto do rótulo cruza em 150 ms. |
| Passo feito       | O miolo fica Folha `#5C9B3A` por 300 ms, o disco mostra `check`, e o conjunto sai.    |
| Saída             | Opacidade → 0 + escala → 1,04, 140 ms.                                                |

A curva de referência é a `--dropdown-ease` do app, `cubic-bezier(0.16, 1, 0.3, 1)`.

**Reduzir movimento** (`accessibilityDisplayShouldReduceMotion`): sem escala, sem deslocamento, sem
pulso e sem deslizar. O anel e o rótulo aparecem e somem em 120 ms; a troca de alvo é um corte com
fundido. O halo de 6 pt fica parado. A volta do pré-clique **continua** (é informação, não enfeite),
em passos de 25%.

### 6.7 Retina e várias telas

- Camadas vetoriais (`CAShapeLayer`), `contentsScale = screen.backingScaleFactor`. Nada de bitmap
  ampliado.
- Linhas de 1 pt alinhadas à grade de pixels da tela (meio ponto de deslocamento em 1x).
- O `OverlayTarget` chega em coordenadas globais com origem no canto superior esquerdo. A conversão
  para cada tela é feita no helper, com o fator de escala **daquela** tela.
- O alvo é desenhado na tela que contém o seu centro. Se atravessar duas telas, é cortado na borda.
- O rótulo nunca atravessa telas.
- Mudança de telas (`didChangeScreenParameters`), de Space ou de resolução: o overlay some na hora,
  os painéis são refeitos e o alvo é pedido de novo.
- **Nunca apontar para o lugar errado:** se a janela do alvo se mover, rolar ou fechar, ou se a
  observação tiver mais de 1 s sem confirmação, o overlay some em 140 ms e volta quando houver
  posição nova.

## 7. Apontar e Pedir

### 7.1 Atalho padrão: segurar `⌃⇧` (Control + Shift)

Só modificadores, segurados. Sem tecla de letra.

- **Não usa `⌃⌥`**, que é o modificador do VoiceOver. **[congelada]**
- Não usa `⌥` sozinho nem com Shift: em teclado americano, quem escreve em português usa Option
  para ç e acentos.
- Não esbarra em Spotlight (`⌘Espaço`), troca de teclado (`⌃Espaço`, `⌃⌥Espaço`), Mission Control
  (`⌃` + setas) nem ditado (`Fn`).
- **Vale só a combinação exata:** `⌃⇧` sem `⌥`, sem `⌘`, sem `Fn`. Os comandos do VoiceOver com
  Shift (`⌃⌥⇧`…) não disparam.
- **Espera de 150 ms** antes de entrar em `pointing` (800 ms com um pedido à espera, porque o atalho
  do cartão começa com as mesmas teclas). Qualquer outra tecla nesse intervalo cancela
  e passa adiante intacta: `⌃⇧Tab` e os atalhos de editor seguem funcionando.
- **Configurável desde a v1** em Configurações. **[congelada]** Ver
  [gravador de atalho](#82-atalhos).

### 7.2 Linha do tempo

| Momento                                       | O que acontece                                                                                                      | O que se vê                                                        |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `⌃⇧` desce                                    | Se o estado é `acting`: **takeover imediato**, a execução é revogada antes de qualquer outra coisa. **[congelada]** | HUD em `paused_human` (“Você segurou o atalho de apontar”).        |
| 150 ms segurando (800 ms com pedido à espera) | `beginPointing`. Antes de capturar qualquer coisa, checa superfície protegida e campo de senha. **[congelada]**     | Em menos de 100 ms: HUD em `pointing`, aro em volta do ponteiro.   |
| Movendo                                       | O Swift suaviza o gesto (filtro One Euro) e manda a geometria. Quem resolve o que há ali é o `cua-driver`.          | Rastro Laranja. Parado por 250 ms: anel **tracejado** no elemento. |
| Sobre algo protegido                          | Nada é capturado: nem tela, nem geometria, nem rótulos.                                                             | Escudo. O rastro some dentro dele.                                 |
| Soltar                                        | `endPointing` → `PointingSelection`. O recorte é feito e redigido **neste Mac**.                                    | O rastro some em 200 ms. Abre o popup, ou o chip no composer.      |
| Depois                                        | A execução anterior **não** volta. **[congelada]**                                                                  | HUD continua em `paused_human`, com Retomar.                       |

Cancelam sem abrir nada: outra tecla, clique, rolagem, `Esc`, segurar por mais de 30 s, campo de
senha ganhar foco, perda do sinal de entrada.

**Aviso ao lado do ponteiro (só no Mac):** “Clique ou arraste · Esc sai”, em Noite com texto Creme e
um ponto Laranja. Fica a 20 pt do ponteiro, do lado em que couber, e nunca entra no recorte. Some
quando o botão do mouse desce. Depois de três vezes em que apontar deu certo, não aparece mais.

### 7.3 Rastro, aro e anel tracejado

- **Rastro:** traço Laranja que afina para trás: 5 pt na ponta, 0 na cauda. Guarda os últimos
  600 ms do gesto. Opacidade 100% na ponta, 0% na cauda. Miolo Creme de 1,5 pt e contorno Noite a
  50% por baixo, para aparecer sobre qualquer fundo.
- **Aro do ponteiro:** círculo de 30 pt em volta do ponteiro, com o mesmo sanduíche do anel
  (Noite, Laranja de 3 pt, Creme) e halo de 7 pt a 20%.
- **Anel tracejado:** o mesmo anel do overlay com o miolo **tracejado** (traço de 8, vão de 5).
  Tracejado quer dizer “foi você que apontou”; contínuo quer dizer “o Skyberga está mostrando”.
  Rótulo com o ícone `scan` e o que foi entendido, já redigido: “Gráfico · Vendas por semana”.
- Reduzir movimento: sem rastro. Ficam o aro e o anel tracejado.

### 7.4 Escudo

- Retângulo sobre a área protegida, com 8 pt de folga e raio 11 pt.
- Hachura diagonal Noite (faixas de 7 pt a 94% e a 80%), fio interno Creme de 1,5 pt, contorno
  Noite.
- Etiqueta Creme no centro, texto Marrom, ícone `shield`: **“Protegido · nada daqui é
  capturado”**. Em área estreita, só “Protegido”.
- **Nunca Laranja.**
- **App protegido:** as janelas dele ganham o escudo assim que `pointing` começa.
- **Campo de senha:** o escudo cobre o campo. Se o Spike não der os limites do campo sem ler nada
  além de papel e moldura, o escudo cobre a janela inteira.
- **Campo de senha em foco** (`Secure Input`): `pointing` nem começa. O HUD mostra “Campo de senha
  em foco”.
- Soltar o atalho sobre o escudo: nada é capturado. O popup abre no estado protegido: “Isto é
  protegido. Não capturei nada.”, com **Perguntar só com texto** e **Fechar**.

### 7.5 Popup de conferência (Mexerica fora de foco)

Painel de 444 pt de largura, na posição que `cardBounds` dá.

- **Onde abre:** à direita do alvo, a 12 pt. Sem espaço: à esquerda, abaixo, acima. Nunca sobre o
  alvo. Sempre dentro da área útil da tela do alvo.
- **Conteúdo, de cima para baixo:**
  1. Berga `precisa-resposta` + **Confira antes de enviar** + “Você apontou para um gráfico no
     Safari.” + fechar (`x`).
  2. **O recorte**, até 424 × 206 pt. Trechos cobertos são
     retângulos **Noite sólidos** (nunca desfoque).
  3. `shield-check` Só vai para a Skyberga se você enviar. Só quando houver: `eye-off` **3 trechos
     cobertos.** O tempo que falta aparece nos últimos 15 s.
  4. Composer de uma linha, em foco, com o que foi dito enquanto a pessoa apontava (editável).
  5. Botões: **Enviar com o recorte** (primário, `↵`) e **Só o texto** (secundário). Descartar é o `x` ou `esc`.
- O nome do destinatário é o do Bot ou runtime da conversa ativa.
- **Confirmação explícita:** o recorte só sai por clique em **Enviar com o recorte**,
  por `Enter` com a pergunta escrita, ou por `⌘↵` com ou sem pergunta. Antes de o recorte estar à
  vista, nada sai.
  - `Enter` não envia nos primeiros 250 ms do recorte à vista, em repetição, no meio de uma composição ou
    sem pergunta.
  - `Tab` segue para **Enviar com o recorte** e **Só o texto**.
- Depois de confirmar, a barra e o cartão de resposta dizem **Enviando o recorte** enquanto ele sai.
  Em seguida, o mesmo cartão diz **Pensando** até começar a receber a resposta. É o mesmo
  indicador de progresso, sem um segundo aviso.
- **Só o texto** envia a pergunta e o rótulo redigido do alvo, sem imagem.
- O recorte vive só na memória, por no máximo 60 s ou até o popup fechar. Nunca vai para disco nem
  para a auditoria.
- `Esc`, **Descartar** ou clicar fora: o recorte é apagado. Clicar fora com texto digitado pede
  confirmação.

### 7.6 Chip no composer (Mexerica já em foco)

- Sem popup. O recorte entra no composer da conversa como um **chip pendente**: borda **tracejada**
  em `action.primary`, ícone `crop`, “Recorte · Vendas por semana” e o botão **Conferir**.
- **Conferir** abre a mesma prévia do popup, ancorada no chip.
- Depois de conferido, o chip fica sólido, como um anexo comum.
- Enviar a mensagem com o chip ainda pendente **não envia**: abre a prévia. Nenhum recorte sai sem
  ter sido visto.
- O `x` do chip apaga o recorte.

## 8. Configurações (`SkybergaSettings`)

Nova seção **Skyberga** no grupo **Computadores**, depois de “Apps do dispositivo”. Usa
`SettingsCard` e `SettingsRow`, na coluna de 760 px das outras seções.

Cabeçalho: Berga `livre-1` (52 pt), **Skyberga**, e “Mostra na sua tela onde clicar e, se você
deixar, age por você neste Mac. O controle é sempre seu.”

### 8.1 Geral

| Linha                      | Controle    | Padrão    | Texto de apoio                                                                                                           |
| -------------------------- | ----------- | --------- | ------------------------------------------------------------------------------------------------------------------------ |
| Usar o Skyberga neste Mac  | Interruptor | Desligado | Liga o painel flutuante e o atalho de apontar.                                                                           |
| Permitir o modo Agir       | Interruptor | Desligado | Desligado, o Skyberga só mostra. Ligado, as sessões começam em Agir, e você pode trocar para Mostre-me ou Segundo plano. |
| Ouvir enquanto você aponta | Interruptor | Ligado    | Com o atalho pressionado, o que você fala vira o texto da pergunta. Nada é enviado antes de você conferir.               |

- Ligar a primeira linha pede as permissões do macOS que faltarem, no padrão de
  `device-apps/AppRowView.tsx` (faixa com **Permitir no macOS** ou **Abrir os ajustes do macOS**).
- Com a primeira desligada, o resto da página fica apagado (`muted`), mas legível.

### 8.2 Atalhos

| Linha                         | Padrão        | Editável |
| ----------------------------- | ------------- | -------- |
| Apontar e Pedir               | `⌃⇧`, segurar | Sim      |
| Trazer o foco para o Skyberga | `⌃⇧Espaço`    | Sim      |
| Parar tudo                    | `esc` `esc`   | Não      |

**Gravador de atalho:** o campo mostra as teclas atuais; **Alterar** entra em gravação (“Pressione
a nova combinação…”, borda `line.focus`); soltar as teclas propõe; **Salvar** confirma; `Esc`
cancela.

| Recusado                                          | Mensagem, em `status.danger`, sob a linha                         |
| ------------------------------------------------- | ----------------------------------------------------------------- |
| Qualquer combinação com `⌃` e `⌥` juntos          | Control + Option pertence ao VoiceOver. Escolha outra combinação. |
| Um modificador só                                 | Use pelo menos dois modificadores, ou um modificador e uma tecla. |
| `Caps Lock`, `Fn` sozinho, `Esc`                  | Essa tecla é reservada.                                           |
| Atalho do sistema (`⌘Espaço`, `⌘Tab`, `⌃Espaço`…) | O macOS já usa essa combinação.                                   |
| Igual ao outro atalho do Skyberga                 | Já está em uso por “{nome}”.                                      |

Rodapé do grupo: “Combinações com Control + Option não são aceitas: elas pertencem ao VoiceOver.”

### 8.3 Apps protegidos

Dois blocos no mesmo cartão.

- **Sempre protegidos** (ícone `lock`): “vêm com o Mexerica e não podem ser removidos”.
  **[congelada]** Grade de três colunas, cada item com ícone, nome e um cadeado. Sem interruptor,
  sem `x`, sem estado de hover de botão. Mostra seis e o link **Ver os N apps**. Texto: “Também
  vale para qualquer campo de senha, em qualquer app.”
- **Protegidos por você** (ícone `plus-circle`): lista editável + **Adicionar app** (abre o seletor
  de apps do macOS). Cada linha: ícone, nome, uma nota curta e `x` para tirar. Tirar é imediato,
  com “Desfazer” no toast.
- A pessoa só **acrescenta**. A lista dela nunca tira um app do primeiro bloco: tentar adicionar um
  app já obrigatório mostra “{app} já é sempre protegido.”
- Rodapé: “Nesses apps o Skyberga não lê a tela, não aponta e não age, nem no modo Agir.”

### 8.4 Decisões rápidas (Jev)

Um grupo de rádio com duas opções empilhadas. A escolhida ganha `state.selected`.

- **Mexerica Cloud** (`cloud`): “Incluído no seu plano, com teto de gasto por pessoa.” Barra fina +
  “R$ 3,40 de R$ 20,00 neste mês”.
- **Chave própria** (`key-round`): “A sua chave da TypeSafe, guardada nas Chaves do macOS. A
  TypeSafe cobra de você, e a chave nunca chega aos Bots nem ao chat.”
  - Linha: `TYPESAFE_API_KEY` + “Salva nas Chaves do macOS. Ela nunca volta para a tela.”
    **Nenhum pedaço** da chave chega ao renderer, em momento nenhum: nem os últimos caracteres,
    nem uma máscara com o tamanho dela.
  - **Não há campo para a chave nesta página.** **Adicionar chave** e **Trocar** pedem ao processo
    principal a janela nativa dele. A chave é digitada lá e vai direto para as Chaves do macOS. A
    página só fica sabendo se há uma chave salva. Com a janela aberta, o botão fica desligado e a
    linha diz “Digite a chave na janela do Mexerica que abriu.”
  - Salvar a chave **não testa nada**. O teste é um clique à parte, e só com o consentimento
    ligado.
  - **Testar conexão:**

    | Estado   | O que se vê                                                                                 |
    | -------- | ------------------------------------------------------------------------------------------- |
    | Testando | Botão com o ícone girando, “Testando…”.                                                     |
    | Certo    | `circle-check` em `status.success`: “Conexão funcionando · jev-1.14.0 respondeu em 212 ms”. |
    | Errado   | `circle-x` em `status.danger`: o motivo em uma frase + o código (“Chave recusada · 401”).   |

  - Opção escolhida sem chave salva: nota “Falta a chave. Até lá o Skyberga decide só com o que
    resolve neste Mac.” O Cloud **não** assume.
- **Aviso fixo** (`triangle-alert`, `status.warning`), sempre à vista: “**Sem troca silenciosa.**
  Se a origem escolhida falhar, o Skyberga avisa no painel e segue sem o Jev, parando quando ficar
  em dúvida. Ele nunca usa a outra origem por conta própria.” **[congelada]**
- **Consentimento** (interruptor, **desligado** por padrão): **Enviar rótulos da tela ao Jev**. “Só
  saem palavras comuns de botões e menus de uma lista fixa do Mexerica, com o tipo de cada controle
  e a ação pedida. Qualquer outro texto, como nomes, números e títulos, é coberto antes.”
  Link **Ver um exemplo do que é enviado**, que abre um antes e depois da redação.
  - Desligado: nenhuma origem é chamada, o grupo de rádio fica apagado, e o HUD mostra **Só neste
    Mac**.
  - Ligar pela primeira vez mostra um diálogo com o exemplo e **Permitir** / **Agora não**.
- Rodapé: “O Jev só desempata entre alvos parecidos. Ele pode pedir mais cuidado ou se abster, mas
  nunca liberar o que é proibido. Sem a sua permissão acima, o Skyberga decide só com o que
  resolve neste Mac.”

## 9. Acessibilidade

### 9.1 Ordem do Tab

**HUD** (só quando em foco):

1. Parar
2. Cartão de aprovação → Aprovar uma vez → Recusar (se houver)
3. Ações do miolo (Retomar, Encerrar sessão, Tentar de novo…)
4. Composer
5. Mostre-me | Agir (um ponto de Tab; setas trocam)
6. Origem do Jev
7. Microfone
8. Enviar

- `⌃⇧Espaço` pousa no **cartão de aprovação**, se houver; senão, no **composer**.
- O foco fica preso no HUD enquanto ele for a janela-chave. `Esc` devolve o foco ao app anterior.
- Anel de foco: o do app (`line.focus`, 1 px por dentro). No cartão de aprovação, 2 px em
  `action.primary`.

**Popup de conferência:** composer → Enviar com o recorte → Só o texto → Descartar → fechar.
**Configurações:** a ordem visual, de cima para baixo.

### 9.2 Leitores de tela

- HUD: `role="region"`, nome “Skyberga”. Título e subtítulo em `role="status"`
  (`aria-live="polite"`).
- Aprovação, pausa e erros: `role="alert"`.
- Como o HUD não é a janela em foco, as mudanças importantes **também** são anunciadas pelo
  processo principal com o aviso nativo do macOS (`NSAccessibility` `announcementRequested`).

  | Momento            | Anúncio                                                                                                            |
  | ------------------ | ------------------------------------------------------------------------------------------------------------------ |
  | Passo do Mostre-me | “Passo 2 de 4. Clique em Compartilhar, na barra de ferramentas do Numbers.”                                        |
  | Aprovação          | “O Skyberga pede aprovação: clicar em Enviar pedido, no Safari. 20 segundos. Control Shift Espaço para responder.” |
  | Faltam 5 s         | “5 segundos para a aprovação expirar.”                                                                             |
  | Pausa              | “Skyberga pausado. Você assumiu o controle.”                                                                       |
  | Erro               | O título e a primeira frase do aviso.                                                                              |

- Cartão de aprovação: `role="group"`, `tabindex="0"`, com nome que resume ação, alvo e app. A
  contagem é `role="timer"`, sem falar a cada segundo.
- Mostre-me | Agir: `radiogroup`. Agir desligado nas Configurações: `aria-disabled` + descrição.
- Microfone: `aria-pressed` enquanto grava; nome “Segure para falar”.
- O overlay é invisível para leitores de tela. Tudo que ele mostra está no HUD e no anúncio.
- Com o VoiceOver ligado, o Mostre-me continua útil: o anúncio diz o nome do controle, e a pessoa
  chega nele com os comandos do próprio VoiceOver.

### 9.3 Contraste (WCAG 2.2 AA ou melhor)

| Par                                                      | Escuro | Claro |
| -------------------------------------------------------- | ------ | ----- |
| `text.secondary` sobre `surface.sheet`                   | 8,4:1  | 7,5:1 |
| `text.tertiary` sobre `surface.sunken` (o pior caso)     | 5,4:1  | 5,3:1 |
| `text.inverse` sobre `action.primary` (botão primário)   | 7,1:1  | 4,8:1 |
| `status.attention` sobre `surface.sunken`                | 5,2:1  | 4,7:1 |
| `status.warning` sobre `surface.sunken`                  | 6,9:1  | 5,0:1 |
| `status.danger` sobre `surface.sunken`                   | 4,5:1  | 5,2:1 |
| Borda de foco do cartão (`action.primary`) sobre a folha | 7,1:1  | 4,8:1 |
| Rótulo do overlay (Marrom sobre Laranja)                 | 6,7:1  | 6,7:1 |

- Nenhum estado depende só de cor: cada um tem título, ícone e quadro do Berga próprios.
- Alvos de clique: 28 × 28 pt no mínimo dentro do HUD; Parar tem 30 pt de altura e 70 pt ou mais
  de largura.
- Texto mínimo de 11,5 px, só em notas. Corpo em 12 e 13 px.

### 9.4 Movimento reduzido

Com `prefers-reduced-motion: reduce` (e `motion-reduce:` do Tailwind, como em `button.tsx`):

- HUD: sem deslizar nem escalar. Trocas de estado são cortes com fundido de 120 ms.
- Linha de estado em `acting`: parada. Ícone do passo atual: sem girar (vira `circle-dot`).
- Barra da contagem: anda em passos de 1 s, sem transição. O número continua.
- Ondas do microfone: três barras fixas.
- Overlay, rastro e pré-clique: ver [6.6](#66-movimento) e [7.3](#73-rastro-aro-e-anel-tracejado).

## 10. Movimento do HUD

| O que               | Duração | Curva                                          |
| ------------------- | ------- | ---------------------------------------------- |
| HUD aparece         | 180 ms  | `--dropdown-ease`, escala 0,98 → 1 + opacidade |
| HUD some            | 140 ms  | `--dropdown-ease`                              |
| Miolo abre ou fecha | 220 ms  | `--dropdown-ease`, altura                      |
| Título e subtítulo  | 150 ms  | `--text-swap-*`                                |
| HUD troca de canto  | 220 ms  | `--dropdown-ease`                              |
| Seletor de modo     | 120 ms  | `--tabs-ease`                                  |
| Botão pressionado   | 160 ms  | `scale(0.97)`, como no app                     |

## 11. Texto

Os componentes escrevem em inglês com `t('…')`; o português vem de `pt-BR.json`. Tom do Mexerica:
frases curtas, na primeira pessoa quando é o Skyberga falando, sem jargão. “Jev” só aparece nas
Configurações e na dica do chip.

| Inglês (chave)                                                  | Português                                                 |
| --------------------------------------------------------------- | --------------------------------------------------------- |
| Show me                                                         | Mostre-me                                                 |
| Act                                                             | Agir                                                      |
| Stop                                                            | Parar                                                     |
| Resume                                                          | Retomar                                                   |
| End session                                                     | Encerrar sessão                                           |
| Ready to help                                                   | Pronto para ajudar                                        |
| Pointing                                                        | Apontando                                                 |
| Looking at the screen                                           | Olhando a tela                                            |
| Showing where to click                                          | Mostrando onde clicar                                     |
| Acting in {app}                                                 | Agindo no {app}                                           |
| Waiting for your approval                                       | Aguardando a sua aprovação                                |
| Nothing happens without your yes.                               | Nada acontece sem o seu sim.                              |
| Paused by you                                                   | Pausado por você                                          |
| You are in control                                              | O controle é seu                                          |
| Session ended                                                   | Sessão encerrada                                          |
| Approve once                                                    | Aprovar uma vez                                           |
| Decline                                                         | Recusar                                                   |
| Expires in {n} s                                                | Expira em {n} s                                           |
| Card in focus. Enter approves, Esc declines.                    | Cartão em foco. Enter aprova, Esc recusa.                 |
| Without focus, Enter does not approve.                          | Sem foco, Enter não aprova.                               |
| Esc twice pauses. Stop ends it.                                 | Esc duas vezes pausa. Parar encerra.                      |
| This Mac is already in use                                      | Este Mac já está em uso                                   |
| I do not act in this app                                        | Não ajo neste app                                         |
| Your own key is not responding                                  | Chave própria sem resposta                                |
| I did not switch to Mexerica Cloud: that choice is yours alone. | Não troquei para o Mexerica Cloud: essa escolha é só sua. |
| Password field in focus                                         | Campo de senha em foco                                    |
| Check before sending                                            | Confira antes de enviar                                   |
| Send with the crop                                              | Enviar com o recorte                                      |
| Text only                                                       | Só o texto                                                |
| Discard                                                         | Descartar                                                 |
| Protected · nothing here is captured                            | Protegido · nada daqui é capturado                        |
| Mexerica Cloud                                                  | Mexerica Cloud                                            |
| Own key                                                         | Chave própria                                             |
| Only on this Mac                                                | Só neste Mac                                              |
| No silent switching.                                            | Sem troca silenciosa.                                     |
| Hold to talk                                                    | Segure para falar                                         |

## 12. Componentes previstos (Onda B)

Tudo em `apps/desktop/src/mexerica/skyberga/`:

| Arquivo                                     | Papel                                                                             |
| ------------------------------------------- | --------------------------------------------------------------------------------- |
| `hud-view.ts`                               | `SessionSnapshot` → o que o HUD mostra. Função pura, com teste para cada fixture. |
| `SkybergaHud.tsx`                           | O painel: cabeçalho, linha de estado, miolo, composer.                            |
| `ApprovalCard.tsx`                          | O cartão de 20 s e a regra de foco, com teste de teclado.                         |
| `HudNotice.tsx`                             | Pausa, erros e política.                                                          |
| `HudComposer.tsx`                           | Campo, seletor de modo, origem, microfone, enviar.                                |
| `PointingConfirm.tsx`, `PointingChip.tsx`   | Popup de conferência e chip do composer.                                          |
| `SkybergaSettings.tsx`                      | A seção de Configurações.                                                         |
| `ShortcutRecorder.tsx`, `shortcut-rules.ts` | Gravador e regras de recusa (função pura, testada).                               |
| `ProtectedApps.tsx`, `JevSource.tsx`        | Blocos das Configurações.                                                         |

O renderer só lê snapshots e manda `SessionCommand`. Ele nunca recebe a chave da TypeSafe, nunca
fala com o driver e nunca decide se uma ação pode acontecer.

## 13. Pendências para o Spike e para os contratos

**Para os contratos (Astra):**

1. `SessionSnapshot.activity` estruturado: app, verbo, rótulo redigido do alvo, passo N de M,
   lista curta de passos.
2. `pauseReason` como enumeração: `mouse`, `keyboard`, `escape`, `pointing`, `secureInput`,
   `tapLost`, `tunnelLost`, `approvalDeclined`, `approvalExpired`.
3. Erros com código estável e dados para o texto: `busy_session` (conversa, Bot, desde quando),
   `busy_human`, `policy_denied` (app, obrigatório ou da pessoa), `jev_unavailable` (origem,
   código, hora), `jev_budget`, `comm_error`.
4. `ApprovalChallenge` com o que o cartão mostra: verbo, app, título da janela, papel e rótulo
   redigidos do alvo, resumo **completo** dos argumentos, `expiresAt` no relógio do processo
   principal.
5. `OverlayTarget.kind`: `show`, `preclick`, `awaiting`, `pointed`, `offscreen`; mais o texto do
   rótulo e o número do passo.
6. `PointingSelection`: `cardBounds`, áreas com escudo, quantidade e tipos de trechos redigidos,
   nome do destinatário.
7. `DecisionConfig`: origem, consentimento, se há chave salva (só o fato, nunca um pedaço dela),
   gasto e teto do Cloud, resultado do último teste.
8. Comandos de foco do painel: pedir foco (com destino `approval` ou `composer`) e devolver foco.
9. O resumo de `stopped`: mostrados, feitos, aprovados, cancelados, incertos.

**Para o Spike (Sol):**

1. `type: 'panel'` com `focusable` alternando: vira janela-chave sem ativar o app? O clique em
   botão funciona com `focusable: false`? (0.3)
2. `⌃⇧` só com modificadores, pelo `CGEventTap`: dá para detectar a combinação exata e a espera de
   150 ms sem pedir Monitoramento de Entrada? (0.2)
3. Dá para obter os **limites** de um campo de senha só com papel e moldura, sem ler mais nada? Se
   não, o escudo cobre a janela. (0.2)
4. O HUD e o overlay ficam fora das capturas do `cua-driver` e do recorte?
5. O `cursor-overlay` do driver aceita este desenho (sanduíche de três traços, rótulo, volta de
   450 ms)? Se não, vale o `NSPanel` próprio. (0.1)
6. O aviso nativo de acessibilidade funciona a partir de um painel que não é a janela-chave?
7. A carência do Retomar (ponteiro sai do HUD ou 600 ms) cabe no `InputGuard` sem abrir brecha?

**Fora da v1:** cobrir mais trechos à mão no recorte; voz em tempo real; overlay no Windows e no
Linux.

## 14. O que mudou com os contratos v1 (Onda B)

Os contratos congelados em `packages/skyberga/src/` valem sobre o texto acima onde os dois
divergem. Os componentes seguem os contratos:

- **Sem sequência de passos.** `acting` diz a fase (`preparing`, `dispatching`, `verifying`) e o
  verbo. Não há “Passo N de M” nem lista de passos na v1.
- **Cartão de aprovação.** Mostra app, título redigido, alvo e o `redactedSummary` que vem do
  processo principal. Argumentos brutos, hashes e identificadores do tíquete nunca são desenhados.
- **`409` de outra sessão.** Chega como resposta ao `start` (`busy_session`), sem snapshot e sem a
  identidade da outra conversa. O aviso não tem “Ir para a conversa”.
- **Chave própria.** O renderer só sabe se há uma chave salva. Gasto e diagnóstico chegam pelas
  Configurações, por `SkybergaSettingsBridge`.
- **Foco.** Não há comando de foco no `SessionCommand`. O Electron chama `handle.focus()` do
  painel, que pousa no cartão de aprovação ou no composer.
- **Fim da sessão.** O resumo conta à parte o que pode ter ficado pela metade (`uncertain`).
- **Recorte.** A prévia mostra o destinatário, a contagem de trechos cobertos e os 60 s de vida.
  Sem a imagem carregada na tela, **Enviar com o recorte** fica desligado.
- **Pausa no IPC v2.** Só `paused_human` tem `canResume`. **Retomar** fica desligado até o
  processo principal publicar `canResume: true`. A sessão continua pausada até o clique explícito.
  O processo principal confere novamente o sinal de entrada, a conexão e a limpeza antes de retomar.
- **Texto.** Os componentes usam `sky('…')`, com o catálogo em `copy.hud.ts` e
  `copy.settings.ts` (inglês como chave, português ao lado). As chaves passam para
  `i18n/locales/*.json` e `t('…')` na Onda C, quando os nove idiomas tiverem o texto.

## 15. Correções da Onda B.1

Seis falhas de comportamento achadas na revisão do Astra. Cada uma tem teste de regressão.

- **Chave própria fora do renderer.** `SkybergaSettingsBridge.saveKey(key)` saiu. No lugar,
  `openKeyPrompt()` pede a janela nativa do processo principal e devolve
  `{ saved, settings }`. Nenhum componente coleta, guarda ou desenha a chave. O protótipo
  `04-settings-panel.html` não mostra mais um sufixo de chave.
- **Resposta atrasada não troca a sessão.** `session-tracker.ts` pesa cada resposta pelo momento
  em que foi pedida, não pelo momento em que chegou:
  - o que o processo principal empurra (`onSnapshot`) é sempre a palavra mais nova;
  - a leitura inicial e a resposta do `start` só trazem uma sessão se nada mais novo chegou depois
    do pedido;
  - a resposta de um comando com `sessionId` só atualiza aquela sessão, e só enquanto ela é a que
    está na tela;
  - uma recusa só aparece se o painel ainda está na sessão e na geração em que o comando saiu.
- **Confirmação do Agir.** A pergunta vale para uma sessão, uma geração e a permissão ligada. Se
  qualquer uma muda, ou o modo trava, ela é cancelada de vez: não volta sozinha se a permissão
  voltar.
- **Recorte.** Os 60 s contam no cartão que guarda o recorte, com o chip aberto ou fechado. Ao
  fim, o host é avisado uma vez (`onExpire`) e o chip passa a dizer “Recorte expirado”, sem
  **Conferir**. A imagem “vista” vale só para aquele endereço (`previewSrc`) daquela seleção: outro
  endereço começa não visto, e um que falha mostra “Não consegui mostrar o recorte. O que você não
  vê não é enviado.”
- **Microfone.** Todo `onStart` recebe exatamente um `onStop`. Soltar guarda a gravação se o toque
  durou 250 ms ou mais. Qualquer outra coisa que encerre o toque descarta (`onStop(false)`): foco
  saindo do botão, janela sem foco, painel escondido, ponteiro cancelado ou capturado por outro,
  voz desligada, painel fechado.
- **Teste de conexão só com consentimento.** Salvar a chave e testar são passos separados. Sem
  consentimento, o botão fica desligado e `testWithConsent` responde `consent_required` sem chamar
  nenhuma origem. O processo principal precisa recusar do mesmo jeito.

**Para a Onda C:** o processo principal implementa `openKeyPrompt` com janela própria (não um
`<input>` em página do renderer) e recusa `testConnection` sem consentimento.

## 16. Onda C: a UI sobre o preload real (IPC v2)

Os componentes não mudaram de desenho. O que entrou é a ligação com `window.mexericaSkyberga`
e o comportamento quando ela falta.

### 16.1 Sem a API, nada é inventado

- `resolveSkybergaPreloadApi()` devolve a API inteira e conferida, ou `null`. Faltando qualquer
  parte (sessão, configurações, prévia do recorte, pedido de foco), é `null`.
- Com `null`, o painel e as Configurações mostram um aviso só: “O Skyberga não está disponível
  aqui. Esta janela não está ligada ao Mexerica neste Mac. Nada está em execução.” Sem sessão, sem
  chaves, sem lista de apps. Os substitutos em memória (`memory-bridge`, `memory-settings`) ficam
  só em testes e demos; nenhum arquivo de produção os importa.
- Tudo o que o processo principal responde é lido de novo no renderer: snapshot, resposta de
  comando, configurações, resultado de teste e app escolhido (limites na seção 17).

### 16.2 `SkybergaHudApp`

- **Largura.** Na janela própria, o painel e o cartão do recorte ocupam a largura da janela (até
  444 pt), com uma borda só. Fora dela o painel segue com 392 pt. Nada tem largura mínima maior que
  a janela; se faltar altura, o conteúdo rola por dentro.
- **Tamanho.** `onContentSize` informa largura e altura em pontos sempre que o conteúdo muda. A
  janela precisa seguir esse tamanho: o cartão de aprovação e os avisos não cabem em 190 pt.
- **Foco.** `onFocusRequest` traz o destino que o processo principal escolheu, e só ele recebe o
  teclado (seção 17).
- **Retomar.** Só o `canResume` do snapshot liga o botão. Nada retoma sozinho.
- **Tentar de novo.** Sem sessão, pede `start`. Com a sessão em erro, manda `resume`; quem decide é
  o processo principal.
- **Agir.** Fica desligado até as Configurações responderem que o modo é permitido. Não saber não
  é permissão.
- **Tema.** `theme="system"` (padrão) segue o macOS e aplica `html.light`. `inherit` não toca no
  documento, para quando o painel é montado dentro do app.

### 16.3 Recorte

- A prévia é pedida uma vez por seleção, pelo `cropPreviewRef`. Só é desenhada se for um dos três
  endereços da seção 17. `http:`, `https:`, `file:`, `javascript:`, SVG e qualquer outra coisa são
  recusados no adaptador e de novo no painel.
- Recusada ou sem resposta: “Não consegui mostrar o recorte. O que você não vê não é enviado.”
  **Enviar com o recorte** fica desligado; **Só o texto** continua valendo.
- A prévia é largada no mesmo instante em que a seleção muda, os 60 s acabam, o recorte é
  descartado ou o painel fecha. Se for `blob:`, é revogada ali. Uma resposta que chega depois disso
  é revogada na chegada e nunca desenhada.
- **Enviar com o recorte** manda `confirmPointingCrop` com `confirmed: true`. Com pergunta, o texto
  só segue se o processo principal aceitar, e vai na mesma mensagem que o recorte. Sem pergunta,
  o painel indica `cropOnly: true`: após o envio ao armazenamento ser confirmado, o recorte entra
  na fila sem esperar por texto. Uma pergunta enviada depois é outra mensagem. Se o recorte for
  recusado, o painel diz “O recorte não foi enviado” e só menciona a pergunta se ela voltar à caixa.
- **Só o texto** e **Descartar** mandam `confirmed: false`.

### 16.4 Voz

- O host entrega o hook de ditado que o chat já usa (`useVoiceDictation`). Segurar o microfone é
  uma tomada; soltar com a gravação aberta guarda, e o texto **só preenche a caixa**.
- Soltar antes de o microfone abrir cancela a tomada, para ele não abrir depois sem ninguém
  segurando.
- Troca de sessão, de geração ou de estado, perda de foco e fechamento do painel encerram a
  tomada uma vez e descartam. Uma nova revisão do mesmo estado não interrompe.

### 16.5 `SkybergaSettingsApp`

- Enquanto carrega: esqueleto, sem nada para ler ou apertar. Falhou: “Não consegui carregar estes
  ajustes. Nada foi alterado.” + **Tentar de novo**. Resposta em formato desconhecido conta como
  falha.
- **Sempre protegidos** é a lista que o processo principal mandou. Lista vazia vira aviso: “A lista
  de apps sempre protegidos não chegou do Mexerica. Feche as Configurações e abra de novo.”
- **Em uso agora**, acima da escolha da origem:

  | Situação                          | Linha                                                                                                                   |
  | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
  | Origem escolhida respondendo      | “Em uso agora: Mexerica Cloud” (ou “Chave própria”), em `status.success`.                                               |
  | Sem consentimento                 | “Em uso agora: só este Mac” + “O Jev fica desligado até você permitir o envio de rótulos da tela…”                      |
  | Chave própria sem chave           | “Em uso agora: só este Mac” + “Você escolheu Chave própria, mas não há chave salva. Mexerica Cloud não entra no lugar.” |
  | Origem sem resposta, teto, recusa | “Em uso agora: só este Mac” + o motivo + “… não entra no lugar.”, em `status.danger`.                                   |

- Mexerica Cloud sem o gasto do mês: “Não consegui ler o gasto deste mês.”, no lugar da barra.
- Teste de conexão sem consentimento é barrado em três lugares: botão, `testWithConsent` e o
  adaptador, que só deixa a chamada passar depois de o processo principal dizer que há
  consentimento.

### 16.6 O que a janela do painel precisa (para o Sol e o Astra)

1. Seguir `onContentSize`. Hoje a janela nasce com 420 × 190 pt e `resizable: false`.
2. Ser transparente, ou ter o fundo do tema: o painel tem cantos de 18 pt e sombra própria.
3. Canal para o texto do composer (`onSend`), para fechar (`onClose`) e para abrir as Configurações
   (`onOpenSettings`). A API do preload não tem esses três; o `SkybergaHudApp` os recebe por props.
4. `getCropPreviewSrc` devolvendo `skyberga-crop://preview/<64 hex>`, como o preload já faz.

## 17. Onda C.1: correções sobre o preload real

Oito bloqueios da revisão do Astra, mais um ajuste de contraste. O desenho não mudou.

### 17.1 Endereço da prévia do recorte

Só três formas são desenhadas. Qualquer outra é tratada como prévia que falhou.

| Forma                                 | Regra                                                                                                 |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `skyberga-crop://preview/<64 hex>`    | Exatamente isso: host `preview`, 64 dígitos hexadecimais minúsculos, sem caminho extra, query ou `#`. |
| `data:image/png\|jpeg\|webp;base64,…` | Só pixels. SVG não entra.                                                                             |
| `blob:<origem>/<uuid>`                | A origem precisa ser igual à da página, inteira, e ser `http(s)`. Depois dela, um UUID e mais nada.   |

- Página sem origem web própria (`null`, `file://`) não aceita nenhum `blob:`. `blob:null/…` e
  `blob:file://…` são sempre recusados.
- Só `blob:` é revogado ao largar a prévia; os outros dois não seguram memória.

### 17.2 Foco: o destino é do processo principal

- O pedido de foco chega com `composer` ou `approval`. Pedido sem destino, ou com outro valor, é
  descartado no adaptador e de novo no painel.
- `approval` pousa no cartão de aprovação. Sem cartão na tela, não faz nada: o composer **não**
  recebe o foco no lugar.
- `composer` pousa no composer, mesmo com um cartão de aprovação na tela. Com um recorte em
  conferência, pousa na pergunta do recorte, que é onde se escreve naquele momento.
- Todo pedido `approval` reinicia os 250 ms, mesmo com o cartão já em foco ou com o foco num botão
  dele. O `Enter` que veio junto com o pedido nunca aprova. Continuam valendo: tecla presa
  (`repeat`) e composição de texto (IME) nunca aprovam.

### 17.3 Prévia e seleção

- Cada leitura, cada endereço e cada descarte pertence a uma seleção (`selectionId` +
  `cropPreviewRef`). Descartar a seleção A não toca na prévia de B.
- **Descartar** tira o cartão da tela no clique, sem esperar o processo principal, e a leitura
  ainda pendente deixa de valer: se chegar depois, é revogada e nunca desenhada.
- A resposta atrasada de A (da prévia ou do comando) não troca nem apaga a prévia de B.
- Um recorte é respondido uma vez: clique repetido em **Enviar com o recorte** manda um comando só.

### 17.4 Agir durante a releitura das Configurações

- Todo pedido de foco relê as Configurações. No instante em que a leitura começa, **Agir** desliga
  e a pergunta de primeira vez, se estiver aberta, é cancelada.
- Só volta a ligar com a resposta da leitura em curso dizendo `allowAct: true`. Resposta de leitura
  antiga, falha ou `false` deixam desligado.

### 17.5 Configurações: os mesmos limites do processo principal

O renderer confere com os limites de `settings-wire.ts`, nem mais largos nem mais estreitos:

- App: `bundleId` no formato de identificador, até 255 caracteres; nome não vazio (sem contar
  espaços), até 160. Listas com até 100 apps.
- Atalho: até 5 teclas minúsculas ligadas por `+`, até 48 caracteres.
- Gasto: `null` ou centavos inteiros não negativos e moeda de três letras maiúsculas.
- Teste: tempo finito e não negativo, **sem arredondar** (a tela arredonda só ao mostrar); modelo
  ausente ou `jev-1.14.0`; código HTTP inteiro de 100 a 599.
- Campo desconhecido em qualquer nível recusa a resposta inteira. Assim nenhum pedaço de chave
  entra de carona.

### 17.6 Consentimento no adaptador

- Pedir para retirar o consentimento vale no clique: o teste de conexão é barrado antes de o
  processo principal responder.
- Resposta ilegível ou falha de transporte em `load`, `update` ou `openKeyPrompt` apaga o
  consentimento guardado.
- Só uma resposta válida ao pedido mais recente, dizendo que há consentimento, libera de novo.
  Resposta a pedido mais antigo que a retirada não conta.
- Teste que estava em curso quando o consentimento foi retirado volta como `consent_required`.

### 17.7 Tecla dentro do botão cheio

- A tecla (`⌘↵`, `↵`) dentro do botão primário usa a cor do texto do próprio botão, na letra e na
  borda. Antes ela ficava com a cor terciária sobre o laranja (1,3:1 no claro e 1,1:1 no escuro).
- Claro: Creme `#FFF8EE` sobre `#B4530A`, 4,8:1. Escuro: `#171A1D` sobre `#F58A1F`, 7,1:1.
- Com o botão desligado, a tecla acompanha o texto apagado do botão.

## 18. Apontar e Pedir 1.1: vários alvos, área e resposta com ações

Tudo aqui é opcional. Sem `pins`, `dragRegion` e `pointReply` no snapshot, apontar para um alvo
fica exatamente como era. Sem `point` no preload, os alvos e a resposta aparecem sem nada para
apertar.

### 18.1 Alvos fixados

- **Onde.** Dentro do cartão do recorte, acima da prévia, quando há recorte em conferência. Sem
  cartão (por exemplo, ainda apontando), num bloco próprio acima do painel.
- **Chip.** Disco `#1` a `#5` em `action.primary` com texto `text.inverse`, o rótulo em negrito,
  “· app” em `text.secondary` e um `×` de 24 pt. A ordem é a numeração do processo principal;
  buracos na numeração ficam como estão.
- **Área.** Alvo `region` sempre se chama “Área selecionada”, qualquer que seja o rótulo recebido.
- **Miniatura.** Alvo com `cropRef` mostra o recorte em 24 pt, com as mesmas regras da prévia
  grande: só os três endereços da seção 17, só nos 60 s desde `capturedAt`, largada (e o `blob:`
  revogado) quando o alvo sai. Miniatura que falha simplesmente não aparece.
- **Contagem.** “2 de 5” ao lado do título; para leitor de tela, “2 de 5 alvos fixados”.
- **Tirar e limpar.** `×` manda `removePin`; **Limpar** manda `clearPins`. O chip só some quando o
  próximo snapshot vier sem ele: o renderer não finge o resultado.
- **Erro.** `pin_not_found`: “Esse alvo já não estava mais fixado.” Qualquer outra recusa: “Não
  consegui mudar os alvos fixados. Nada foi alterado.” Some quando chega uma lista nova.

### 18.2 Dica, limite e arrasto

| Situação                          | Linha                                                                     |
| --------------------------------- | ------------------------------------------------------------------------- |
| Apontando ou conferindo, até 4    | “Shift+clique fixa mais alvos • arraste para recortar uma área”           |
| 5 alvos                           | “Este é o limite de 5 alvos. Tire um para fixar outro.” (`role="status"`) |
| `dragRegion` presente (apontando) | “Arrastando uma área · 96 × 72 pt”, com quadrado tracejado em Laranja     |

- O arrasto só aparece no estado `pointing`. Sem alvos e sem arrasto, o bloco não é desenhado.

### 18.3 Resposta com ações

- Cartão “Resposta do Skyberga”, acima do painel, com o texto em caixa rebaixada (até 168 pt,
  depois rola). O texto é sempre texto: nada nele vira marcação.
- Três botões: **Copiar** e **Colar no app** (secundários), **Abrir na conversa** (discreto).
- O renderer manda só `replyId` e a ação. O texto e o destino ficam com o processo principal.
- Uma ação por vez. “Copiado” e “Colado” aparecem só depois de o processo principal responder
  `ok: true`, por 2 s, e são anunciados a leitor de tela.
- Resposta nova (outro `id`) começa limpa; sem `pointReply`, o cartão some.

### 18.4 Colar bloqueado

**Colar no app** só fica ligado com `canPasteToTarget: true`. Bloqueado, o botão fica desligado e o
motivo vem escrito abaixo, ligado ao botão por `aria-describedby`:

| Código               | Texto                                            |
| -------------------- | ------------------------------------------------ |
| `target_protected`   | “Não colo aqui: este app é protegido.”           |
| `window_changed`     | “Não colo: a janela mudou desde a sua pergunta.” |
| `sensitive_input`    | “Não colo: um campo de senha está em foco.”      |
| `target_unavailable` | “Não colo: o lugar de destino não está mais lá.” |
| `paste_not_allowed`  | “Não colo: colar não é permitido neste lugar.”   |

- Bloqueio que já veio com a resposta: texto quieto, sem alerta. Sem código, vale
  `paste_not_allowed`.
- Bloqueio devolvido no clique: o mesmo texto + “Nada foi colado.”, como alerta, e o botão fica
  desligado para aquela resposta. Nunca aparece “Colado”.
- Outras falhas: “Esta já não é a resposta atual. Nada foi feito.” (`stale_generation`,
  `stale_reply`), “O Mexerica não permite isto aqui. Nada foi feito.” (`policy_denied`), “Não
  consegui falar com o Mexerica. Nada foi feito.” (`comm_error` ou resposta que não confere).

### 18.5 Adaptador

- `point` é opcional em `window.mexericaSkyberga`. Faltando, ou vindo pela metade, o painel segue
  como 1.0.
- Comando de alvo só sai num dos quatro formatos fechados (`addAxPin`, `addRegionPin`, `removePin`,
  `clearPins`); a resposta é conferida com `isPointPinResult`.
- Ação sobre a resposta só sai como `replyId` + ação. A resposta do processo principal só vale se
  repetir o mesmo pedido (sessão, geração, `replyId`, ação); senão conta como `comm_error`.
- Snapshot com mais de 5 alvos, índice repetido ou campo a mais é recusado inteiro.

### 18.6 Para o Sol e o Astra

1. Expor `point: { pins, reply }` no preload, sobre `skyberga:v2:point:pins` e
   `skyberga:v2:point:reply`. O preload atual ainda não tem.
2. Empurrar um snapshot novo a cada mudança de alvos: a UI não usa o snapshot devolvido pelo
   comando.
3. `Shift+clique` e o arrasto são do overlay nativo; o painel só mostra o resultado.

## 19. 1.1.1: três correções antes da integração

### 19.1 Uma decisão por recorte

- **Enviar com o recorte**, **Só o texto** e **Descartar** dividem a mesma trava, por seleção: o
  processo principal recebe um `confirmPointingCrop` por recorte, o do primeiro clique.
- Nos três casos o cartão sai da tela e a prévia é largada no clique, sem esperar a resposta.
- Cada recorte fica fechado pelo próprio nome. Fechar B nunca reabre A, e fechar A nunca reabre B.
- A resposta atrasada sobre A não mexe em B: nem no cartão, nem na prévia, nem no que a pessoa
  está escrevendo.
  - Se o envio de A deu certo, a pergunta de A segue para a conversa.
  - Se foi recusado e a pessoa já passou para outro recorte, a pergunta de A não volta para a
    caixa. O aviso diz só “O recorte não foi enviado.”, e só quando não há recorte na tela.
- “Sua pergunta está na caixa abaixo.” só aparece enquanto a caixa tem exatamente aquela pergunta.
  Se a caixa já tinha outro texto, ou a pessoa mudou o que estava lá, fica só “O recorte não foi
  enviado.”

### 19.2 Consentimento no adaptador

- Toda retirada de consentimento conta numa geração que só cresce: pedido de retirada, “não” do
  processo principal, resposta ilegível ou falha de transporte.
- `testConnection` guarda a geração ao sair. Se ela mudou até a resposta chegar, o resultado é
  `consent_required`, mesmo que o consentimento tenha sido dado de novo no meio.
- Só a resposta ao pedido de configurações mais recente devolve o consentimento. Com um pedido
  mais novo ainda em curso, um “sim” antigo não vale; um “não” antigo desliga na hora.

### 19.3 StrictMode

- O Desktop roda em `React.StrictMode`, que monta, desmonta e monta de novo cada efeito.
- `PointReplyCard` marcava “montado” só uma vez; depois do ensaio ficava surdo e **Copiar**,
  **Colar no app** e **Abrir na conversa** nunca terminavam. Agora marca a cada montagem.
- Os outros hooks do Skyberga foram conferidos e não têm o mesmo padrão. Há testes em StrictMode
  para o painel, o cartão de resposta e as Configurações.

## 20. Skyberga 1.2: três modos, evidência da ação e OpenRouter

Lê o contrato congelado `packages/skyberga/src/v1.2.ts`. Todo o módulo importa dele; nada das
seções anteriores mudou de regra.

### 20.1 Seletor de três modos

- **Mostre-me** (`show`), **Segundo plano** (`background`) e **Agir** (`act`), nessa
  ordem, num só grupo de rádio. A sessão abre em Agir com `allowAct` ligado e em Mostre-me sem ele.
- O seletor tem linha própria no composer, da largura do painel, e os nomes nunca quebram nem
  são cortados. Cabe de 320 a 480 pt.
- Embaixo dele, uma linha diz o que o modo escolhido faz:
  - Mostre-me: “Aponta o próximo passo. Quem faz é você.”
  - Segundo plano: “Age na janela escolhida sem mexer no seu mouse.”
  - Agir: “Move o mouse e digita por você.”
- Mostre-me aceso é contorno suave; os dois modos que agem acesos são Laranja cheio. O modo
  também está escrito, nunca só na cor.
- Na segunda linha do composer ficam a origem do Jev, o microfone e o envio.

### 20.2 Quem pode ligar um modo que age

- Segundo plano e Agir pedem `allowAct === true` (`allowsSessionMode`). Sem isso os dois ficam
  desligados e dizem “Ative em Configurações › Skyberga”. Mostre-me nunca é tirado.
- Enquanto as configurações são lidas de novo, os dois ficam desligados até o processo principal
  responder `true` no pedido mais recente (o mesmo cuidado do B6).
- Cada modo que age faz a própria pergunta na primeira vez, por janela. O “sim” de um nunca vale
  para o outro, e ir de Agir para Segundo plano (ou o contrário) também pergunta.
- A pergunta vale só onde foi feita: mesma sessão, mesma geração, mesmo modo pedido e mesmo modo
  de partida (`hasExecutionGrant`). Se qualquer um muda, ou `allowAct` cai, ela é cancelada e
  não volta. O aceite é conferido de novo no clique.
- Voltar para Mostre-me nunca pergunta e derruba uma pergunta aberta.
- No Segundo plano o painel diz “Agindo em segundo plano no {app}” e “Seu mouse e seu teclado
  continuam com você. Esc duas vezes pausa. Parar encerra.”
- O cartão de aprovação ganha a linha **Modo**, com o nome e o que o modo faz.

### 20.3 Evidência depois da ação

- O painel só desenha frases dos códigos fechados `OBSERVED_SUMMARIES` e `ACTION_VIAS`. Nenhum
  texto lido do app aparece ali. Um valor fora dos códigos vira “Não consegui confirmar o
  resultado.” e um meio fora dos códigos não é dito.
- Em Mostre-me nada é feito, então nada é relatado.
- “Conferido” só aparece com `verified === true`:
  - `verified: true` com resultado: “Conferido: {o que mudou}.” (`role="status"`, verde).
  - `no_change`: “Nada mudou depois da ação.”
  - `unconfirmed` ou `verified: false` sem resultado: “Não consegui confirmar o resultado.”
  - resultado sem `verified: true`: “Sem confirmação: {o que mudou}.”
  - Os três últimos são `role="alert"`, em caixa de aviso, com “Confira no app antes de
    continuar.”
  - `no_change` e `unconfirmed` são lidos antes de `verified`: se vierem com um “sim”, não é um
    “sim”.
- O que mudou: o foco mudou de lugar, o valor mudou, a seleção mudou, o estado mudou, a janela
  mudou, o conteúdo mudou.
- O meio é dito numa segunda linha, e só quando o modo permite aquele meio (`allowsActionVia`):
  - `ax-press`: “Acionei o controle direto, sem o mouse.”
  - `ax-focus`, `ax-insert`, `ax-value`, `ax-confirm`: frases iguais para foco, texto, valor e
    confirmação.
  - `pid-events`: cliques, teclas ou rolagem só para aquele app, sem o mouse da pessoa.
  - `hid-events`: “Usei o mouse e o teclado deste Mac.”
  - `paste-protected`: “Colei no app.”
- Com o meio dito e o resultado ainda por vir, só o meio aparece, sem “Conferido”.
- As frases dos meios são a minha leitura dos códigos. O Sol deve conferir se descrevem o que o
  Swift faz em cada um.

### 20.4 Segundo plano não cola

- No cartão de resposta, **Colar no app** fica desligado em Segundo plano, com o motivo: “No
  Segundo plano eu não colo no app. Copie, ou mude para Agir.”
- O pedido `paste_to_target` não sai da página nesse modo, nem que o botão seja forçado.
- **Copiar** e **Abrir na conversa** continuam iguais. Em Mostre-me e Agir nada mudou.

### 20.5 Três origens do Jev

- **Mexerica Cloud** (`cloud`), **Sua chave TypeSafe** (`byok`, modelo `jev-1.14.0`) e
  **OpenRouter** (`openrouter`, modelo `typesafe/jev-1.14`).
- A origem é uma das três, só por escolha da pessoa. O aviso “Sem troca silenciosa” fica sempre
  na tela e agora diz “outra origem”.
- **Em uso agora** aparece só na opção escolhida, e só quando ela está mesmo decidindo. Se a
  escolhida não pode ser usada, a marca vira **Escolhida, fora de uso**, a linha de cima diz “Em
  uso agora: só este Mac” e o motivo termina com “Nenhuma outra origem entra no lugar.”
- Cada origem própria tem a sua chave. A chave de uma nunca vale para a outra.
- `openrouterKeySaved` ausente conta como chave não salva (`hasJevKey`). O botão **Adicionar
  chave** continua lá.
- A caixa da chave mostra o nome, o modelo da origem e se as Chaves do macOS a guardam. Não há
  campo para digitar: a página pede `openKeyPrompt('openrouter')`, e `openKeyPrompt()` sem nada
  para a TypeSafe, como antes.
- O teste de conexão chama só a origem escolhida, só com consentimento, e mostra o modelo que
  respondeu. O resultado some quando a origem, a chave ou o consentimento mudam, e não volta ao
  escolher a mesma origem de novo.
- O consentimento vale para as três origens. O interruptor de Configurações passou a se chamar
  **Permitir os modos que agem**.

### 20.6 Adaptador

- Snapshots: lidos com o guarda do 1.2. Segundo plano com `hid-events` ou `paste-protected`,
  Mostre-me com evidência, “sim” com `no_change` ou `unconfirmed` e qualquer campo a mais são
  recusados inteiros.
- `setMode` só sai com um dos três nomes.
- Configurações: os nove campos de sempre, mais `openrouterKeySaved` opcional e booleano. O
  modelo da decisão só passa se for o da própria origem.
- `openKeyPrompt`: aceita nada, `'byok'` ou `'openrouter'`. Qualquer outra coisa é recusada na
  página e o processo principal não é chamado.
- `testConnection`: origem desconhecida não sai. Uma resposta “ok” com o modelo de outra origem
  é uma troca que ninguém pediu e vira “Sem resposta”.
- A geração de retirada de consentimento do 19.2 vale igual para as três origens.

### 20.7 Integração no Desktop

- `bridge.ts` contém os tipos 1.2 compartilhados pela UI, pelo preload e por `settings-wire.ts`.
  O Main mantém cada chave em uma conta própria do Keychain. O prompt sem argumento usa
  TypeSafe. Para OpenRouter o preload envia `openKeyPrompt('openrouter')`.
- Escolher um modo que age liga na hora, sem pergunta. O Main guarda a última escolha.
- O processo principal continua sendo quem decide: a página só evita o pedido. Ele precisa
  recusar `setMode` sem `allowAct`, `paste_to_target` em Segundo plano e teste sem consentimento.

## 21. Skyberga 1.3: Gemini Decisions, OpenAI Decisions e a chave já salva no Mexerica

Lê o contrato congelado `packages/skyberga/src/v1.3.ts`. Todo o módulo importa dele. Os três
modos, a evidência, o recorte, o foco e a aprovação das seções anteriores não mudaram.

### 21.1 Cinco origens

- Na ordem do contrato, num só grupo de rádio:
  1. **Mexerica Cloud** (`cloud`, `jev-1.14.0`).
  2. **Sua chave TypeSafe** (`byok`, `jev-1.14.0`).
  3. **OpenRouter** (`openrouter`, `typesafe/jev-1.14`).
  4. **Gemini Decisions** (`gemini`, `gemini-decision-2`): “A sua chave do Google AI Studio. Tem
     nível gratuito e responde rápido.”
  5. **OpenAI Decisions** (`openai`, `gpt-6-luna`): “A sua chave da OpenAI Platform. A OpenAI
     cobra de você.”
- A origem é uma das cinco, só por escolha da pessoa. **Em uso agora** aparece só na escolhida,
  e só com chave válida, origem respondendo e consentimento ligado. Senão a marca vira
  **Escolhida, fora de uso**, a linha de cima diz “Em uso agora: só este Mac” e nenhuma outra
  origem acende.
- Cada origem própria tem a sua chave. A chave de uma nunca vale para outra, nem a chave que o
  Mexerica guarda de um provedor vale para o outro.
- A caixa da chave mostra o nome (**Chave Gemini**, **Chave OpenAI**), o modelo e onde a chave
  está. Não há campo de chave na página: ela pede `openKeyPrompt('gemini')` ou
  `openKeyPrompt('openai')` e o processo principal abre a janela dele.
- Gemini e OpenAI não têm limite de gasto do Mexerica: `budget_exhausted` nessas origens é
  recusado no adaptador.

### 21.2 Chave já salva no Mexerica

- Quando o processo principal diz `geminiMexericaKeyAvailable` (ou `openaiMexericaKeyAvailable`)
  e o Skyberga não tem chave própria daquela origem:
  - A opção ganha uma linha, escolhida ou não: “O Mexerica já tem uma chave Gemini salva.”
  - Com a origem escolhida, a caixa da chave oferece **Usar chave já salva no Mexerica**.
- Achar a chave não é usá-la. Até o clique, a origem fica “sem chave” e fora de uso.
- O botão fica desligado sem consentimento, com “Dê a permissão abaixo primeiro.” O adaptador
  também recusa o pedido sem consentimento confirmado, e o processo principal não é chamado.
- Em uso: “Usando a chave já salva no Mexerica.” e o botão **Parar de usar**. Enquanto a chave
  do Mexerica é a pedida, o botão de chave própria some: é uma ou outra, por escolha.
- Retirar o consentimento ou trocar de origem apaga a escolha de reuso. Para voltar a usar a
  chave do Mexerica, a pessoa precisa consentir e escolher o reuso de novo.
- Se a chave do Mexerica some: “A chave salva no Mexerica não está mais lá. Nenhuma outra chave
  é usada no lugar.” A chave própria do Skyberga, se existir, **não** entra sozinha. A saída é
  **Parar de usar**, por clique.
- Com chave própria salva, a do Mexerica nem é oferecida.

### 21.3 Login de assinatura sem API

- Quando o processo principal diz `geminiOAuthOnly` (ou `openaiOAuthOnly`), a opção ganha uma
  linha: “O login de assinatura do Antigravity não inclui a API Decisions.” (Codex, na OpenAI).
- Com a origem escolhida, a caixa da chave repete a linha, com “Adicione uma chave própria, ou
  use o Mexerica Cloud.”, e oferece as duas saídas: **Adicionar chave** (janela do processo
  principal) e **Usar o Mexerica Cloud** (troca a origem, só por esse clique).
- O login nunca é oferecido como chave nem usado como uma.
- O contrato proíbe “tem chave” e “só login” para o mesmo provedor. Configurações que digam os
  dois são recusadas inteiras.

### 21.4 Teste de conexão e consentimento

- O teste chama só a origem escolhida, só com consentimento, e mostra o modelo que respondeu.
  Uma resposta “ok” com o modelo de outra origem vira “Sem resposta”.
- O resultado vale para a origem, a situação da chave e o consentimento em que foi pedido. Se
  qualquer um muda, ele some e não volta ao escolher a mesma origem de novo.
- Uma chave salva pela janela do processo principal (`saved: true`) é outra chave: o resultado
  na tela some e a resposta de um teste ainda a caminho é descartada. Um teste novo nunca recebe
  a resposta do antigo. Janela cancelada não muda a chave, e o resultado fica.
- O consentimento vale para a origem escolhida. Embaixo dele, uma linha diz para quem os rótulos
  vão: “Origem escolhida: Gemini Decisions. Os rótulos vão para o Google.” (o Mexerica Cloud, a
  TypeSafe, o OpenRouter, a OpenAI).

### 21.5 Nome curto no painel

- No rodapé do painel, o chip mostra o nome curto da origem escolhida: **Mexerica Cloud**,
  **TypeSafe**, **OpenRouter**, **Gemini**, **OpenAI**. O nome inteiro fica no `aria-label` e no
  `title` (“Origem do Jev: Gemini Decisions”).
- Cabe de 320 a 480 pt: o chip encolhe com reticências antes de empurrar o microfone e o envio.
- Ícones: nuvem, chave, rota, faísca (Gemini) e órbita (OpenAI). A cor é `text-secondary`, e
  `text-status-danger` quando a origem falha. Sem consentimento o chip diz “Só neste Mac”.
- O chip falha por dois sinais, e um basta: `availability` diferente de `available`, ou um erro
  próprio da origem escolhida na sessão (`gemini_*`, `openai_*`, `byok_unavailable`,
  `cloud_unavailable`, `budget_exhausted`). Erro que qualquer origem pode ter, como a conexão
  com o Mac, não marca a origem.
- Os três modos continuam na linha de cima, sozinhos.

### 21.6 Oito erros novos

- `gemini_missing_key` / `openai_missing_key`: “O Gemini Decisions está sem chave” / “O OpenAI
  Decisions está sem chave”. Botão: **Abrir Configurações**.
- `gemini_invalid_key` / `openai_invalid_key`: “O Google recusou a chave Gemini” / “A OpenAI
  recusou a chave”. Botões: **Testar a chave**, **Abrir Configurações**.
- `gemini_unavailable` / `openai_unavailable`: “… não está respondendo”. Botões: **Tentar de
  novo**, **Abrir Configurações**.
- `gemini_failed` / `openai_failed`: “… não conseguiu decidir”, com “A resposta não veio de uma
  forma em que eu possa confiar, então não usei.” Botões: os mesmos.
- Os oito dizem “Não troquei para outra origem: essa escolha é só sua.” e “Sigo sem o Jev e paro
  se ficar em dúvida.” Nenhum botão troca de origem, e nenhum texto cita outra origem.
- O chip mantém o nome escolhido, marcado como falhando.

### 21.7 Adaptador

- Snapshots: lidos com o guarda do 1.3. Um erro de uma origem só passa com aquela origem.
- Configurações: os campos de sempre, mais os opcionais e booleanos `geminiKeySaved`,
  `openaiKeySaved`, `geminiMexericaKeyAvailable`, `openaiMexericaKeyAvailable`,
  `geminiOAuthOnly`, `openaiOAuthOnly`, `geminiReuseMexericaKey` e `openaiReuseMexericaKey`.
  Qualquer campo a mais (uma chave, um pedaço dela, um token de login) recusa tudo.
- `openKeyPrompt`: aceita nada, `'byok'`, `'openrouter'`, `'gemini'` ou `'openai'`.
- `update` com `…ReuseMexericaKey: true`: só sai com consentimento confirmado pelo processo
  principal. Desligar (`false`) sai sempre.
- A geração de retirada de consentimento do 19.2 vale igual para as cinco origens.

## 22. Skyberga 1.4: Modo Live

Contrato: `packages/skyberga/src/v1.4.ts` (`live.ts`, `live-tools.ts`). O Modo Live manda o
microfone e a tela, ao vivo, para **um** provedor que a pessoa escolheu. Tudo o que é 1.1, 1.2
e 1.3 fica como estava: sem a ponte Live no preload, o painel é o do 1.3, igual no HTML.

### 22.1 Regra de leitura: na dúvida, não está ao vivo e não está desligado

- A ponte (`live-bridge.ts`, `guardLive`) relê tudo antes de qualquer componente ver:
  - snapshot: `isLiveSnapshot`;
  - comando: `isLiveCommand` (um comando fora da lista fechada nunca sai da página);
  - resposta de `startLive`: `isLiveStartReplyFor` (precisa ecoar sessão, geração, provedor,
    credencial e mídias pedidas);
  - resposta dos demais: `isLiveCommandReply`, e da mesma sessão.
- Resposta ilegível, de outra transmissão, ou erro de transporte vira `live_comm_error`. Nunca
  vira “deu certo”.
- Snapshot ilegível (empurrado ou na primeira leitura) deixa o estado **desconhecido**: nada é
  mostrado como ao vivo e nada como desligado. O painel diz “Não consigo ler o estado do Modo
  Live” e oferece **Parar o Live**. Só uma palavra mais nova e legível do processo principal
  desfaz isso; um snapshot velho, mesmo legível, não desfaz.
- Ordem (`live-tracker.ts`): outra sessão, geração maior ou revisão maior. Leitura ou resposta
  atrasada nunca devolve à tela uma transmissão antiga com o microfone ao vivo.
- Meia ponte (`getSnapshot`, `command`, `onSnapshot` incompletos) conta como nenhuma.

### 22.2 Entrada no painel

- Botão **Live** no rodapé do composer, antes do microfone. `aria-pressed` diz se existe uma
  transmissão.
  - Cheio (Laranja) só com algo no ar: `live_listening` ou `live_speaking`.
  - Contornado em âmbar quando a transmissão existe mas nada sai: conectando, pausada ou
    desconhecida.
- **Ligar é um clique só, sem pergunta.** O clique manda `startLive` com a configuração e a permissão
  que as Configurações têm naquele instante. Escolher o que vai ao vivo nas Configurações já dá a
  permissão, que fica lembrada até a pessoa desligar **Permitir o Modo Live**.
  - Com a sessão em Mostre-me, “Permitir os modos que agem” ligado e um provedor que pede ações
    (Gemini Live ou OpenAI Realtime), o clique manda primeiro `setMode` para Agir e, se o main aceitar,
    `startLive` na geração nova. Se o main recusar, o Live não liga.
  - Com a conexão de Voz salva, o clique pede ao main a oferta daquela chamada e a chamada começa
    sozinha. Enquanto isso, “Conferindo a sua conexão de Voz…” e **Cancelar**. A oferta que chega
    depois de cancelar, ou de as Configurações mudarem, é descartada.
  - Sem configuração escolhida: “O Modo Live ainda não está configurado”. Sem a permissão do
    Live: “O Modo Live precisa da sua permissão”. Os dois levam às Configurações.
  - Enquanto as Configurações são lidas, o botão fica desligado (“Lendo as configurações do
    Live…”). Mesmo endurecimento do Agir (17, B6).
- **Desligar é um clique:** o mesmo botão manda `stopLive` e não mexe na sessão.
- Com o Live ligado, o microfone de segurar para falar fica indisponível (“O microfone está
  com o Modo Live”), e uma gravação em curso é descartada.

### 22.3 No ar

Faixa entre o corpo e o composer, com borda Laranja:

- Selo **AO VIVO** e o estado: **Ouvindo** ou **Falando**, com três barras que se movem (mais
  rápido ao falar). Com “Reduzir movimento”, as barras ficam paradas; o texto já diz o estado.
- Origem: “Gemini Live · Mexerica Cloud” ou “OpenAI Realtime · Chave própria”.
- Uma cápsula por mídia que a configuração permite, com o que o snapshot diz agora:
  “Microfone ao vivo” / “Microfone fora do ar”, “Tela ao vivo” / “Tela fora do ar”. Uma mídia
  que a configuração não tem não aparece.
- Ações:
  - **Silenciar microfone** → `muteMic`; **Reativar microfone** → `unmuteMic`. O rótulo vem de
    `micLive`. Esperam a resposta de um comando em curso.
  - **Interromper fala** (só ao falar) → `bargeIn` com `cause: 'manual'`. Nunca espera nada.
  - `Esc` ao falar → `bargeIn` com `cause: 'escape'`. Ignora tecla repetida, composição de
    texto (IME) e o `Esc` que o cartão de aprovação já consumiu.
- **Parar** é um só, no cabeçalho: manda `stopLive` e depois o `stop` da sessão. Enquanto
  existir transmissão, o cabeçalho mostra **Parar** mesmo com a sessão encerrada. `Esc` `Esc`
  continua sendo do processo principal e para tudo.
- Preparando: “Preparando o Live… Nada está sendo enviado ainda.” e **Cancelar**. Em sessões
  com voz, o Live só abre a conexão com o provedor depois de receber a primeira amostra de
  áudio válida no Mac. Essa amostra é descartada localmente; silêncio válido também conta.
  O cabeçalho ocioso diz “Live”, não “Pronto para ajudar”, enquanto prepara ou está pausado.
- **Medidor** (`data-live-meter`), logo abaixo da origem: “01:05 · cerca de US$ 0,12 de US$ 1,00”,
  em números tabulares. Tempo no ar e custo estimado da sessão, vindos do snapshot
  (`liveMs`, `spentMicroUsd`, `capMicroUsd`); sem esses campos, não aparece nada inventado. A
  partir de 80% do teto, o texto fica âmbar (`text-status-warning`) e ganha “Perto do teto”.
  A dica diz “Estimativa. O provedor cobra na sua conta.”
- **Pergunta do teto** (`data-live-notice="cap"`), a partir de 80%: “Permitir mais US$ 1,00” ou
  “Manter o teto”. A barra abre sozinha. Sem resposta, vale o teto. O sim vale um passo, só para a
  sessão no ar, até o teto máximo do app, e não muda o valor em Configurações. Mudar o teto em
  Configurações zera o que foi permitido a mais. O clique só vale depois de 500 ms na tela. No teto,
  o texto cita as duas saídas: permitir mais nesta sessão ou aumentar em Configurações.

### 22.3.1 Fora do painel: barra de menus do Mac

- Enquanto o microfone ou a tela estão **de fato** no ar (`micLive` ou `screenLive`), aparece um
  item na barra de menus: “● AO VIVO 01:05”. Conectando, pausado ou desligado: o item some na
  mesma atualização do snapshot.
- Menu: “Enviando o seu microfone e a sua tela para o Gemini Live” (ou só o microfone, ou só
  a tela), o medidor “01:05 · cerca de US$ 0,12 de US$ 1,00” e **Parar o Live** (`stopLive`).
- Bloquear a tela ou pôr o Mac para dormir manda `stopLive`.
- Textos nos 21 idiomas, em `live-indicator-copy.ts`, pela língua escolhida no app.
- O que vai ao provedor continua sendo só a janela admitida: o próprio Mexerica (app, painel,
  auxiliares e páginas do app no navegador) e os apps protegidos nunca são admitidos (trava
  MEP-1076 em `safety-gate.ts`), e a captura é refeita a cada quadro.

### 22.4 Pausas (`live_paused`)

Aviso âmbar com `role="alert"`, sempre com o motivo, quais mídias estão pausadas e
“Nada está sendo enviado.” O texto cita só a mídia escolhida: GPT-Live 1.2 é só voz e não
indica que a tela estava sendo enviada. O aviso também diz “O Live não volta sozinho.” A exceção é
`screen_permission`, que diz “O Live volta sozinho quando você permitir.”

Trocar de janela ou de aba não pausa: entre janelas, ou sem janela que o Live possa ver na
frente, ele continua ouvindo e a imagem espera a próxima janela. Um quadro que falha é pulado.
Quando uma pausa já explica por que o `startLive` foi recusado, o aviso de erro dessa recusa não
aparece junto.

| `pausedReason`          | Título                                           | Botões                                                       |
| ----------------------- | ------------------------------------------------ | ------------------------------------------------------------ |
| `protected_app`         | Live pausado: app protegido                      | Continuar o Live, Encerrar o Live                            |
| `secure_input`          | Live pausado: campo de senha                     | Continuar o Live, Encerrar o Live                            |
| `user_interrupted`      | Live pausado: você interrompeu                   | Continuar o Live, Encerrar o Live                            |
| `mic_muted`             | Live pausado: microfone silenciado               | Reativar microfone, Encerrar o Live                          |
| `mic_permission`        | Live pausado: permissão do microfone             | Continuar o Live, Encerrar o Live                            |
| `mic_unavailable`       | Live pausado: microfone indisponível             | Continuar o Live, Encerrar o Live                            |
| `audio_failed`          | Live pausado: falha de áudio neste Mac           | Continuar o Live, Encerrar o Live                            |
| `window_lost`           | Live pausado: perdi a janela                     | Continuar o Live, Encerrar o Live                            |
| `screen_permission`     | Live pausado: Gravação de Tela desligada         | Abrir Gravação de Tela, Encerrar o Live                      |
| `provider_disconnected` | Live pausado: {provedor} desconectou             | Continuar o Live, Encerrar o Live                            |
| `consent_revoked`       | Live pausado: permissão retirada                 | Abrir Configurações, Encerrar o Live                         |
| `cost_cap`              | Live pausado: teto de custo atingido             | Permitir mais US$ 1,00, Abrir Configurações, Encerrar o Live |
| `usage_unavailable`     | Live pausado: {provedor} parou de informar o uso | Continuar o Live, Encerrar o Live                            |

- **Continuar o Live** é um `startLive` novo, com a mesma configuração, e só por clique. Nada
  retoma sozinho, nem quando a causa some, exceto `screen_permission`: o Main pergunta de novo ao
  macOS a cada 2 s e, quando a Gravação de Tela é dada, faz o mesmo `startLive` sozinho.
- Problema de áudio local encerra captura, reprodução e a conexão anterior, se ela já existir.
  Continuar usa uma nova tentativa e mantém um microfone silenciado. Em sessões só de voz
  pausadas pelo botão de silêncio, só **Reativar microfone** pode religá-lo.
- **Abrir Gravação de Tela** abre direto a lista de Gravação de Tela dos Ajustes do Sistema.
- Continuar exige que as Configurações ainda permitam exatamente aquela configuração. Se a
  escolha ou a permissão mudou, o botão vira **Abrir Configurações** com a frase “A escolha do
  Live ou a permissão mudou nas Configurações. Confira lá primeiro.”
- Pausa por privacidade nunca oferece **Reativar microfone**.
- `provider_disconnected` diz “Não troquei de provedor.” Na Conversa natural (beta), o texto
  concorda com o nome: “a Conversa natural (beta) desconectou”.
- `cost_cap`: o Main fecha a conexão, o microfone e a tela quando o custo estimado da sessão
  chega ao teto. Continuar e Reativar microfone recusam com `live_cost_cap` enquanto o teto não
  subir; uma sessão nova do Skyberga começa do zero.
- `cost_cap` antes do teto (o gasto estimado no snapshot é menor que o teto, porque o Main
  reservou margem para uso ainda não informado): o título vira “Live pausado: perto do teto de
  custo” e a frase diz “Pausei em cerca de {gasto} de {teto} (estimativa)”. Sem os números no
  snapshot, fica o texto do teto atingido.
- `usage_unavailable`: o Gemini Live Duplex parou de mandar a leitura de uso. Não é desconexão:
  sem números novos o Main não consegue manter o custo abaixo do teto e fecha a transmissão.
  Continuar abre uma transmissão nova, medida de novo.

### 22.5 Erros

Aviso vermelho com `role="alert"`, o código em `data-live-error` e **Entendi**. Nenhum botão e
nenhuma frase leva a outro provedor ou a outra credencial.

- `gemini_live_*`, `openai_realtime_*`, `gemini_duplex_*` e `openai_live_*` (`missing_key`,
  `invalid_key`, `disconnected`): nomeiam
  só aquele provedor e dizem “Não troquei de provedor nem de chave: essa escolha é só sua.”
  Chave ausente ou recusada leva às Configurações.
- `live_mic_permission_denied`, `live_screen_unavailable`: apontam a permissão do macOS.
- `live_mic_unavailable`: pede para conferir o dispositivo de entrada em Ajustes do Sistema › Som.
- `live_audio_failed`: pede para tentar de novo ou reabrir o Mexerica. Não culpa o provedor.
- `live_protected_app`, `live_secure_input`: “Nada foi enviado.”
- `live_consent_revoked`: “A permissão do Jev não vale aqui.”
- `live_cost_cap`: “Esta sessão chegou ao teto de custo” e leva às Configurações.
- `live_usage_unavailable`: Continuar ou Reativar microfone recusados porque a leitura de uso
  parou. Diz “Os números de uso pararam de chegar” e que o Live continua pausado; nunca fala em
  regra de segurança, em “nada foi enviado” nem em desconexão.
- `live_stale_generation`, `live_policy_denied`, `live_comm_error`: dizem que nada foi feito,
  ou que não se sabe se o pedido chegou.
- Um erro que não cabe na transmissão pedida (`isLiveErrorFor`: outro provedor, ou chave numa
  transmissão pelo Mexerica Cloud) aparece como `live_comm_error`, nunca como falha do outro.

### 22.6 Configurações: cartão “Modo Live”

- **Linha de estado:** “Skyberga desligado”, “Disponível · falta configurar” com “Falta: …”, “Escolhido, sem permissão: …”,
  “Falta a chave. O Live não começa sem ela, e nenhuma outra credencial é usada.” ou “Pronto:
  Gemini Live pelo Mexerica Cloud, com microfone e tela.”
- **Provedor do Live:** Gemini Live, OpenAI Realtime, Conversa natural (beta) ou GPT-Live 1.2.
  **Credencial do Live:** Mexerica Cloud ou Chave própria. Nada vem escolhido. Não existe opção
  de login de assinatura.
  - **Conversa natural (beta)** (Gemini Live Duplex): ouve, vê e fala ao mesmo tempo. O texto diz
    que é otimizada para inglês e custa mais. Só com a chave própria do Google: no lugar da
    escolha de credencial aparece “Só com a sua chave.”, e a Voz fica ligada.
  - **GPT-Live 1.2**: só voz (a tela só vai a ele por WebRTC, que o app não usa). Só com a chave
    própria da OpenAI; a Tela fica desligada e travada.
  - As duas usam a mesma chave já guardada do provedor (Gemini Live e OpenAI Realtime). O
    Mexerica Cloud nunca cria sessão para elas.
  - O servidor anuncia em `/skyberga/status` a lista `liveProviders`
    (`MEXERICA_SKYBERGA_LIVE_PROVIDERS`, vazia = todos). Um provedor fora da lista não começa
    (`live_policy_denied`); um servidor antigo, sem a lista, não muda nada.
  - Conversa natural: as ferramentas são só as de leitura (mostrar, achar, conferir). O provedor
    não cancela uma ferramenta: cada chamada recebe uma resposta em até 15 s
    (`done`, `failed`, `timed_out` ou `cancelled` depois de Esc), e o modelo é instruído a não
    dizer que algo deu certo antes de `ok: true`. Aprovação de clique continua só no app.
- **Voz** e **Tela:** dois interruptores. O último ligado fica travado (“Pelo menos um dos dois
  fica ligado.”). A tela vai a `maxFps = LIVE_MAX_FPS` (1); desligada, `0`.
- **Nada é salvo pela metade.** A página guarda um rascunho local até haver provedor,
  credencial e ao menos uma mídia; só então manda a configuração inteira.
- **Chave própria:** a caixa diz só se a chave está nas Chaves do macOS e abre a janela do
  processo principal com `liveKeychain.openKeyPrompt(provider)`. O Live usa contas dedicadas, separadas do Decisions. Não há campo
  de chave nesta página, e nenhum pedaço de chave volta.
- **Permissão do Live**, separada da do Jev:
  - Ligar tem dois passos, e a pergunta diz o que vai ao vivo, para quem e por qual credencial.
  - Vale só para a configuração que estava na tela. Qualquer mudança manda
    `{ liveConfig, liveConsent: false }` no mesmo pedido.
  - Chave própria do Google (Gemini Live ou Conversa natural): a pergunta traz um aviso em
    `status.warning` (`data-live-free-key`): “Se a sua chave do Google é do nível gratuito, o
    Google pode usar o que vai ao vivo (a sua voz e a sua tela) para melhorar os produtos dele, e
    pessoas podem revisar esse conteúdo.” e “Use uma chave de um projeto do Google com
    faturamento ativo…”. **Permitir** fica travado até a pessoa marcar “Entendi. A minha chave é
    paga, ou eu aceito isso.” Nada diz de que nível a chave é, por isso o aviso vale sempre. A
    marca vale só para aquela pergunta; nada é guardado.
  - A confirmação envia `{ liveConsent: true, liveConsentFor: liveConfig }`. O Main compara
    a configuração confirmada com a salva e recusa confirmações de outra configuração.
- Aviso fixo: “Sem troca silenciosa. Se o provedor escolhido falhar, o Live para e avisa.”
- Cartão próprio **Teto de custo por sessão**: botões com `aria-pressed` para US$ 0,50, 1, 2, 5,
  10 e 20 (padrão US$ 1; `liveCapCents` de 10 a 2000). Sem campo de texto. A estimativa usa o
  preço de tabela do provedor por minuto de sessão aberta, arredondada para cima; a cobrança é
  do provedor. Nada é guardado no servidor.

### 22.7 Acessibilidade

- Estado: `role="status"` em Ouvindo/Falando e em Conectando; pausas e erros em `role="alert"`.
- Mídias: lista com `aria-label` “Ao vivo”; o texto de cada cápsula já diz o estado.
- Contraste medido nos renders (claro e escuro, 320 a 480 pt): mínimo 4,76:1 no painel e
  4,97:1 nas Configurações.
- 320 pt: nada é cortado; as ações quebram de linha.

### 22.8 Integração com o Desktop

- O Main persiste `liveConfig` e `liveConsent` por conta. Desativar o Skyberga encerra a
  transmissão e retira a permissão. Reativar exige novo consentimento antes de transmitir.
- A UI lê apenas `geminiLiveKeySaved` e `openaiRealtimeKeySaved` para indicar as chaves do Live.
  O Main consulta as contas de `liveAccounts` usadas pelo provedor correspondente.
- O HUD usa `window.mexericaSkyberga.live` com `getSnapshot`, `command` e `onSnapshot`.
  O evento `settings.onLiveChange` solicita nova leitura das preferências.
- O botão do microfone reflete `micLive`. Continuar após uma pausa envia `startLive`
  com a geração do snapshot pausado. O Main verifica a autorização a cada início.
- `onOpenLiveSettings` abre Configurações em `#skyberga-live`.
- **Arquivos:** `live-bridge.ts`, `live-tracker.ts`, `live-view.ts`, `live-copy.ts`,
  `live-settings.ts`, `memory-live.ts`, `useSkybergaLive.ts`, `useHudLive.ts`, `LiveStrip.tsx`,
  `LiveNotices.tsx`, `LiveSettings.tsx`, `LiveSettingsParts.tsx`, `copy.live.ts`.

---

## 23. Configurações: cartão “Skyberga Rápido” (Fase 0)

- **Chave pai ligada por padrão:** `quick.enabled` fica em `true`. As chaves filhas
  `ink` (Anotar na tela), `instant` (Comandos rápidos), `voiceLocalOnly` (Voz local) e `verify`
  (Verificar resultado) começam todas em `false`.
- **Hierarquia da chave principal:** desligar o Skyberga (`enabled: false`) desativa e esmaece
  imediatamente todo o cartão do Skyberga Rápido. Com `quick.enabled: false`, as opções filhas
  permanecem desabilitadas tanto na UI quanto na validação do processo principal.
- **Retrocompatibilidade:** arquivos de preferências salvos antes desta mudança (sem o campo
  `quick`) continuam válidos. A chave pai aparece ligada, sem ativar as capacidades filhas.
- **Idiomas:** os textos do cartão têm tradução nos 21 idiomas suportados pelo aplicativo
  (`copy.quick.ts` + `copy.ts`).
- **Arquivos:** `quick-preferences.ts`, `QuickSettings.tsx`, `copy.quick.ts`.

---

## 24. Anotações livres na tela (`ink`, contrato 1.5 — Fase 1)

- **Botão no cabeçalho do HUD:** quando a sessão está ativa e há anotações desenhadas na tela
  (`inkCount > 0`), o cabeçalho exibe o botão secundário **Limpar desenhos** ao lado de **Parar**.
  Clicar envia `clearInk`, limpa imediatamente o overlay e notifica o modelo.
- **Pass-through e privacidade:** a camada `inkLayer` do overlay Swift mantém
  `ignoresMouseEvents = true` e `sharingType = .none` (cliques atravessam; desenhos não aparecem
  na captura enviada ao modelo). Com `reduce motion`, tinta e traços aparecem sem animação.
- **Segurança:** pedidos de senha/código são recusados com `ink_secret_request`; HTML e links
  clicáveis viram texto puro; apps protegidos, HUD próprio e tela bloqueada são recusados.

---

## 25. Comandos rápidos (Fase 2)

- **Configurações › Skyberga Rápido › Comandos rápidos** (`quick.instant`): permite limpar
  desenhos, pausar, parar ou cancelar sem chamar o modelo. Abrir um endereço web exige modo Agir
  e que a janela, a sessão e as preferências continuem autorizadas no momento da abertura.
- **Interceptação no processo principal:** quando `quick.enabled` e `quick.instant` estão ligados,
  mensagens curtas do compositor do HUD que casam por frase inteira na gramática fechada (pt-BR/en)
  são resolvidas localmente em `host-ipc.ts` → `quick-host.ts` → `quick-runner.ts`.
  Perguntas, condicionais e frases compostas seguem para o fluxo normal.
- Cliques por rótulo, rolagem, abas, zoom, busca e abertura de apps ainda não estão ligados. Quando um
  desses comandos é reconhecido, o painel avisa sem enviar o texto ao modelo nem ler a tela. A opção
  de navegação no Mostre-me não aparece neste corte.

## 26. Bloqueio do Modo Live (Fase 3)

- **Bloquear Modo Live** fica desligado por padrão. Ligar encerra a sessão Live do Skyberga e impede
  que outra comece; desligar não reinicia a sessão.
- A mudança não altera o ditado das conversas. Transcrição local, escuta contínua e palavra de
  ativação ainda não aparecem na interface nem são iniciadas pelo app.

## 27. Base da verificação (Fase 4)

- Os avisos de resultado confirmado e não confirmado são exercitados em simulação. A execução
  real ainda não produz esses avisos.
- O painel não oferece verificação automática ou repetição. A etapa não liga captura de
  verificação, envio ao Jev, gravação de histórico nem novo clique.
