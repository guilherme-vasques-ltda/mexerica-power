// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { BN } from './i18n-locales/bn'
import { DE } from './i18n-locales/de'
import { ES } from './i18n-locales/es'
import { ES_AR } from './i18n-locales/es-AR'
import { FR } from './i18n-locales/fr'
import { GN } from './i18n-locales/gn'
import { HI } from './i18n-locales/hi'
import { ID } from './i18n-locales/id'
import { IT } from './i18n-locales/it'
import { JA } from './i18n-locales/ja'
import { KO } from './i18n-locales/ko'
import { PL } from './i18n-locales/pl'
import { PT_PT } from './i18n-locales/pt-PT'
import { RU } from './i18n-locales/ru'
import { TH } from './i18n-locales/th'
import { UK } from './i18n-locales/uk'
import { UR } from './i18n-locales/ur'
import { ZH_CN } from './i18n-locales/zh-CN'
import { ZH_TW } from './i18n-locales/zh-TW'
import { SUPPORTED_LOCALES } from './storage'

import type { ExtensionLocale, LanguagePref } from './storage'

const PT_BR = {
  appName: 'Mexerica',
  subtitle: 'Conecte sua conta Mexerica para usar no Chrome.',
  continueWithProvider: 'Continuar com {provider}',
  or: 'ou',
  emailPlaceholder: 'voce@empresa.com',
  emailHint: 'Use o mesmo e-mail da sua conta Mexerica.',
  continueWithEmail: 'Continuar com e-mail',
  sendingCode: 'Enviando código…',
  codePrompt: 'Digite o código de 6 dígitos enviado para {email}',
  verifyingCode: 'Verificando…',
  verifyCode: 'Confirmar código',
  resendCode: 'Reenviar código',
  changeEmail: 'Trocar e-mail',
  mfaPrompt: 'Digite o código do seu autenticador (2FA)',
  customServerToggle: 'Usa servidor próprio (self-host)?',
  serverLabel: 'Endereço do servidor',
  serverPlaceholder: 'https://api.mexerica.app',
  invalidServer: 'Informe uma URL válida (https://…).',
  signOut: 'Sair',
  accountLabel: 'Conta Mexerica',
  accountConnected: 'Conectado como {email}',
  connectTitle: 'Conectar sua conta Mexerica',
  connectSubtitle: 'A extensão funciona apenas com sua conta oficial do Mexerica.',
  workspace: 'Workspace',
  conversation: 'Conversas',
  bergaName: 'Berga',
  bergaDesc: 'Orquestrador · delega para seus Agentes',
  bergaNeedsComputer: 'Conecte um computador no Mexerica para falar com o Berga',
  botsGroup: 'Agentes',
  recentChatsGroup: 'Conversas recentes',
  chooseBotHint: 'Ou escolha um Agente:',
  talkingToBot: 'Conversando com {name}',
  newChat: 'Nova conversa',
  modelRuntime: 'Motor / Modelo',
  runtimeLabel: 'Motor',
  modelLabel: 'Modelo',
  runtimeAuto: 'Motor: Automático',
  modelAuto: 'Modelo: Padrão',
  modelRefused:
    'Este modelo gratuito pode usar seus dados para melhorar ou treinar a IA. Para usar o Mexerica no Chrome, escolha outro modelo.',
  modelUnknown:
    'Não deu para confirmar o modelo desta conversa. Escolha um modelo e envie de novo.',
  modelChoose: 'Escolher modelo',
  prefsToggle: 'Preferências',
  composerPlaceholder: 'Pergunte sobre esta página ou peça um trabalho no navegador…',
  send: 'Enviar',
  stop: 'Parar',
  usePage: 'Usar página',
  annotate: 'Anotar tela',
  annotating: 'Anotando…',
  attachFile: 'Anexar arquivo',
  voiceRecord: 'Gravar voz',
  voicePause: 'Pausar gravação',
  voiceResume: 'Retomar gravação',
  voicePaused: 'Pausado',
  voiceCancel: 'Cancelar gravação',
  voiceSend: 'Transcrever áudio',
  voiceStop: 'Parar gravação',
  voiceTranscribing: 'Transcrevendo áudio…',
  dropFilesHint: 'Solte até {n} arquivos aqui',
  dropFilesSub: 'Imagens, vídeos, PDFs ou documentos — cite com @img1, @arq1…',
  maxFilesReached: 'Limite de {n} arquivos por mensagem atingido.',
  unsentElsewhere: 'Sua mensagem não foi enviada. Abra “{name}” para recuperá-la.',
  insertTagHint: 'Clique para inserir {tag} na mensagem',
  downloadsTitle: 'Arquivos do assistente',
  downloadFile: 'Baixar',
  downloadingFile: 'Baixando…',
  xMentionsTitle: 'Menções no X (Twitter)',
  xMentionsEnableLabel: 'Capturar menções em replies no X',
  xMentionsEnableDesc:
    'Quando você mencionar o handle configurado num reply no x.com, o Mexerica envia o post e a thread acima para o painel lateral. Depois de salvar, a @mexericabot pode responder à sua menção no X para confirmar; a extensão em si não posta nada.',
  xMentionsHandlesLabel: 'Handles monitorados (separados por vírgula)',
  xMentionsHandlesHint: 'Ex.: mexericabot',
  xMentionsBotLabel: 'Agente ou conversa de destino no X',
  xMentionsBotActive: 'Usar o Agente ou a conversa ativa no painel',
  xMentionsBotUnavailable:
    'O Agente escolhido para menções no X está indisponível neste espaço de trabalho. Escolha outro em Configurações.',
  xMentionDefaultAsk: 'Resuma e analise este post e o contexto da thread acima.',
  xMentionReceived: 'Thread do X enviada para o Mexerica',
  noticeClose: 'Entendi',
  xLinkLabel: 'Sua conta do X',
  xLinkDesc:
    'A @mexericabot só responde no X às menções feitas pela conta do X que você ligar aqui.',
  xLinkConnect: 'Ligar minha conta do X',
  xLinkDisconnect: 'Desligar',
  xLinkLinked: 'Ligada: @{username}',
  xLinkNone: 'Nenhuma conta ligada.',
  xLinkUnavailable: 'Este servidor não responde no X.',
  uploadingAttachments: 'Enviando anexos…',
  queuedStatus: 'Na fila — aguardando turno…',
  reconnectingStatus: 'Reconectando resposta…',
  turnPaused: 'Turno pausado pelo servidor.',
  tabSwitchedError: 'Volte para a aba anotada antes de capturar.',
  pageAttached: 'Página anexada',
  annotationsAttached: '{n} anotações',
  accessTitle: 'Deixar o Mexerica usar o seu Chrome?',
  accessBody:
    'Ele abre sites, troca de aba, preenche formulários e baixa arquivos sem perguntar a cada passo.',
  accessAccounts:
    'Isso alcança todas as abas e as contas em que você já entrou, como e-mail e redes sociais. O que ele fizer ali sai no seu nome.',
  accessAsks: 'Senhas, cofre e pagamentos continuam pedindo o seu sim.',
  accessRemove:
    'Para tirar a permissão, abra as Configurações da extensão e escolha Desligar em “Uso do seu Chrome”.',
  accessAllow: 'Usar meu Chrome',
  accessLater: 'Agora não',
  accessSection: 'Uso do seu Chrome',
  accessOn: 'Ligado. O Mexerica pode usar todas as abas e as contas abertas neste Chrome.',
  accessOff: 'Desligado. O Mexerica usa só a aba do painel e as abas que ele abrir.',
  accessTurnOff: 'Desligar',
  lockPassword: 'Este passo usa uma senha.',
  lockVault: 'Este passo mexe no cofre ou em um código de segurança.',
  lockPayment: 'Este passo pode fazer um pagamento.',
  lockUnseen: 'O Mexerica não consegue ver o que há nesta parte da página.',
  driverAsk: 'Perguntar antes',
  driverAskDesc: 'Pede sua aprovação antes de cada clique ou preenchimento.',
  driverAuto: 'Automático',
  driverAutoDesc: 'Executa direto e pausa apenas em senhas, cartões e 2FA.',
  driverReadOnly: 'Somente leitura',
  driverReadOnlyDesc: 'Apenas lê a página e DevTools sem interagir.',
  bgGroup: 'Abas em grupo',
  bgGroupDesc: 'Mantém os trabalhos em um grupo colorido nesta janela.',
  bgWindow: 'Janela dedicada',
  bgWindowDesc: 'Abre uma janela separada em segundo plano.',
  browserTabsCount: '{n} abas do Chrome',
  browserTab: 'Aba do Chrome',
  takeBrowserTab: 'Assumir',
  returnBrowserTab: 'Devolver ao Agente',
  youControlTab: 'Você assumiu',
  waitingForTabControl: 'Parando nesta aba…',
  tabControlNotConfirmed:
    'Não deu para confirmar o controle desta aba. Tente novamente ou pare o trabalho pelo painel.',
  tabAgentUnknown: 'Agente não confirmado',
  tabHeldElsewhere: 'Assumida em outra conversa',
  closeBgTabs: 'Fechar abas do Mexerica',
  connected: 'Conectado ao navegador',
  connecting: 'Conectando…',
  disconnected: 'Desconectado',
  working: 'Mexerica trabalhando na página…',
  approvalTitle: 'Aprovar ação no navegador?',
  serverApprovalTitle: 'Aprovar ação do assistente?',
  approvalExpired: 'Esta solicitação expirou ou já foi respondida.',
  approvalQueueCount: '+{n} na fila',
  approve: 'Aprovar',
  decline: 'Recusar',
  handoffTitle: 'Sua vez na página',
  handoffContinue: 'Continuar',
  optionsTitle: 'Configurações',
  optionsSubtitle: 'Personalize como o Mexerica atua no seu Chrome.',
  diagnosticsTitle: 'Diagnóstico técnico',
  showAll: 'Mostrar tudo',
  showLess: 'Mostrar menos',
  copyCode: 'Copiar',
  codeCopied: 'Copiado',
  viewCode: 'Código',
  viewVisualize: 'Visualizar',
  showMore: 'Mostrar mais',
  emptyValue: 'Vazio',
  itemsCount: '{n} itens',
  detectCodeLabel: 'Código nas mensagens',
  detectCodeDesc:
    'Reconhece código e dados nas mensagens e mostra com recuo, em um bloco de código.',
  copyDiagnostics: 'Copiar diagnóstico',
  copied: 'Copiado!',
  save: 'Salvar alterações',
  saved: 'Salvo',
  themeLabel: 'Aparência',
  themeSystem: 'Sistema',
  themeLight: 'Claro',
  themeDark: 'Escuro (Ardósia)',
  langLabel: 'Idioma',
  driverModeLabel: 'Controle do navegador',
  bgModeLabel: 'Abas em segundo plano',
  notifyLabel: 'Notificar quando precisar de aprovação',
  notifyDesc: 'Mostra um aviso do sistema se o painel estiver em segundo plano.',
  composerNewlineLabel: 'Enter começa uma nova linha',
  composerNewlineDesc: 'Envie com {keys}. O atalho nunca interrompe uma resposta em andamento.',
  openSettings: 'Configurações',
  emptyChatTitle: 'Como posso ajudar nesta aba?',
  emptyChatBody:
    'Anexe o conteúdo desta página, marque pontos na tela ou peça um trabalho direto no navegador.',
  annotateBarHint: 'Clique nos elementos para marcar (#1..#10) • Esc sai',
  annotateCapture: 'Anexar ao chat',
  annotateCancel: 'Cancelar',
  annotateNotePlaceholder: 'O que mudar ou analisar aqui?',
  onboardingHeroTitle: 'Seu Mexerica, direto no Chrome.',
  onboardingHeroLead:
    'Entre com sua conta Mexerica para conversar ao lado de qualquer site, anotar telas e automatizar trabalhos com segurança.',
  onboardingFeat1Title: 'Painel lateral em qualquer aba',
  onboardingFeat1Desc: 'Converse com contexto da página, envie áudio transcrito e arquivos.',
  onboardingFeat2Title: 'Anotação visual com pins',
  onboardingFeat2Desc: 'Marque pontos na interface e envie o print anotado direto pro chat.',
  onboardingFeat3Title: 'Controle seguro em segundo plano',
  onboardingFeat3Desc: 'Abas separadas que não roubam seu foco, com trava em senhas e cartões.',
  onboardingXMentionsDesc:
    'Quando você está na sua conta e cita @mexericabot ao responder a um post no X, a extensão guarda neste computador a sua resposta e até 12 posts da conversa. Com o painel aberto, ela envia tudo ao servidor da sua conta, para o Agente e a IA que ele usa. Desligar aqui ou sair da conta apaga o que ainda não foi enviado. Você pode mudar isso depois nas Configurações.',
  onboardingReadyTitle: 'Tudo pronto!',
  onboardingReadyBody:
    'Sua conta Mexerica já está conectada. Clique no ícone do Mexerica na barra do Chrome para abrir o painel lateral em qualquer site.',
  onboardingPinTip:
    'Dica: clique no ícone de extensões (quebra-cabeça) na barra do Chrome e fixe o Mexerica para acesso rápido.',
  onboardingOpenSettings: 'Abrir configurações',
  micTitle: 'Permissão de microfone',
  micGranted: 'Microfone liberado! Você já pode voltar para o painel lateral e gravar áudio.',
  micDenied: 'Permissão negada. Libere o microfone nas configurações do Chrome para esta extensão.',
  aboutTitle: 'Sobre a Mexerica',
  aboutVersion: 'Versão',
  aboutVersionUnavailable: 'Versão indisponível',
  aboutCopyVersion: 'Copiar versão',
  aboutVersionCopied: 'Versão copiada',
  aboutCopyFailed: 'Não deu para copiar. Selecione a versão e copie à mão.',
  aboutCheckUpdates: 'Buscar atualizações',
  aboutHelp: 'Ajuda',
  aboutPolicies: 'Políticas',
  aboutDownloads: 'Downloads',
  aboutPolicyNote:
    'Estas são as políticas do produto. Suas escolhas de privacidade continuam nas configurações do app.',
  aboutIosBetaNote: 'Beta no TestFlight com vagas limitadas',
  aboutOpensInBrowser: 'Abre no navegador',
  aboutLinkDocumentation: 'Documentação',
  aboutLinkWebsite: 'Site',
  aboutLinkSupport: 'Fale com o suporte',
  aboutLinkTerms: 'Termos de uso',
  aboutLinkPrivacy: 'Política de privacidade',
  aboutLinkSecurity: 'Segurança',
  aboutLinkSubprocessors: 'Subprocessadores',
  aboutLinkLicense: 'Licença',
  aboutLinkNotices: 'Avisos de direitos autorais',
  aboutLinkArtLicense: 'Licença da arte',
  aboutLinkDesktopDownload: 'App para Mac, Windows e Linux',
  aboutLinkIosBeta: 'Beta para iPhone e iPad',
  compactRunning: 'Compactando a conversa…',
  compactDone: 'Conversa compactada. Suas mensagens não mudaram.',
  compactRenewed:
    'A IA começou uma sessão nova com as mensagens recentes. Os detalhes mais antigos saíram da memória dela.',
  compactNothing: 'Ainda não há nada para compactar.',
  compactBusy: 'A IA está ocupada ou esperando você. Tente de novo quando ela terminar.',
  compactOffline: 'A IA está offline. Tente de novo quando ela voltar.',
  compactUnconfirmed: 'A IA não confirmou a compactação.',
  compactFailed: 'Não foi possível compactar a conversa. Tente de novo.',
  compactNoAi: 'Nenhuma IA responde neste chat.',
  compactNotOwner: 'Só o dono pode compactar esta conversa.',
  compactOldServer: 'Atualize o servidor para compactar conversas.',
  compactAlone: 'Envie /compact sozinho, sem texto nem arquivos.',
  compactConnection: 'Verifique sua conexão e tente de novo.',
  compactConfirmTitle: 'Começar uma sessão nova da IA?',
  compactConfirmBody:
    'O Mexerica não encontrou como compactar esta IA. Uma sessão nova reinicia o contexto dela só com as mensagens recentes. Suas mensagens continuam no chat, mas a IA perde os detalhes mais antigos, e isso não pode ser desfeito.',
  compactConfirm: 'Começar sessão nova',
  compactUnchanged: 'Nada mudou. A conversa não foi compactada.',
} as const

