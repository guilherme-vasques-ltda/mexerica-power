// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { LanguagePref } from './storage'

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
  conversation: 'Conversa',
  newChat: 'Nova conversa',
  modelRuntime: 'Motor / Modelo',
  runtimeLabel: 'Motor',
  modelLabel: 'Modelo',
  runtimeAuto: 'Motor: Automático',
  modelAuto: 'Modelo: Padrão',
  prefsToggle: 'Preferências',
  composerPlaceholder: 'Pergunte sobre esta página ou peça uma tarefa no navegador…',
  send: 'Enviar',
  stop: 'Parar',
  usePage: 'Usar página',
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
  driverAskDesc: 'Pede sua aprovação antes de cada clique ou preenchimento.',
  driverAuto: 'Automático',
  driverAutoDesc: 'Executa direto e pausa apenas em senhas, cartões e 2FA.',
  driverReadOnly: 'Somente leitura',
  driverReadOnlyDesc: 'Apenas lê a página e DevTools sem interagir.',
  bgGroup: 'Abas em grupo',
  bgGroupDesc: 'Mantém as tarefas em um grupo colorido nesta janela.',
  bgWindow: 'Janela dedicada',
  bgWindowDesc: 'Abre uma janela separada em segundo plano.',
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
  optionsTitle: 'Configurações',
  optionsSubtitle: 'Personalize como o Mexerica atua no seu Chrome.',
  diagnosticsTitle: 'Diagnóstico técnico',
  copyDiagnostics: 'Copiar diagnóstico',
  copied: 'Copiado!',
  save: 'Salvar alterações',
  saved: 'Salvo',
  themeLabel: 'Aparência',
  themeSystem: 'Sistema',
  themeLight: 'Claro (Creme)',
  themeDark: 'Escuro (Ardósia)',
  langLabel: 'Idioma',
  driverModeLabel: 'Controle do navegador',
  bgModeLabel: 'Abas em segundo plano',
  notifyLabel: 'Notificar quando precisar de aprovação',
  notifyDesc: 'Mostra um aviso do sistema se o painel estiver em segundo plano.',
  openSettings: 'Configurações',
  emptyChatTitle: 'Como posso ajudar nesta aba?',
  emptyChatBody:
    'Anexe o conteúdo desta página, marque pontos na tela ou peça uma tarefa direta no navegador.',
  annotateBarHint: 'Clique nos elementos para marcar (#1..#10) • Esc sai',
  annotateCapture: 'Anexar ao chat',
  annotateCancel: 'Cancelar',
  annotateNotePlaceholder: 'O que mudar ou analisar aqui?',
  onboardingHeroTitle: 'Seu Mexerica, direto no Chrome.',
  onboardingHeroLead:
    'Entre com sua conta Mexerica para conversar ao lado de qualquer site, anotar telas e automatizar tarefas com segurança.',
  onboardingFeat1Title: 'Painel lateral em qualquer aba',
  onboardingFeat1Desc: 'Converse com contexto da página, envie áudio transcrito e arquivos.',
  onboardingFeat2Title: 'Anotação visual com pins',
  onboardingFeat2Desc: 'Marque pontos na interface e envie o print anotado direto pro chat.',
  onboardingFeat3Title: 'Controle seguro em segundo plano',
  onboardingFeat3Desc: 'Abas separadas que não roubam seu foco, com trava em senhas e cartões.',
  onboardingReadyTitle: 'Tudo pronto!',
  onboardingReadyBody:
    'Sua conta Mexerica já está conectada. Clique no ícone do Mexerica na barra do Chrome para abrir o painel lateral em qualquer site.',
  onboardingPinTip:
    'Dica: clique no ícone de extensões (quebra-cabeça) na barra do Chrome e fixe o Mexerica para acesso rápido.',
  onboardingOpenSettings: 'Abrir configurações',
  micTitle: 'Permissão de microfone',
  micGranted: 'Microfone liberado! Você já pode voltar para o painel lateral e gravar áudio.',
  micDenied: 'Permissão negada. Libere o microfone nas configurações do Chrome para esta extensão.',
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
  conversation: 'Conversation',
  newChat: 'New chat',
  modelRuntime: 'Runtime / Model',
  runtimeLabel: 'Runtime',
  modelLabel: 'Model',
  runtimeAuto: 'Runtime: Automatic',
  modelAuto: 'Model: Default',
  prefsToggle: 'Preferences',
  composerPlaceholder: 'Ask about this page or request a browser task…',
  send: 'Send',
  stop: 'Stop',
  usePage: 'Use page',
  annotate: 'Annotate',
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
  driverAskDesc: 'Asks for your approval before every click or form input.',
  driverAuto: 'Automatic',
  driverAutoDesc: 'Runs directly and pauses only for passwords, cards, and 2FA.',
  driverReadOnly: 'Read only',
  driverReadOnlyDesc: 'Reads pages and DevTools without interacting.',
  bgGroup: 'Tab group',
  bgGroupDesc: 'Keeps background work in a color-coded tab group.',
  bgWindow: 'Dedicated window',
  bgWindowDesc: 'Opens a separate unfocused browser window.',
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
  optionsTitle: 'Settings',
  optionsSubtitle: 'Customize how Mexerica works inside Chrome.',
  diagnosticsTitle: 'Technical diagnostics',
  copyDiagnostics: 'Copy diagnostics',
  copied: 'Copied!',
  save: 'Save changes',
  saved: 'Saved',
  themeLabel: 'Appearance',
  themeSystem: 'System',
  themeLight: 'Light (Cream)',
  themeDark: 'Dark (Slate)',
  langLabel: 'Language',
  driverModeLabel: 'Browser control',
  bgModeLabel: 'Background tabs',
  notifyLabel: 'Notify when approval is needed',
  notifyDesc: 'Shows a desktop notification if the panel is in the background.',
  openSettings: 'Settings',
  emptyChatTitle: 'How can I help on this tab?',
  emptyChatBody:
    'Attach this page’s context, pin elements on screen, or ask for a task directly in the browser.',
  annotateBarHint: 'Click elements to pin (#1..#10) • Esc exits',
  annotateCapture: 'Attach to chat',
  annotateCancel: 'Cancel',
  annotateNotePlaceholder: 'What should be checked or changed here?',
  onboardingHeroTitle: 'Your Mexerica, right in Chrome.',
  onboardingHeroLead:
    'Sign in with your Mexerica account to chat beside any website, annotate screens, and run browser tasks safely.',
  onboardingFeat1Title: 'Side Panel on every tab',
  onboardingFeat1Desc: 'Chat with page context, transcribed voice messages, and file uploads.',
  onboardingFeat2Title: 'Visual screen annotations',
  onboardingFeat2Desc: 'Drop pins on UI elements and attach the composited screenshot to chat.',
  onboardingFeat3Title: 'Safe background control',
  onboardingFeat3Desc:
    'Separate tabs that never steal focus, with automatic sensitive-field guards.',
  onboardingReadyTitle: 'You’re all set!',
  onboardingReadyBody:
    'Your Mexerica account is connected. Click the Mexerica icon in Chrome’s toolbar to open the side panel on any site.',
  onboardingPinTip:
    'Tip: click the extensions puzzle icon in Chrome’s toolbar and pin Mexerica for one-click access.',
  onboardingOpenSettings: 'Open settings',
  micTitle: 'Microphone access',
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
