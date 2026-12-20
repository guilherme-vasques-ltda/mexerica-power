import {
  internalMailHost,
  isPrivateKey,
  mailAuthPath,
  mailEntropyPath,
  mailTokenShape,
  opaqueMailSegment,
  privateMailPath,
  redirectMailKey,
} from './mail-link-auth'

const MAX_URL = 4096
const REDIRECT_PATH = /(?:^|\/)(?:redirect(?:or)?|out|click|url|go|r)(?:\/|$)/iu
const FILE_SHARE =
  /(?:^|\/)(?:private|share|sharing|download|invite|invitation|grant-access)(?:\/|$)/iu

type LinkScanContext = { origin: string; depth: number; messageAuth: boolean }

const UNSAFE_URL = /[\p{White_Space}\p{Cf}\p{Cc}\\<>"`]|&(?:#|[a-z][a-z\d]*;)/iu

export function decodeMailUrlComponent(component: string): string | undefined {
  let value = component

  for (let i = 0; i < 2 && /%[\da-f]{2}/iu.test(value); i++) {
    try {
      value = decodeURIComponent(value)
    } catch {
      return undefined
    }
  }

  return /%[\da-f]{2}/iu.test(value) ? undefined : value
}

function privateDestination(path: string, authRoute: boolean, messageAuth: boolean): boolean {
  return (
    privateMailPath(path) ||
    path.split('/').some((part) => {
      const decoded = decodeMailUrlComponent(part)

      return (
        decoded === undefined ||
        mailTokenShape(decoded, authRoute || messageAuth) ||
        (authRoute && opaqueMailSegment(decoded))
      )
    })
  )
}

function resolveRedirect(value: string, { origin, depth, messageAuth }: LinkScanContext): boolean {
  if (depth >= 2) return false
  let absolute = value

  if (value.startsWith('//')) absolute = `https:${value}`
  else if (value.startsWith('/')) absolute = origin + value
  const resolved = classify(absolute, depth + 1, messageAuth)

  return (
    resolved !== undefined && (resolved.origin === origin || !internalMailHost(resolved.hostname))
  )
}

function privateParameter(
  key: string,
  value: string,
  path: string,
  messageAuth: boolean,
  redirect: boolean,
): boolean {
  const authRoute = mailAuthPath(path)
  const contextual = messageAuth || mailEntropyPath(path)

  return (
    isPrivateKey(key) ||
    mailTokenShape(key, contextual) ||
    mailTokenShape(value, contextual && !redirect) ||
    privateMailPath(value) ||
    (authRoute && opaqueMailSegment(value) && !redirect) ||
    (/^(?:code|state)$/iu.test(key) && (authRoute || FILE_SHARE.test(path)))
  )
}

function privateParams(
  query: string,
  path: string,
  context: LinkScanContext,
  redirect = false,
): boolean {
  let destination = false

  for (const pair of query.split(/[&;]/u)) {
    const i = pair.indexOf('=')

    const key = decodeMailUrlComponent(i < 0 ? pair : pair.slice(0, i))?.normalize('NFKC')
    const value = i < 0 ? '' : decodeMailUrlComponent(pair.slice(i + 1))

    if (key === undefined || value === undefined || /[\p{Cc}\p{Cf}]/u.test(key + value)) return true
    const followsRedirect = redirectMailKey(key) || /^https?:\/\//iu.test(value)

    if (privateParameter(key, value, path, context.messageAuth, followsRedirect)) return true
    if (!followsRedirect) continue
    if (!resolveRedirect(value, context)) return true
    destination = true
  }

  return redirect && REDIRECT_PATH.test(path) && !destination
}

function privateFragment(fragment: string, path: string, context: LinkScanContext): boolean {
  const authRoute = mailAuthPath(path)
  const question = fragment.indexOf('?')
  const route = question < 0 ? fragment : fragment.slice(0, question)
  const params = question < 0 ? fragment : fragment.slice(question + 1)
  const fragmentAuth = authRoute || mailAuthPath(route)
  const parameterPath = question < 0 || authRoute ? path : route || path

  return (
    privateDestination(route, fragmentAuth, context.messageAuth || mailEntropyPath(route)) ||
    mailTokenShape(fragment) ||
    privateParams(params, parameterPath, context)
  )
}

function publicWebUrl(value: string): URL | undefined {
  if (value.length > MAX_URL || UNSAFE_URL.test(value) || !/^https?:\/\/[^/?#]/iu.test(value))
    return undefined
  const url = URL.parse(value)

  if (!url?.hostname || url.username || url.password || /^https?:\/\/[^/?#]*@/iu.test(value))
    return undefined

  return url
}

function classify(value: string, depth: number, messageAuth: boolean): URL | undefined {
  const url = publicWebUrl(value)

  if (!url) return undefined
  const path = decodeMailUrlComponent(url.pathname)
  const fragment = decodeMailUrlComponent(url.hash.slice(1))

  if (path === undefined || fragment === undefined) return undefined
  const authRoute = mailAuthPath(path)
  const context = { origin: url.origin, depth, messageAuth }

  if (
    privateDestination(url.pathname, authRoute, messageAuth || mailEntropyPath(path)) ||
    privateMailPath(path)
  )
    return undefined
  if (privateParams(url.search.slice(1), path, context, true)) return undefined

  if (privateFragment(fragment, path, context)) return undefined

  return url
}

export const classifyMailUrl = (value: string, messageAuth = false) =>
  classify(value, 0, messageAuth)
