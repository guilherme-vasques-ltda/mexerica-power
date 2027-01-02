// The person's own bucket (MEP-1270): the services the server lists, what each needs and where the
// person finds it, and what the app checks before the server tests the bucket. The keys go in once
// and never come back: the server answers only the bucket and the last characters of the key id.
import type { ConnectionState } from './places.ts'

export type ServiceId = 'r2' | 'aws' | 'b2' | 'bunny' | 'mamute'

export type StorageService = { id: ServiceId; label: string; testing: boolean }

/** The person's bucket as the connect page reads it: never a key, only its id's last characters. */
export type ConnectedBucket = {
  service: string
  label: string
  bucket: string
  region: string | null
  endpoint: string | null
  keyTail: string | null
  state: ConnectionState
}

export type ConnectPage = { connection: ConnectedBucket | null; services: StorageService[] }

export type ConnectInput = {
  service: ServiceId
  bucket: string
  region: string
  endpoint: string
  accessKeyId: string
  secretAccessKey: string
}

export type ConnectField = 'bucket' | 'region' | 'endpoint' | 'accessKeyId' | 'secretAccessKey'

type ServiceGuide = {
  /** AWS takes only a region; every other service takes its address. */
  place: 'region' | 'endpoint'
  host?: RegExp
  example: string
}

/** The services the apps know how to explain, in the order they are offered. */
const GUIDES: Record<ServiceId, ServiceGuide> = {
  r2: {
    place: 'endpoint',
    host: /^[a-f0-9]{32}(?:\.(?:eu|fedramp))?\.r2\.cloudflarestorage\.com$/u,
    example: 'https://…r2.cloudflarestorage.com',
  },
  aws: {
    place: 'region',
    example: 'sa-east-1',
  },
  b2: {
    place: 'endpoint',
    host: /^s3\.[a-z0-9-]{1,40}\.backblazeb2\.com$/u,
    example: 'https://s3.us-west-004.backblazeb2.com',
  },
  bunny: {
    place: 'endpoint',
    host: /^[a-z]{2,4}-s3\.storage\.bunnycdn\.com$/u,
    example: 'https://de-s3.storage.bunnycdn.com',
  },
  mamute: {
    place: 'endpoint',
    host: /^s3-[a-z]{2}(?:-[a-z]+)+-\d\.mamutecloud\.com$/u,
    example: 'https://s3-us-east-1.mamutecloud.com',
  },
}

const ORDER = Object.keys(GUIDES) as ServiceId[]

export const serviceGuide = (id: ServiceId) => GUIDES[id]

type Json = Record<string, unknown>

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string'
const STATES: ReadonlySet<string> = new Set(['ok', 'reconnect', 'retired'])

/**
 * The page's answer: only the services this app can explain, in its order; a service the server
 * adds later, or one it stops offering, is simply not shown.
 */
export function parseConnectPage(raw: unknown): ConnectPage {
  const listed = isObject(raw) && Array.isArray(raw.services) ? raw.services : []
  const byId = new Map<string, Json>(
    listed.flatMap((item: unknown) => (isObject(item) && isText(item.id) ? [[item.id, item]] : [])),
  )
  const services = ORDER.flatMap((id) => {
    const item = byId.get(id)

    return item && isText(item.label)
      ? [{ id, label: item.label, testing: item.testing === true }]
      : []
  })
  const connection = isObject(raw) && isObject(raw.connection) ? raw.connection : null

  if (
    !connection ||
    !isText(connection.service) ||
    !isText(connection.bucket) ||
    !isText(connection.state) ||
    !STATES.has(connection.state)
  )
    return { connection: null, services }
  const known = byId.get(connection.service)

  return {
    connection: {
      service: connection.service,
      label: known && isText(known.label) ? known.label : connection.service,
      bucket: connection.bucket,
      region: isText(connection.region) ? connection.region : null,
      endpoint: isText(connection.endpoint) ? connection.endpoint : null,
      keyTail: isText(connection.accessKeyIdTail) ? connection.accessKeyIdTail : null,
      state: connection.state as ConnectionState,
    },
    services,
  }
}

const BUCKET = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/u
const KEY_ID = /^[A-Za-z0-9+/=_.-]{4,256}$/u
const SECRET = /^\S{8,512}$/u
const REGION = /^[a-z]{2}(?:-[a-z]+)+-\d$/u

/** The address as only the server, or null when it carries anything else. */
function serverOf(raw: string): URL | null {
  try {
    const url = new URL(raw)

    if (url.protocol !== 'https:' || url.port || url.username || url.password) return null
    if (url.search || url.hash || url.pathname !== '/') return null

    return url
  } catch {
    return null
  }
}

/** What is wrong with each field, checked as the server will, so the test is not wasted. */
export function connectProblems(input: ConnectInput): ConnectField[] {
  const guide = GUIDES[input.service]
  const url = serverOf(input.endpoint.trim())
  const wrong: Record<ConnectField, boolean> = {
    bucket: !BUCKET.test(input.bucket.trim()),
    region: guide.place === 'region' && !REGION.test(input.region.trim()),
    endpoint: guide.place === 'endpoint' && !(url && guide.host?.test(url.hostname)),
    accessKeyId: !KEY_ID.test(input.accessKeyId.trim()),
    secretAccessKey: !SECRET.test(input.secretAccessKey.trim()),
  }

  return (Object.keys(wrong) as ConnectField[]).filter((field) => wrong[field])
}

/** The body the server tests and saves: the region or the address, never both. */
export function connectBody(input: ConnectInput): Json {
  const place =
    GUIDES[input.service].place === 'region'
      ? { region: input.region.trim() }
      : { endpoint: new URL(input.endpoint.trim()).origin }

  return {
    service: input.service,
    bucket: input.bucket.trim(),
    ...place,
    accessKeyId: input.accessKeyId.trim(),
    secretAccessKey: input.secretAccessKey.trim(),
  }
}

/** A fresh form for a service, or the one in use filled with all but its keys, for a change. */
export function connectDraft(
  services: StorageService[],
  connection: ConnectedBucket | null,
): ConnectInput {
  const current = services.find((service) => service.id === connection?.service)
  const service = current?.id ?? services[0]?.id ?? 'r2'

  return {
    service,
    bucket: current ? (connection?.bucket ?? '') : '',
    region: current && service === 'aws' ? (connection?.region ?? '') : '',
    endpoint: current ? (connection?.endpoint ?? '') : '',
    accessKeyId: '',
    secretAccessKey: '',
  }
}
