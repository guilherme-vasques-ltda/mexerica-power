import { sealers } from '@/lib/byos/secrets'
import { PluginDenied } from '@mexerica/plugin-sdk'

import { pluginActivity } from './activity'

import type { ActivitySink } from './activity'
import type { EncryptedSecret } from '@/lib/byos/secrets'
import type { FetchRequest, FetchResult, LogFields } from '@mexerica/plugin-sdk'

export const QUOTA = {
  valueBytes: 16 * 1024,
  documents: 500,
  totalBytes: 512 * 1024,
  findLimit: 100,
  filterKeys: 5,
  secretBytes: 4096,
} as const

/** The only headers a stored secret may be attached to. */
export const SECRET_HEADERS = ['authorization', 'x-api-key'] as const

export const SETTINGS = '$settings'
export const SECRETS = '$secrets'
export const NAME = /^[a-z][a-z0-9_-]{0,31}$/
export const FIELD = /^[A-Za-z_]\w{0,39}$/
export const KEY = /^[A-Za-z0-9_.:-]{1,64}$/
export const LOG_EVENT = /^[a-z0-9_.-]{1,64}$/

/** The logical namespace every stored value lives in. It is never taken from the plugin. */
export type Namespace = { teamId: string; pluginId: string; instanceId: string }

export type ValueRow = Namespace & {
  _id: string
  collection: string
  key: string
  value: unknown
  bytes: number
  updatedAt: Date
}

export type SecretSealer = {
  seal(plain: string): EncryptedSecret
  open(e: EncryptedSecret): string
  available(): boolean
}

export type LogSink = (record: {
  level: 'debug' | 'info' | 'warn' | 'error'
  pluginId: string
  event: string
  fields: LogFields
}) => void

export type ContextDeps = {
  sealer: SecretSealer
  activity: ActivitySink
  log: LogSink
  /** The outbound call itself. Nothing in this slice reaches the network, so the default denies. */
  fetch: (request: FetchRequest) => Promise<FetchResult>
}

const denyFetch = (): Promise<FetchResult> =>
  Promise.reject(new PluginDenied('network_unavailable'))

export const defaultDeps = (): ContextDeps => ({
  sealer: sealers.linear,
  activity: pluginActivity,
  log: () => {},
  fetch: denyFetch,
})

export const OWNER_MARK = ':owner:'

/** A personal instance keeps its values apart under its owner, so closing the account can find them. */
export const ownedInstanceId = (instanceId: string, ownerUserId?: string) =>
  ownerUserId ? `${instanceId}${OWNER_MARK}${ownerUserId}` : instanceId

export const nsOf = ({ teamId, pluginId, instanceId }: Namespace): Namespace => ({
  teamId,
  pluginId,
  instanceId,
})
