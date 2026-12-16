// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { LanguagePref } from './storage'

const PT_BR = {
  appName: 'Mexerica',
  subtitle: 'Seu copiloto no Chrome',
  serverLabel: 'Servidor Mexerica',
  serverPlaceholder: 'https://api.mexerica.app ou seu servidor self-host',
  emailLabel: 'E-mail',
  passwordLabel: 'Senha',
  otpLabel: 'Código de verificação',
  tokenLabel: 'Token de sessão (opcional)',
  signInEmailCode: 'Entrar com código por e-mail',
  sendCode: 'Enviar código',
  verifyCode: 'Confirmar código',
  signInPassword: 'Entrar com senha',
  signInToken: 'Conectar com token',
  mfaPrompt: 'Digite o código do seu autenticador (2FA)',
  signOut: 'Sair',
  workspace: 'Workspace',
  conversation: 'Conversa',
  newChat: 'Nova conversa',
  modelRuntime: 'Motor / Modelo',
  runtimeLabel: 'Motor',
  modelLabel: 'Modelo',
  runtimeAuto: 'Motor: Automático',
  modelAuto: 'Modelo: Padrão',
  composerPlaceholder: 'Pergunte algo sobre esta página ou peça uma tarefa no navegador…',
  send: 'Enviar',
  stop: 'Parar',
  usePage: 'Usar esta página',
  annotate: 'Anotar tela',
  annotating: 'Anotando…',
  attachFile: 'Anexar arquivo',
  voiceRecord: 'Gravar voz',
  voiceStop: 'Parar gravação',
  voiceTranscribing: 'Transcrevendo áudio…',
  uploadingAttachments: 'Enviando anexos…',
  queuedStatus: 'Na fila — aguardando turno…',
  reconnectingStatus: 'Reconectando resposta…',
  turnPaused: 'Turno pausado pelo servidor.',
  tabSwitchedError: 'Volte para a aba anotada antes de capturar.',
  pageAttached: 'Página anexada',
  annotationsAttached: '{n} anotações',
  driverAsk: 'Perguntar antes',
  driverAuto: 'Automático',
  driverReadOnly: 'Somente leitura',
  bgGroup: 'Abas em grupo',
  bgWindow: 'Janela dedicada',
  bgTabsCount: '{n} abas em segundo plano',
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
  optionsTitle: 'Configurações do Mexerica',
  diagnosticsTitle: 'Diagnóstico ao vivo',
  copyDiagnostics: 'Copiar diagnóstico',
  copied: 'Copiado!',
  save: 'Salvar',
  saved: 'Salvo!',
  themeLabel: 'Aparência',
  themeSystem: 'Sistema',
  themeLight: 'Claro (Creme)',
  themeDark: 'Escuro (Noite)',
  langLabel: 'Idioma',
  driverModeLabel: 'Controle do navegador',
  bgModeLabel: 'Abas em segundo plano',
  notifyLabel: 'Notificar quando precisar de aprovação',
  openSettings: 'Configurações',
  emptyChatTitle: 'Pronto para ajudar nesta aba',
  emptyChatBody:
    'Use "Usar esta página" para enviar o texto, "Anotar tela" para marcar pontos visuais, ou peça ao Mexerica para navegar e trabalhar em abas separadas em segundo plano.',
  annotateBarHint: 'Clique nos elementos para marcar (#1..#10) • Esc sai',
  annotateCapture: 'Anexar ao chat',
  annotateCancel: 'Cancelar',
  annotateNotePlaceholder: 'O que mudar ou analisar aqui?',
  onboardingTitle: 'Bem-vindo ao Mexerica para Chrome',
  onboardingLead:
    'Converse ao lado de qualquer site, marque elementos na tela e deixe o Mexerica trabalhar em abas separadas em segundo plano com total controle seu.',
  onboardingStep1:
    '1. Clique no ícone do Mexerica na barra do Chrome para abrir o painel lateral em qualquer aba.',
  onboardingStep2:
    '2. Entre com sua conta Mexerica Cloud ou informe o endereço do seu servidor self-host.',
  onboardingStep3:
    '3. Escolha se quer aprovar cada clique ou usar o modo automático com trava em senhas e cartões.',
  onboardingDone: 'Abrir configurações e conectar',
  micTitle: 'Permissão de microfone — Mexerica',
  micGranted: 'Microfone liberado! Você já pode voltar para o painel lateral e gravar áudio.',
  micDenied: 'Permissão negada. Libere o microfone nas configurações do Chrome para esta extensão.',
} as const