const EN: Record<keyof typeof PT_BR, string> = {
  appName: 'Mexerica',
  subtitle: 'Sign in with your Mexerica account to use it in Chrome.',
  continueWithProvider: 'Continue with {provider}',
  or: 'or',
  emailPlaceholder: 'you@company.com',
  emailHint: 'Use the email address from your Mexerica account.',
  continueWithEmail: 'Continue with email',
  sendingCode: 'Sending code…',
  codePrompt: 'Enter the 6-digit code sent to {email}',
  verifyingCode: 'Verifying…',
  verifyCode: 'Verify code',
  resendCode: 'Resend code',
  changeEmail: 'Use another email',
  mfaPrompt: 'Enter the code from your authenticator app (2FA)',
  customServerToggle: 'Using a self-hosted server?',
  serverLabel: 'Server address',
  serverPlaceholder: 'https://api.mexerica.app',
  invalidServer: 'Enter a valid URL (https://…).',
  signOut: 'Sign out',
  accountLabel: 'Mexerica account',
  accountConnected: 'Signed in as {email}',
  connectTitle: 'Connect your Mexerica account',
  connectSubtitle: 'This extension works exclusively with your Mexerica account.',
  workspace: 'Workspace',
  conversation: 'Conversations',
  bergaName: 'Berga',
  bergaDesc: 'Orchestrator · delegates to your Agents',
  bergaNeedsComputer: 'Connect a computer in Mexerica to chat with Berga',
  botsGroup: 'Agents',
  recentChatsGroup: 'Recent chats',
  chooseBotHint: 'Or pick an Agent:',
  talkingToBot: 'Talking to {name}',
  newChat: 'New chat',
  modelRuntime: 'AI Engine / Model',
  runtimeLabel: 'AI Engine',
  modelLabel: 'Model',
  runtimeAuto: 'AI Engine: Automatic',
  modelAuto: 'Model: Default',
  modelRefused:
    'This free model may use your data to improve or train AI. To use Mexerica in Chrome, choose another model.',
  modelUnknown:
    'The model of this conversation could not be confirmed. Choose a model and send again.',
  modelChoose: 'Choose model',
  prefsToggle: 'Preferences',
  composerPlaceholder: 'Ask about this page or request a browser job…',
  send: 'Send',
  stop: 'Stop',
  usePage: 'Use page',
  annotate: 'Annotate',
  annotating: 'Annotating…',
  attachFile: 'Attach file',
  voiceRecord: 'Record voice',
  voicePause: 'Pause recording',
  voiceResume: 'Resume recording',
  voicePaused: 'Paused',
  voiceCancel: 'Cancel recording',
  voiceSend: 'Transcribe audio',
  voiceStop: 'Stop recording',
  voiceTranscribing: 'Transcribing audio…',
  dropFilesHint: 'Drop up to {n} files here',
  dropFilesSub: 'Images, videos, PDFs, or docs — cite them with @img1, @arq1…',
  maxFilesReached: 'Maximum of {n} files per message reached.',
  unsentElsewhere: 'Your message was not sent. Open “{name}” to get it back.',
  insertTagHint: 'Click to insert {tag} into the message',
  downloadsTitle: 'Assistant files',
  downloadFile: 'Download',
  downloadingFile: 'Downloading…',
  xMentionsTitle: 'X (Twitter) mentions',
  xMentionsEnableLabel: 'Capture mentions in X replies',
  xMentionsEnableDesc:
    'When you mention a configured handle in a reply on x.com, Mexerica sends the post and thread above to the side panel. Once it is saved, @mexericabot may answer your mention on X to confirm; the extension itself posts nothing.',
  xMentionsHandlesLabel: 'Watched handles (comma-separated)',
  xMentionsHandlesHint: 'e.g. mexericabot',
  xMentionsBotLabel: 'Target Agent or chat for X threads',
  xMentionsBotActive: 'Use the active Agent or chat in the side panel',
  xMentionsBotUnavailable:
    'The Agent selected for X mentions is unavailable in this workspace. Choose another in Settings.',
  xMentionDefaultAsk: 'Summarize and analyze this post and the thread above.',
  xMentionReceived: 'X thread sent to Mexerica',
  noticeClose: 'Got it',
  xLinkLabel: 'Your X account',
  xLinkDesc: '@mexericabot only answers on X to mentions made by the X account you link here.',
  xLinkConnect: 'Link my X account',
  xLinkDisconnect: 'Unlink',
  xLinkLinked: 'Linked: @{username}',
  xLinkNone: 'No account linked.',
  xLinkUnavailable: 'This server does not answer on X.',
  uploadingAttachments: 'Uploading attachments…',
  queuedStatus: 'Queued — waiting for turn…',
  reconnectingStatus: 'Reconnecting response…',
  turnPaused: 'Turn paused by server.',
  tabSwitchedError: 'Switch back to the annotated tab before capturing.',
  pageAttached: 'Page attached',
  annotationsAttached: '{n} annotations',
  accessTitle: 'Let Mexerica use your Chrome?',
  accessBody:
    'It opens sites, switches tabs, fills in forms and downloads files without asking at each step.',
  accessAccounts:
    'This reaches every tab and every account you are signed in to, such as email and social media. What it does there goes out in your name.',
  accessAsks: 'Passwords, the vault and payments still ask for your OK.',
  accessRemove:
    'To remove this permission, open the extension’s Settings and choose Turn off under “Use of your Chrome”.',
  accessAllow: 'Use my Chrome',
  accessLater: 'Not now',
  accessSection: 'Use of your Chrome',
  accessOn: 'On. Mexerica can use every tab and account open in this Chrome.',
  accessOff: 'Off. Mexerica only uses the side panel’s tab and the tabs it opens.',
  accessTurnOff: 'Turn off',
  lockPassword: 'This step uses a password.',
  lockVault: 'This step touches the vault or a security code.',
  lockPayment: 'This step may make a payment.',
  lockUnseen: 'Mexerica cannot see what is in this part of the page.',
  driverAsk: 'Ask first',
  driverAskDesc: 'Asks for your approval before every click or form input.',
  driverAuto: 'Automatic',
  driverAutoDesc: 'Runs directly and pauses only for passwords, cards, and 2FA.',
  driverReadOnly: 'Read only',
  driverReadOnlyDesc: 'Reads pages and DevTools without interacting.',
  bgGroup: 'Tab group',
  bgGroupDesc: 'Keeps background work in a color-coded tab group.',
  bgWindow: 'Dedicated window',
  bgWindowDesc: 'Opens a separate unfocused browser window.',
  browserTabsCount: '{n} Chrome tabs',
  browserTab: 'Chrome tab',
  takeBrowserTab: 'Take control',
  returnBrowserTab: 'Return to Agent',
  youControlTab: 'You have control',
  waitingForTabControl: 'Stopping work in this tab…',
  tabControlNotConfirmed:
    'Could not confirm control of this tab. Try again or stop work from the side panel.',
  tabAgentUnknown: 'Agent not confirmed',
  tabHeldElsewhere: 'You have control in another conversation',
  closeBgTabs: 'Close Mexerica tabs',
  connected: 'Browser connected',
  connecting: 'Connecting…',
  disconnected: 'Disconnected',
  working: 'Mexerica is working on the page…',
  approvalTitle: 'Approve browser action?',
  serverApprovalTitle: 'Approve assistant action?',
  approvalExpired: 'This request expired or was already decided.',
  approvalQueueCount: '+{n} queued',
  approve: 'Approve',
  decline: 'Decline',
  handoffTitle: 'Your turn on the page',
  handoffContinue: 'Continue',
  optionsTitle: 'Settings',
  optionsSubtitle: 'Customize how Mexerica works inside Chrome.',
  diagnosticsTitle: 'Technical diagnostics',
  showAll: 'Show all',
  showLess: 'Show less',
  copyCode: 'Copy',
  codeCopied: 'Copied',
  viewCode: 'Code',
  viewVisualize: 'Visualize',
  showMore: 'Show more',
  emptyValue: 'Empty',
  itemsCount: '{n} items',
  detectCodeLabel: 'Code in messages',
  detectCodeDesc: 'Finds code and data in messages and shows them indented, in a code block.',
  copyDiagnostics: 'Copy diagnostics',
  copied: 'Copied!',
  save: 'Save changes',
  saved: 'Saved',
  themeLabel: 'Appearance',
  themeSystem: 'System',
  themeLight: 'Light',
  themeDark: 'Dark (Slate)',
  langLabel: 'Language',
  driverModeLabel: 'Browser control',
  bgModeLabel: 'Background tabs',
  notifyLabel: 'Notify when approval is needed',
  notifyDesc: 'Shows a desktop notification if the panel is in the background.',
  composerNewlineLabel: 'Enter starts a new line',
  composerNewlineDesc: 'Send with {keys}. The shortcut never stops a reply in progress.',
  openSettings: 'Settings',
  emptyChatTitle: 'How can I help on this tab?',
  emptyChatBody:
    'Attach this page’s context, pin elements on screen, or ask for a job directly in the browser.',
  annotateBarHint: 'Click elements to pin (#1..#10) • Esc exits',
  annotateCapture: 'Attach to chat',
  annotateCancel: 'Cancel',
  annotateNotePlaceholder: 'What should be checked or changed here?',
  onboardingHeroTitle: 'Your Mexerica, right in Chrome.',
  onboardingHeroLead:
    'Sign in with your Mexerica account to chat beside any website, annotate screens, and run browser jobs safely.',
  onboardingFeat1Title: 'Side Panel on every tab',
  onboardingFeat1Desc: 'Chat with page context, transcribed voice messages, and file uploads.',
  onboardingFeat2Title: 'Visual screen annotations',
  onboardingFeat2Desc: 'Drop pins on UI elements and attach the composited screenshot to chat.',
  onboardingFeat3Title: 'Safe background control',
  onboardingFeat3Desc:
    'Separate tabs that never steal focus, with automatic sensitive-field guards.',
  onboardingXMentionsDesc:
    'When you are signed in and mention @mexericabot in a reply on X, the extension keeps your reply and up to 12 posts of the thread on this computer. With the side panel open, it sends them to your account’s server, for the Agent and the AI it uses. Turning this off here or signing out deletes what was not sent yet. You can change it later in Settings.',
  onboardingReadyTitle: 'You’re all set!',
  onboardingReadyBody:
    'Your Mexerica account is connected. Click the Mexerica icon in Chrome’s toolbar to open the side panel on any site.',
  onboardingPinTip:
    'Tip: click the extensions puzzle icon in Chrome’s toolbar and pin Mexerica for one-click access.',
  onboardingOpenSettings: 'Open settings',
  micTitle: 'Microphone access',
  micGranted: 'Microphone enabled! Return to the side panel to record voice messages.',
  micDenied: 'Permission denied. Allow microphone access in Chrome settings for this extension.',
  aboutTitle: 'About Mexerica',
  aboutVersion: 'Version',
  aboutVersionUnavailable: 'Version unavailable',
  aboutCopyVersion: 'Copy version',
  aboutVersionCopied: 'Version copied',
  aboutCopyFailed: "Couldn't copy. Select the version and copy it by hand.",
  aboutCheckUpdates: 'Check for updates',
  aboutHelp: 'Help',
  aboutPolicies: 'Policies',
  aboutDownloads: 'Downloads',
  aboutPolicyNote:
    "These are the product's policies. Your own privacy choices stay in the app's settings.",
  aboutIosBetaNote: 'TestFlight beta with limited spots',
  aboutOpensInBrowser: 'Opens in your browser',
  aboutLinkDocumentation: 'Documentation',
  aboutLinkWebsite: 'Website',
  aboutLinkSupport: 'Contact support',
  aboutLinkTerms: 'Terms of service',
  aboutLinkPrivacy: 'Privacy policy',
  aboutLinkSecurity: 'Security',
  aboutLinkSubprocessors: 'Subprocessors',
  aboutLinkLicense: 'License',
  aboutLinkNotices: 'Copyright notices',
  aboutLinkArtLicense: 'Art license',
  aboutLinkDesktopDownload: 'Desktop app for Mac, Windows and Linux',
  aboutLinkIosBeta: 'iPhone and iPad beta',
  compactRunning: 'Compacting the conversation…',
  compactDone: 'Conversation compacted. Your messages are unchanged.',
  compactRenewed:
    'The AI started a new session with the recent messages. Older details left its memory.',
  compactNothing: 'There is nothing to compact yet.',
  compactBusy: 'The AI is busy or waiting for you. Try again when it finishes.',
  compactOffline: 'The AI is offline. Try again when it is back.',
  compactUnconfirmed: 'The AI did not confirm the compaction.',
  compactFailed: 'Could not compact the conversation. Try again.',
  compactNoAi: 'No AI answers in this chat.',
  compactNotOwner: 'Only the owner can compact this conversation.',
  compactOldServer: 'Update the server to compact conversations.',
  compactAlone: 'Send /compact alone, without text or files.',
  compactConnection: 'Check your connection and try again.',
  compactConfirmTitle: 'Start a new AI session?',
  compactConfirmBody:
    'Mexerica found no way to compact this AI. A new session restarts its context with only the recent messages. Your messages stay in the chat, but the AI loses the older details, and this cannot be undone.',
  compactConfirm: 'Start new session',
  compactUnchanged: 'Nothing changed. The conversation was not compacted.',
}

