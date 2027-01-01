import { BRAND_NAME } from './brand'

export const browserLanguage = 'pt-BR'

export const browserFavicon =
  '<link rel="icon" type="image/png" href="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAABiklEQVR4nKRSO0gDQRSct/GixliJ4gdUBMFPJRYGWxEUC23UgGIVFcEm4A8RTGMRRcXGwg/YqGBjqY1gE4Kg1oJNCokIEQwhJ5rcrhvDhct5JoG85u3Om5mdXZahyCoplDhx6BqHYAMEVAsmdk89wZuCDSYPes9lc4PSeyH4uj5jecVHLo8UuvW9EOLybPruAbmuIHzNZd9O3qJp3LmY1FaiNiaFSIL4nqKUrRm5ZBar/qZ5AWzLiV3H4mCBRyU2OuCNvJr5WQbxzaYN2VZhlQriuUKo3bQciRnxzBt8+hv7/hOnT6LWODn2zXjGgBPGkKekybjwZT88M2Ts+E2S4Bg8jiMQSoJzgeETFVdPCZ2lfJXXtxoNSgz276lWrjDMuhS01TAwRpjpUdDVYMvQSu32N+sEoHt9NdJpR5UjPRpqV1BbyfSUIfKGPiwNHGpiJ0VAjhKkzZmxjAH5wqqNa/1yGfwjFIjKHzjlXHq5Ns/IgkzqVuOQ7P1EqJPArcOmXdBCOAKLIhRZPwAAAP//YU9bqwAAAAZJREFUAwB8uX36mv2tbAAAAABJRU5ErkJggg==">'