const EN: Record<keyof typeof PT_BR, string> = {
  appName: 'Mexerica',
  subtitle: 'Your Chrome copilot',
  serverLabel: 'Mexerica server',
  serverPlaceholder: 'https://api.mexerica.app or your self-hosted server',
  emailLabel: 'Email',
  passwordLabel: 'Password',
  otpLabel: 'Verification code',
  tokenLabel: 'Session token (optional)',
  signInEmailCode: 'Sign in with email code',
  sendCode: 'Send code',
  verifyCode: 'Verify code',
  signInPassword: 'Sign in with password',
  signInToken: 'Connect with token',
  mfaPrompt: 'Enter the code from your authenticator app (2FA)',
  signOut: 'Sign out',
  workspace: 'Workspace',
  conversation: 'Conversation',
  newChat: 'New chat',
  modelRuntime: 'Runtime / Model',
  runtimeLabel: 'Runtime',
  modelLabel: 'Model',
  runtimeAuto: 'Runtime: Automatic',
  modelAuto: 'Model: Default',
  composerPlaceholder: 'Ask about this page or request a browser task…',
  send: 'Send',
  stop: 'Stop',
  usePage: 'Use this page',
  annotate: 'Annotate screen',
  annotating: 'Annotating…',
  attachFile: 'Attach file',
  voiceRecord: 'Record voice',
  voiceStop: 'Stop recording',
  voiceTranscribing: 'Transcribing audio…',
  uploadingAttachments: 'Uploading attachments…',
  queuedStatus: 'Queued — waiting for turn…',
  reconnectingStatus: 'Reconnecting response…',
  turnPaused: 'Turn paused by server.',
  tabSwitchedError: 'Switch back to the annotated tab before capturing.',
  pageAttached: 'Page attached',
  annotationsAttached: '{n} annotations',
  driverAsk: 'Ask first',
  driverAuto: 'Automatic',
  driverReadOnly: 'Read only',
  bgGroup: 'Tab group',
  bgWindow: 'Dedicated window',
  bgTabsCount: '{n} background tabs',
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
  optionsTitle: 'Mexerica Settings',
  diagnosticsTitle: 'Live diagnostics',
  copyDiagnostics: 'Copy diagnostics',
  copied: 'Copied!',
  save: 'Save',
  saved: 'Saved!',
  themeLabel: 'Appearance',
  themeSystem: 'System',
  themeLight: 'Light (Cream)',
  themeDark: 'Dark (Night)',
  langLabel: 'Language',
  driverModeLabel: 'Browser control mode',
  bgModeLabel: 'Background tabs',
  notifyLabel: 'Notify when approval is needed',
  openSettings: 'Settings',
  emptyChatTitle: 'Ready to help on this tab',
  emptyChatBody:
    'Use "Use this page" to share page text, "Annotate screen" to pin visual spots, or ask Mexerica to browse and work in separate background tabs.',
  annotateBarHint: 'Click elements to pin (#1..#10) • Esc exits',
  annotateCapture: 'Attach to chat',
  annotateCancel: 'Cancel',
  annotateNotePlaceholder: 'What should be checked or changed here?',
  onboardingTitle: 'Welcome to Mexerica for Chrome',
  onboardingLead:
    'Chat beside any page, annotate screen elements, and let Mexerica work in separate background tabs while you stay in control.',
  onboardingStep1:
    '1. Click the Mexerica icon in Chrome’s toolbar to open the side panel on any tab.',
  onboardingStep2: '2. Sign in to Mexerica Cloud or point to your self-hosted server URL.',
  onboardingStep3:
    '3. Choose whether to approve each step or run automatically with sensitive-field protection.',
  onboardingDone: 'Open settings and connect',
  micTitle: 'Microphone access — Mexerica',
  micGranted: 'Microphone enabled! Return to the side panel to record voice messages.',
  micDenied: 'Permission denied. Allow microphone access in Chrome settings for this extension.',
}

export type MessageKey = keyof typeof PT_BR

let activeLocale: 'pt-BR' | 'en' = 'pt-BR'

export function setLocale(pref: LanguagePref): 'pt-BR' | 'en' {
  if (pref === 'pt-BR' || pref === 'en') {
    activeLocale = pref
  } else {
    const ui =
      typeof chrome !== 'undefined' && chrome.i18n?.getUILanguage
        ? chrome.i18n.getUILanguage()
        : typeof navigator !== 'undefined'
          ? navigator.language
          : 'pt-BR'

    activeLocale = ui.toLowerCase().startsWith('pt') ? 'pt-BR' : 'en'
  }

  return activeLocale
}

export function currentLocale(): 'pt-BR' | 'en' {
  return activeLocale
}

export function t(key: MessageKey, vars?: Record<string, string | number>): string {
  const table = activeLocale === 'pt-BR' ? PT_BR : EN
  let text: string = table[key]

  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replace(`{${k}}`, String(v))
    }
  }

  return text
}
