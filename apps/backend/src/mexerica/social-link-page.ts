import { BRAND_NAME } from '@/mexerica/brand'

export const SOCIAL_LINK_CONFIRM_PATH = '/auth/social/confirm-link'
export const SOCIAL_LINK_COOKIE = '__Host-mexerica-social-link'
export const SOCIAL_LINK_CAPABILITY = 'X-Mexerica-Social-Link-Code'

const copies = {
  'pt-BR': {
    title: 'Confirme seu e-mail',
    instructions:
      'Digite o código de 6 dígitos que enviamos ao e-mail da sua conta para conectar esta forma de entrar.',
    code: 'Código por e-mail',
    confirm: 'Confirmar e conectar',
    invalid: 'O código está incorreto ou expirou.',
    restart: 'Não foi possível confirmar a ligação. Comece de novo para receber outro código.',
    cooldown:
      'Aguarde antes de pedir outro código. Depois, volte ao app ou à página de entrada e tente novamente.',
    back: 'Voltar para a página de entrada',
    native: 'Se você começou pelo app, volte a ele e tente de novo.',
    done: 'Forma de entrar conectada',
    return: 'Você já entrou na sua conta.',
    mfa: 'A forma de entrar foi conectada. Volte ao app e confirme o segundo fator para entrar.',
    subject: `Código para conectar uma forma de entrar no ${BRAND_NAME}`,
    email: (code: string) =>
      `Use o código ${code} para confirmar a ligação. Você tem até 5 minutos. Se não pediu para conectar uma forma de entrar, ignore este e-mail.`,
  },
  en: {
    title: 'Confirm your email',
    instructions:
      'Enter the 6-digit code we sent to your account email to connect this sign-in method.',
    code: 'Email code',
    confirm: 'Confirm and connect',
    invalid: 'The code is incorrect or has expired.',
    restart: 'We could not confirm the connection. Start again to get another code.',
    cooldown:
      'Wait before requesting another code. Then return to the app or sign-in page and try again.',
    back: 'Back to sign-in',
    native: 'If you started from the app, go back to it and try again.',
    done: 'Sign-in method connected',
    return: 'You are signed in to your account.',
    mfa: 'The sign-in method is connected. Go back to the app and confirm your second factor to sign in.',
    subject: `Code to connect a sign-in method to ${BRAND_NAME}`,
    email: (code: string) =>
      `Use code ${code} to confirm this connection. You have up to 5 minutes. If you did not request this connection, ignore this email.`,
  },
  es: {
    title: 'Confirma tu correo electrónico',
    instructions:
      'Introduce el código de 6 dígitos que enviamos al correo de tu cuenta para conectar este método de inicio de sesión.',
    code: 'Código por correo',
    confirm: 'Confirmar y conectar',
    invalid: 'El código es incorrecto o ha caducado.',
    restart: 'No pudimos confirmar la vinculación. Vuelve a empezar para recibir otro código.',
    cooldown:
      'Espera antes de pedir otro código. Luego vuelve a la aplicación o a la página de inicio de sesión e inténtalo de nuevo.',
    back: 'Volver al inicio de sesión',
    native: 'Si empezaste desde la aplicación, vuelve a ella e inténtalo de nuevo.',
    done: 'Método de inicio de sesión conectado',
    return: 'Ya has iniciado sesión en tu cuenta.',
    mfa: 'El método está conectado. Vuelve a la aplicación y confirma el segundo factor para iniciar sesión.',
    subject: `Código para conectar un método de inicio de sesión con ${BRAND_NAME}`,
    email: (code: string) =>
      `Usa el código ${code} para confirmar la vinculación. Tienes hasta 5 minutos. Si no solicitaste esta vinculación, ignora este correo.`,
  },
}

function language(acceptLanguage = ''): keyof typeof copies {
  const preferred = acceptLanguage
    .split(',')
    .map((value) => {
      const [tag, weight] = value.trim().toLowerCase().split(';q=')

      return { tag: tag?.split('-')[0], weight: weight === undefined ? 1 : Number(weight) }
    })
    .sort((a, b) => b.weight - a.weight)
  const match = preferred.find(
    ({ tag, weight }) => weight > 0 && (tag === 'pt' || tag === 'en' || tag === 'es'),
  )

  return match?.tag === 'en' || match?.tag === 'es' ? match.tag : 'pt-BR'
}

export function socialLinkEmail(acceptLanguage?: string) {
  const copy = copies[language(acceptLanguage)]

  return (code: string) => ({ subject: copy.subject, text: copy.email(code) })
}

export function socialLinkResultPage(acceptLanguage: string | undefined, needsMfa = false) {
  const lang = language(acceptLanguage)
  const copy = copies[lang]

  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${copy.done} · ${BRAND_NAME}</title></head><body><main><h1>${copy.done}</h1><p>${needsMfa ? copy.mfa : copy.return}</p></main></body></html>`
}

export function socialLinkPage(
  acceptLanguage: string | undefined,
  mode: 'entry' | 'invalid' | 'restart' | 'cooldown',
) {
  const lang = language(acceptLanguage)
  const copy = copies[lang]
  const form = `<form action="${SOCIAL_LINK_CONFIRM_PATH}" method="post"><label for="code">${copy.code}</label><input id="code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" enterkeyhint="done" pattern="[0-9]{6}" maxlength="6" required${mode === 'invalid' ? ' aria-invalid="true" aria-describedby="error" autofocus' : ''}><button type="submit">${copy.confirm}</button></form>`
  const error = mode === 'invalid' ? `<p id="error" role="alert">${copy.invalid}</p>` : ''
  const content =
    mode === 'restart' || mode === 'cooldown'
      ? `<p role="alert">${copy[mode]}</p>`
      : `<p>${copy.instructions}</p>${error}${form}`

  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${copy.title} · ${BRAND_NAME}</title><style>html{color-scheme:light dark}body{font:18px system-ui;max-width:360px;margin:12vh auto;padding:24px}form{display:grid;gap:12px;margin:24px 0}input,button{font:inherit;padding:12px;border:1px solid;border-radius:8px}input{min-width:0}a{color:inherit}[role=alert]{font-weight:600}</style></head><body><main><h1>${copy.title}</h1>${content}<p><a href="/auth/social/login">${copy.back}</a></p><p>${copy.native}</p></main></body></html>`
}