export type MessageKey = keyof typeof PT_BR

const MESSAGES: Record<ExtensionLocale, Record<MessageKey, string>> = {
  en: EN,
  'pt-BR': PT_BR,
  'pt-PT': PT_PT,
  es: ES,
  'es-AR': ES_AR,
  fr: FR,
  id: ID,
  ja: JA,
  ko: KO,
  th: TH,
  'zh-CN': ZH_CN,
  'zh-TW': ZH_TW,
  hi: HI,
  it: IT,
  bn: BN,
  ru: RU,
  ur: UR,
  gn: GN,
  de: DE,
  pl: PL,
  uk: UK,
}

export const LOCALE_OPTIONS: ReadonlyArray<readonly [ExtensionLocale, string]> = [
  ['en', 'English (United States)'],
  ['zh-TW', '繁體中文 (台灣)'],
  ['zh-CN', '简体中文 (中国)'],
  ['ja', '日本語 (日本)'],
  ['ko', '한국어 (대한민국)'],
  ['th', 'ไทย (ประเทศไทย)'],
  ['id', 'Bahasa Indonesia (Indonesia)'],
  ['es', 'Español (España)'],
  ['es-AR', 'Español (Argentina)'],
  ['pt-BR', 'Português (Brasil)'],
  ['pt-PT', 'Português (Portugal)'],
  ['fr', 'Français (France)'],
  ['hi', 'हिन्दी (भारत)'],
  ['it', 'Italiano (Italia)'],
  ['bn', 'বাংলা (বাংলাদেশ)'],
  ['ru', 'Русский (Россия)'],
  ['ur', 'اردو (پاکستان)'],
  ['gn', "Avañe'ẽ (Paraguái)"],
  ['de', 'Deutsch (Deutschland)'],
  ['pl', 'Polski (Polska)'],
  ['uk', 'Українська (Україна)'],
]