export const browserCopy = {
  product: BRAND_NAME,
  open: 'Abrir Mexerica',
  connect: 'Conectar',
  continue: 'Continuar',
  continueWith: (provider: string) => `Continuar com ${provider}`,
  callback: {
    heading: 'Voltando ao Mexerica…',
    instructions: 'Você pode fechar esta janela. Se o app não abriu, use o botão abaixo.',
  },
  github: {
    heading: 'Conectar o GitHub ao Mexerica',
    instructions: (team: string, account: string) =>
      `Dar à equipe <strong>${team}</strong> no Mexerica acesso à instalação do app do GitHub em <strong>${account}</strong>? Só continue se você iniciou a conexão nessa equipe.`,
  },
  invite: {
    title: 'Convite para a equipe · Mexerica',
    heading: (team: string) =>
      team ? `Entre na equipe <b>${team}</b> no Mexerica` : 'Entre na sua equipe no Mexerica',
    instructions:
      'Abra o Mexerica na área de trabalho e entre com o e-mail que recebeu o convite. Se ainda não tiver o app, peça o instalador a quem enviou o convite.',
  },
  conversation: {
    title: 'Abrir conversa · Mexerica',
    heading: 'Abrindo a conversa no Mexerica…',
    instructions:
      'Se o app não abriu, use o botão abaixo. Você precisa ter o Mexerica instalado neste aparelho e entrar com a sua conta.',
  },
  oauth: {
    title: 'Autorizar · Mexerica',
    heading: 'Autorizar acesso',
    appFallback: 'Um app',
    wantsAccess: (app: string) => `<b>${app}</b> quer se conectar à sua conta do Mexerica.`,
    scope: (scope: string) =>
      `Permissão: <b>${scope}</b> — conversar com o Agente, responder a perguntas, aprovar ações em seu nome e iniciar trabalhos que podem agir sem pedir confirmação.`,
    returnsHere: 'O código volta para um app <b>neste computador</b>.',
    returnsTo: (host: string) => `O código vai para <b>${host}</b>.`,
    unverified: 'App não verificado. Só continue se você iniciou esta conexão.',
    email: 'E-mail',
    send: 'Enviar código',
    code: 'Código de verificação',
    authorize: 'Autorizar',
    sending: 'Enviando…',
    sent: 'Código enviado',
    retry: 'Não foi possível enviar. Tente de novo.',
    disposable: 'Endereços de e-mail temporários não são aceitos. Use outro endereço de e-mail.',
    sessionError: 'Não foi possível verificar sua sessão. Entre com seu e-mail para continuar.',
    codeError: 'Código incorreto ou expirado. Peça um novo código e tente de novo.',
    mfaInstructions: 'Use o código do autenticador ou um código de recuperação.',
    mfaCode: 'Código de autenticação',
    mfaError: (code: string) =>
      code === 'mfa_challenge_expired'
        ? 'Esta entrada expirou. Entre novamente.'
        : 'Não foi possível confirmar o código de autenticação.',
    signInAgain: 'Entrar novamente',
    requestError: 'Não foi possível autorizar o acesso no Mexerica. Volte ao app e tente de novo.',
    signedInAs: (email: string) => `Você entrou como <b>${email}</b>`,
    switchAccount: 'Usar outra conta',
  },
  social: {
    heading: 'Entrar no Mexerica',
    instructions: 'Use o mesmo provedor que você usou para criar sua conta.',
    success: 'Você entrou no Mexerica',
    return: 'Você entrou na sua conta. Pronto — pode fechar esta janela.',
    openApp: 'Abrir o Mexerica',
    failure: 'Problema ao entrar',
    tryAgain: 'Tentar de novo',
    backToApp: 'Voltar ao app do Mexerica',
    failureInstructions: 'Se você começou pelo app, volte a ele e entre de novo.',
    failureReason: (code: string) =>
      ({
        invalid_state: 'A entrada expirou. Tente de novo.',
        invalid_handle: 'Comece a entrada de novo pelo app.',
        sign_in_failed:
          'Não foi possível entrar. Use o mesmo jeito de entrar da sua conta ou tente de novo.',
        disposable_email_not_allowed:
          'Endereços de e-mail temporários não são aceitos. Use outro endereço de e-mail.',
        google_signup_needs_code:
          'Para criar uma conta nova com o Google, use um e-mail @gmail.com. Com outro e-mail, entre com o código enviado a ele e conecte o Google em Configurações.',
        account_exists:
          'Já existe uma conta com este e-mail. Entre com o código enviado a ele e conecte o Google em Configurações › Google.',
        google_already_linked: 'O Google já está conectado a esta conta.',
        google_email_mismatch: 'Use a conta do Google com o mesmo e-mail da sua conta do Mexerica.',
        google_in_use: 'Esta conta do Google já está conectada a outra conta do Mexerica.',
      })[code] ?? 'Não foi possível entrar. Tente de novo.',
  },
  device: {
    heading: 'Aprovar entrada no Mexerica',
    clientName: (name: string) => (name === 'Nuphos CLI' ? 'Mexerica CLI' : name),
    switchAccount: (provider: string) => `Usar outra conta de ${provider}`,
    signInFirst: 'Entre e depois digite o código que aparece no terminal.',
    signedInAs: (email: string) => `Você entrou como ${email}`,
    codeError: 'O código está incorreto ou expirou.',
    request: (client: string, source: string, email: string) => {
      const origin = source ? ` de ${source}` : ''

      return `<b>${client}</b>${origin} quer entrar no Mexerica como <b>${email}</b>.`
    },
    code: 'Código',
    instructions:
      'O terminal vai entrar com a sua conta. Esta página não emite tokens para agentes. Só aprove códigos que você solicitou.',
    mfaInstructions:
      'Para aprovar esta entrada, digite o código do autenticador ou um código de recuperação.',
    mfaLocked: 'Muitas tentativas. Espere 15 minutos e tente de novo.',
    approve: 'Aprovar',
    deny: 'Recusar',
    denied: 'Entrada recusada. O terminal não vai entrar na sua conta.',
    approved: 'Entrada aprovada. Volte ao terminal.',
  },
}
