import { shannonEntropy } from '@/lib/secrets/nuphos-rule'
import { redactTokenShapesSync } from '@/lib/secrets/scan'

const AUTH_PATH =
  /(?:^|\/)(?:oauth2?|oidc|sso|authorize|callback|login|signin|sign-in|verify-email)(?:\/|$)/iu
const SESSION_PATH = /(?:^|\/)(?:auth|magic|session)(?:\/|$)/iu
const OPAQUE_SEGMENT = /^[a-z\d+_.~/-]{16,}={0,2}$/iu
const PUBLIC_SLUG = /^[a-z]+(?:-[a-z]+){2,}$/iu

export const mailAuthPath = (path: string) => AUTH_PATH.test(path) || SESSION_PATH.test(path)
// A bare /verify is also used for commercial codes. Only token entropy extends to it.
export const mailEntropyPath = (path: string) =>
  mailAuthPath(path) || /(?:^|\/)verify(?:\/|$)/iu.test(path)
export const opaqueMailSegment = (value: string) =>
  OPAQUE_SEGMENT.test(value) && !PUBLIC_SLUG.test(value)

export function opaqueMailDestination(route: string, query: URLSearchParams): boolean {
  const segments = route.split(/[/#?&=]/u)

  for (const value of query.values()) segments.push(value)

  return segments.some(
    (value) =>
      opaqueMailSegment(value) ||
      (/^[a-z\d_-]{8,}$/iu.test(value) && /[a-z]/iu.test(value) && /\d/u.test(value)),
  )
}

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
  'verifique sua conta',
  'verifique seu email',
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

const SHORT_ACCESS_LABELS = new Set([
  'sign in',
  'log in',
  'entrar',
  'acessar',
  'verify email',
  'verify email address',
  'confirmar',
])

export function shortMailAccessLabel(value: string): boolean {
  return SHORT_ACCESS_LABELS.has(
    fold(value)
      .replace(/[^a-z0-9]+/gu, ' ')
      .trim(),
  )
}

export function mailTokenShape(value: string, contextual = false): boolean {
  if (redactTokenShapesSync(value) !== value) return true
  if (!contextual) return false

  return [...value.matchAll(/[a-z\d+/_-]{24,}/giu)].some(([token]) => {
    if (PUBLIC_SLUG.test(token)) return false
    const hex = /^[a-f\d]+$/iu.test(token)

    return shannonEntropy(token) >= (hex ? 3.15 : 3.8)
  })
}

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

export function internalMailHost(host: string): boolean {
  return (
    /(?:^|\.)(?:localhost|local|internal)\.?$/iu.test(host) ||
    /^(?:0|10|127|169\.254|172\.(?:1[6-9]|2\d|3[01])|192\.168)\./u.test(host) ||
    /^\[(?:::|f[cd]|fe[89ab])/iu.test(host) ||
    !host.includes('.')
  )
}