const RTL_LOCALES = new Set<ExtensionLocale>(['ur'])

export function isRtl(locale: ExtensionLocale): boolean {
  return RTL_LOCALES.has(locale)
}

export function matchLocale(tag: string): ExtensionLocale {
  const clean = (tag.trim().split(/[.@]/)[0] ?? '').replaceAll('_', '-').toLowerCase()
  const parts = clean.split('-')
  const base = parts[0] ?? ''
  const region = parts[1] ?? ''

  if (base === 'zh') {
    const traditional = parts
      .slice(1)
      .some((p) => p === 'tw' || p === 'hk' || p === 'mo' || p === 'hant')

    return traditional ? 'zh-TW' : 'zh-CN'
  }
  if (base === 'pt') {
    return region === 'pt' ? 'pt-PT' : 'pt-BR'
  }
  if (base === 'es') {
    return region === 'ar' ? 'es-AR' : 'es'
  }
  if (base === 'in') {
    return 'id'
  }
  const exact = SUPPORTED_LOCALES.find((l) => l.toLowerCase() === clean)

  if (exact) return exact
  const byBase = SUPPORTED_LOCALES.find((l) => l.toLowerCase() === base)

  return byBase ?? 'en'
}

let activeLocale: ExtensionLocale = 'pt-BR'

export function setLocale(pref: LanguagePref): ExtensionLocale {
  if (pref !== 'auto' && SUPPORTED_LOCALES.includes(pref)) {
    activeLocale = pref
  } else {
    const ui =
      typeof chrome !== 'undefined' && chrome.i18n?.getUILanguage
        ? chrome.i18n.getUILanguage()
        : typeof navigator !== 'undefined'
          ? navigator.language
          : 'pt-BR'

    activeLocale = matchLocale(ui)
  }

  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = activeLocale
    document.documentElement.dir = isRtl(activeLocale) ? 'rtl' : 'ltr'
  }

  return activeLocale
}

export function currentLocale(): ExtensionLocale {
  return activeLocale
}

export function t(key: MessageKey, vars?: Record<string, string | number>): string {
  const table = MESSAGES[activeLocale] ?? EN
  let text: string = table[key]

  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replace(`{${k}}`, String(v))
    }
  }

  return text
}
