const PRIVATE_KEYS = new Set([
  'accesstoken',
  'auth',
  'authtoken',
  'authcode',
  'authkey',
  'token',
  'idtoken',
  'refreshtoken',
  'logintoken',
  'resettoken',
  'resetkey',
  'magictoken',
  'magiclinktoken',
  'verificationtoken',
  'confirmtoken',
  'actiontoken',
  'session',
  'sessionid',
  'sessionkey',
  'sessiontoken',
  'sid',
  'otp',
  'oobcode',
  'ticket',
  'signature',
  'sig',
  'signed',
  'policy',
  'keypairid',
  'sastoken',
  'password',
  'senha',
  'apikey',
  'sso',
  'samlresponse',
  'jwt',
])
const REDIRECT_KEYS = new Set([
  'redirect',
  'redirecturl',
  'redirecturi',
  'redirectto',
  'continue',
  'next',
  'dest',
  'destination',
  'return',
  'returnto',
  'returnurl',
  'target',
  'url',
  'u',
])

function fold(value: string): string {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
}

const ACCESS_PATH = [
  'reset password',
  'reset pass',
  'reset pwd',
  'resetpassword',
  'password reset',
  'password recovery',
  'redefinir senha',
  'redefinir a senha',
  'recuperar senha',
  'recuperar a senha',
  'esqueci minha senha',
  'alterar senha',
  'magic link',
  'magic login',
  'passwordless',
  'login token',
  'login link',
  'sign in link',
  'sign in token',
  'signin link',
  'signin token',
  'confirm access',
  'confirm account',
  'confirm email',
  'verify access',
  'verify account',
  'verify email',
  'confirmar acesso',
  'confirmacao de acesso',
  'confirmar conta',
  'verificar acesso',
  'verificar conta',
  'acesso magico',
  'login sem senha',
  'acesso sem senha',
  'accept invitation',
]
const ACCESS_LABEL = [
  'reset password',
  'reset your password',
  'sign in to your account',
  'sign in without a password',
  'log in to your account',
  'log in without a password',
  'confirm access',
  'confirm your access',
  'confirm your account',
  'confirm your email',
  'verify your identity',
  'verify your account',
  'verify your email',
  'magic link',
  'redefinir senha',
  'redefinir a senha',
  'redefinir sua senha',
  'recuperar senha',
  'recuperar a senha',
  'recuperar sua senha',
  'confirmar acesso',
  'confirmar o acesso',
  'confirmar seu acesso',
  'confirmar conta',
  'acessar a conta',
  'acessar sua conta',
  'entrar na conta',
  'entrar sem senha',
  'link magico',
]

function hasAccessPhrase(value: string, phrases: readonly string[]): boolean {
  const words = ` ${fold(value)
    .replace(/[^a-z0-9]+/gu, ' ')
    .trim()} `

  return phrases.some((phrase) => words.includes(` ${phrase} `))
}

export function isPrivateKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[_-]/gu, '')

  return (
    PRIVATE_KEYS.has(normalized) ||
    /^x(?:amz|goog)(?:signature|credential|securitytoken)$/u.test(normalized)
  )
}

export const privateMailLabel = (value: string) => hasAccessPhrase(value, ACCESS_LABEL)
export const privateMailPath = (value: string) => hasAccessPhrase(value, ACCESS_PATH)
export const redirectMailKey = (key: string) =>
  REDIRECT_KEYS.has(key.toLowerCase().replace(/[_-]/gu, ''))
