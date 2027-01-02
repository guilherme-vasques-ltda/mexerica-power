// MEP-1564: credentials the person authorizes for one fixed destination. The value is kept in the
// computer's credential store and never comes back; only this metadata is listed or edited.
export const CREDENTIAL_NAME = /^[A-Z][A-Z0-9_]{0,63}$/u
export const CREDENTIAL_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const
export const MAX_CREDENTIAL_VALUE = 4096
export const MAX_CREDENTIALS = 50

export type CredentialMethod = (typeof CREDENTIAL_METHODS)[number]

/** How the value reaches the destination: `Authorization: Bearer`, or the named header. */
export type CredentialDelivery = { kind: 'bearer' } | { kind: 'header'; name: string }

export type CredentialMeta = {
  name: string
  origin: string
  methods: CredentialMethod[]
  pathPrefix: string
  delivery: CredentialDelivery
  active: boolean
}

/** What the person sends to save one; `value` is optional when only the rules change. */
export type CredentialInput = Omit<CredentialMeta, 'active'> & { value?: string; active?: boolean }

export type AgentCredentialsWindowApi = {
  mexericaAgentCredentialsList(): Promise<CredentialMeta[]>
  mexericaAgentCredentialsSave(input: CredentialInput): Promise<CredentialMeta[]>
  mexericaAgentCredentialsSetActive(name: string, active: boolean): Promise<CredentialMeta[]>
  mexericaAgentCredentialsRemove(name: string): Promise<CredentialMeta[]>
}

const HEADER_NAME = /^[A-Za-z][A-Za-z0-9-]{0,63}$/u
const BLOCKED_HEADERS = new Set([
  'host',
  'content-length',
  'content-type',
  'transfer-encoding',
  'connection',
  'cookie',
  'set-cookie',
  'proxy-authorization',
  'upgrade',
  'accept-encoding',
])

const PRIVATE_NAME =
  /(^|\.)(localhost|local|internal|lan|home|corp|intranet|test|invalid|example)$/iu

/** An exact public `https://host[:port]` origin: no wildcard, no address, no path. */
export function parseOrigin(value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : ''
  let url: URL

  try {
    url = new URL(text)
  } catch {
    throw new Error('Enter the address, starting with https://.')
  }
  const host = url.hostname

  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/' ||
    text.replace(/\/$/u, '') !== url.origin ||
    host.includes('*') ||
    host.startsWith('[') ||
    /^[\d.]+$/u.test(host) ||
    !host.includes('.') ||
    PRIVATE_NAME.test(host)
  )
    throw new Error('Enter only a public address, such as https://api.example.com.')

  return url.origin
}

function trimSlashes(text: string): string {
  let end = text.length

  while (end > 1 && text[end - 1] === '/') end -= 1

  return text.slice(0, end)
}

export function parsePathPrefix(value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : ''

  if (
    !text.startsWith('/') ||
    text.startsWith('//') ||
    text.length > 200 ||
    /[\\?#\s]|%2e|%2f|%5c|\.\./iu.test(text) ||
    // eslint-disable-next-line no-control-regex -- control characters are refused
    /[\u0000-\u001f\u007f]/u.test(text)
  )
    throw new Error('Enter a path that starts with /, such as /v1.')

  return text.length > 1 ? trimSlashes(text) : text
}

export function parseDelivery(value: unknown): CredentialDelivery {
  const { kind, name } = (value ?? {}) as { kind?: unknown; name?: unknown }

  if (kind === 'bearer') return { kind: 'bearer' }
  if (
    kind === 'header' &&
    typeof name === 'string' &&
    HEADER_NAME.test(name) &&
    !BLOCKED_HEADERS.has(name.toLowerCase())
  )
    return { kind: 'header', name }
  throw new Error('Choose how the key is sent.')
}

export function parseMethods(value: unknown): CredentialMethod[] {
  const list = Array.isArray(value) ? (value as unknown[]) : []
  const methods = CREDENTIAL_METHODS.filter((method) => list.includes(method))

  if (methods.length === 0 || methods.length !== new Set(list).size)
    throw new Error('Choose at least one method.')

  return methods
}

export function parseCredentialMeta(value: unknown, active = true): CredentialMeta {
  const input = (value ?? {}) as Record<string, unknown>

  if (typeof input.name !== 'string' || !CREDENTIAL_NAME.test(input.name))
    throw new Error('Use a name in capital letters, digits and _, such as BILLING_API.')

  return {
    name: input.name,
    origin: parseOrigin(input.origin),
    methods: parseMethods(input.methods),
    pathPrefix: parsePathPrefix(input.pathPrefix),
    delivery: parseDelivery(input.delivery),
    active: typeof input.active === 'boolean' ? input.active : active,
  }
}
