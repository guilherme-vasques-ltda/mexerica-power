import { z } from 'zod'

import { privateHostReason } from '@/lib/net/safe-outbound'

import { BotStorageError } from './files'

import type { S3BucketOptions } from './providers/s3'
import type { StorageConnectionService } from './types'
import type { MexericaBotStorageSettings } from '@/config/mexerica-bot-storage'

export type ConnectionSettings = Pick<
  MexericaBotStorageSettings,
  's3' | 's3Endpoints' | 'encryptionKeyId'
>

/**
 * The services a person can pick. Each known one pins the host it may call, so a connection can
 * never point the server at another address; "s3" is any other server, and only the ones the
 * operator listed. Bunny's S3 API is still in preview, so it is shown as being tested; its S3 host
 * is "<region>-s3.storage.bunnycdn.com" and its key id is the storage zone's name, which may be
 * short. Mamute Cloud and Bunny name their region in the host, like Backblaze.
 */
export const STORAGE_SERVICES: Record<
  StorageConnectionService,
  { label: string; endpoint: 'none' | 'required'; testing?: true }
> = {
  r2: { label: 'Cloudflare R2', endpoint: 'required' },
  aws: { label: 'Amazon S3', endpoint: 'none' },
  b2: { label: 'Backblaze B2', endpoint: 'required' },
  bunny: { label: 'Bunny Storage', endpoint: 'required', testing: true },
  mamute: { label: 'Mamute Cloud', endpoint: 'required' },
  s3: { label: 'S3', endpoint: 'required' },
}

const HOSTS: Partial<Record<StorageConnectionService, RegExp>> = {
  r2: /^[a-f0-9]{32}(?:\.(?:eu|fedramp))?\.r2\.cloudflarestorage\.com$/u,
  b2: /^s3\.[a-z0-9-]{1,40}\.backblazeb2\.com$/u,
  bunny: /^[a-z]{2,4}-s3\.storage\.bunnycdn\.com$/u,
  mamute: /^s3-[a-z]{2}(?:-[a-z]+)+-\d\.mamutecloud\.com$/u,
}

export const connectionBody = z.object({
  service: z.enum(['r2', 'aws', 'b2', 'bunny', 'mamute', 's3']),
  bucket: z.string().regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/u),
  region: z
    .string()
    .regex(/^[a-z0-9-]{1,32}$/u)
    .optional(),
  endpoint: z.string().max(512).optional(),
  accessKeyId: z.string().regex(/^[A-Za-z0-9+/=_.-]{4,256}$/u),
  secretAccessKey: z.string().regex(/^\S{8,512}$/u),
})

export type ConnectionInput = z.infer<typeof connectionBody>

function invalid(message: string): never {
  throw new BotStorageError(400, 'storage_connection_invalid', message)
}

function origin(raw: string): URL {
  let url: URL

  try {
    url = new URL(raw)
  } catch {
    invalid('Invalid address')
  }
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/')
    invalid('The address must be only the server, with nothing after it')

  return url
}

/** Where the server will call, checked against the service before anything is sent. */
export function connectionTarget(
  settings: ConnectionSettings,
  input: Pick<ConnectionInput, 'service' | 'region' | 'endpoint'>,
): Pick<S3BucketOptions, 'endpoint' | 'region' | 'lookup'> {
  const service = STORAGE_SERVICES[input.service] as
    (typeof STORAGE_SERVICES)[StorageConnectionService] | undefined

  if (!service) invalid('This server does not know that service')

  if (service.endpoint === 'none') {
    if (input.endpoint) invalid('Amazon S3 needs only the region')
    if (!input.region || !/^[a-z]{2}(?:-[a-z]+)+-\d$/u.test(input.region)) invalid('Invalid region')

    return { region: input.region }
  }
  if (!input.endpoint) invalid('The address of the server is missing')
  const url = origin(input.endpoint)

  if (input.service === 's3') {
    const allowed = settings.s3Endpoints.some((entry) => {
      try {
        return new URL(entry).origin === url.origin
      } catch {
        return false
      }
    })

    if (!allowed || privateHostReason(url)) invalid('This server does not allow that address')
    if (url.protocol !== 'https:') invalid('The address must use https')

    // The operator frees the address, never a private network: where it resolves is checked too.
    return { endpoint: url.origin, region: input.region ?? 'us-east-1' }
  }
  if (url.protocol !== 'https:' || url.port) invalid('The address must use https')
  if (!HOSTS[input.service]?.test(url.hostname)) invalid(`This is not a ${service.label} address`)
  const region =
    input.service === 'b2'
      ? url.hostname.split('.')[1]!
      : input.service === 'mamute'
        ? url.hostname.split('.')[0]!.slice(3)
        : input.service === 'bunny'
          ? url.hostname.split('-')[0]!
          : (input.region ?? 'auto')

  return { endpoint: url.origin, region }
}

/** What an app may see of a connection: never a key, only the last characters of its id. */
