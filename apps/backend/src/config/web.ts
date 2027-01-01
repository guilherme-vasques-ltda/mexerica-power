// The web client: what the API needs to know about it, and what its own server runs on. That server
// loads this file alone, never `config.ts`, so it needs no database password.
import { bool, boundedInt, optional, required } from './env'
import { parseClientIpSource } from './core'

const origin = () => optional('MEXERICA_WEB_ORIGIN')?.replace(/\/$/, '')

/** The key of the signed address; unset is fine for the API, short never is. */
function ipKey() {
  const key = optional('MEXERICA_WEB_IP_KEY')

  if (key !== undefined && key.length < 32)
    throw new Error('MEXERICA_WEB_IP_KEY needs at least 32 characters')

  return key
}

/** What the API reads. Unset, nothing about the API changes. */
export function webConfig() {
  return {
    enabled: bool('MEXERICA_WEB', false),
    origin: origin(),
    // Signs the visitor's address from the page's server to the API.
    ipKey: ipKey(),
  }
}

/** Hosts many customers share: naming one would let in anybody's files. */
const SHARED_STORAGE = new RegExp(
  `^(?:${[
    String.raw`s3[a-z0-9.-]*\.amazonaws\.com(?:\.cn)?`,
    String.raw`storage\.(?:googleapis|cloud\.google)\.com`,
    String.raw`(?:s3[a-z0-9.-]*|f\d+)\.backblazeb2\.com`,
    String.raw`s3[a-z0-9.-]*\.(?:wasabisys\.com|scw\.cloud)`,
    String.raw`[a-z0-9-]+\.(?:digitaloceanspaces|linodeobjects|contabostorage|your-objectstorage|vultrobjects)\.com`,
    String.raw`objectstorage\.[a-z0-9-]+\.oraclecloud\.com`,
  ].join('|')})$`,
  'u',
)

/** The origin in the storage's signed addresses; without it the page shows nothing from there. */
function storageOrigin() {
  const value = optional('MEXERICA_WEB_STORAGE_ORIGIN')

  if (!value) return undefined
  const url = URL.parse(value)

  if (
    url?.protocol !== 'https:' ||
    url.origin !== value.replace(/\/$/, '') ||
    value.includes('*') ||
    url.hostname.endsWith('.') ||
    SHARED_STORAGE.test(url.hostname)
  )
    throw new Error('MEXERICA_WEB_STORAGE_ORIGIN must be one https origin of your own storage')

  return url.origin
}

/** What the page's own server reads; a missing value stops it at start. */
export function webServerConfig() {
  const apiUrl = required('MEXERICA_WEB_API_URL').replace(/\/$/, '')
  const secret = required('MEXERICA_WEB_SECRET')

  const signingKey = ipKey()

  if (secret.length < 32) throw new Error('MEXERICA_WEB_SECRET needs at least 32 characters')
  if (!signingKey) throw new Error('MEXERICA_WEB_IP_KEY environment variable is required')

  return {
    origin: new URL(required('MEXERICA_WEB_ORIGIN')).origin,
    port: boundedInt('MEXERICA_WEB_PORT', 19_600, { min: 1, max: 65_535 }),
    files: optional('MEXERICA_WEB_FILES') ?? '/app/web',
    apiUrl,
    // Where the browser reaches the API, for the provider's sign-in pages.
    apiPublicUrl: (optional('MEXERICA_WEB_API_PUBLIC_URL') ?? apiUrl).replace(/\/$/, ''),
    storageOrigin: storageOrigin(),
    redisUrl: required('MEXERICA_WEB_REDIS_URL'),
    secret,
    ipKey: signingKey,
    clientIpSource: parseClientIpSource(optional('MEXERICA_WEB_CLIENT_IP_SOURCE')),
  }
}

export type WebServerConfig = ReturnType<typeof webServerConfig>
