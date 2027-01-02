// Shared by the entry's tests: a configured entry with doubled sessions, grants and sign-in, and
// requests signed the way the panel's Worker signs them.
import { randomBytes } from 'node:crypto'

import { config } from '@/config'
import { sha256Hex } from '@/mexerica/sha256-hex'

import { createGestaoApp } from './app'
import { authorizeGestao } from './authorize'
import { CHANNEL_HEADERS, EMPTY_BODY_HASH, NonceMemory, channelText, signChannel } from './channel'

import type { GestaoAuditEntry } from './audit'
import type { ActiveOperator } from './operators'
import type { LiveGestaoSession } from './sessions'

export const KEY = randomBytes(32)
export const NOW = new Date('2099-03-20T12:00:00Z')
const SETTINGS = { origin: 'https://panel.example.test', channelKeys: [KEY] }

export const OWNER_TOKEN = randomBytes(32).toString('base64url')

export function setup(
  options: {
    settings?: typeof SETTINGS | null
    /** True: every write fails; a number: those after that many do. */
    recordFails?: boolean | number
    browsesPer10Minutes?: number
    perMinute?: number
    signInPerAddress?: number
    pastSharedLimit?: NonNullable<Parameters<typeof createGestaoApp>[0]['pastSharedLimit']>
    searchesPer10Minutes?: number
    readsPer10Minutes?: number
    data?: NonNullable<Parameters<typeof createGestaoApp>[0]['data']>
    sessions?: Record<string, LiveGestaoSession>
    grants?: Record<string, ActiveOperator>
    moderationOperator?: string
    publicationReview?: boolean
    peopleEnabled?: boolean
    pagesEnabled?: boolean
    claimNonce?: NonNullable<Parameters<typeof createGestaoApp>[0]['claimNonce']>
  } = {},
) {
  const entries: GestaoAuditEntry[] = []
  const ended: string[] = []
  const sessions = options.sessions ?? {
    [OWNER_TOKEN]: { id: 's1', userId: 'u-owner', passkeyAt: NOW },
  }
  const grants = options.grants ?? {
    'u-owner': { id: 'op-owner', userId: 'u-owner', role: 'owner' },
  }
  const codes: string[] = []
  const started: string[] = []
  const { app, unsigned } = createGestaoApp({
    login: {
      requestCode: (email) => {
        codes.push(email)

        return Promise.resolve(email === 'owner@example.test' ? 'sent' : 'skipped')
      },
      verifyCode: (email, code) =>
        Promise.resolve(
          email === 'owner@example.test' && code === '123456'
            ? { login: 'L'.repeat(43), options: { challenge: 'c' } }
            : null,
        ),
      finishPasskey: (login) => {
        if (login !== 'L'.repeat(43)) return Promise.resolve(null)
        started.push(login as string)

        return Promise.resolve({ token: OWNER_TOKEN, expiresAt: NOW })
      },
    },
    signInPerAddress: options.signInPerAddress,
    pastSharedLimit: options.pastSharedLimit,
    settings: () => (options.settings === undefined ? SETTINGS : options.settings),
    moderationOperator: () => options.moderationOperator,
    publicationReview: () => options.publicationReview === true,
    peopleEnabled: () => options.peopleEnabled === true,
    pagesEnabled: () => options.pagesEnabled === true && Boolean(config.mexericaPages),
    claimNonce: options.claimNonce ?? (() => Promise.resolve('claimed')),
    authorize: (token, at) =>
      authorizeGestao(token, at, {
        findSession: (t) => Promise.resolve(t ? (sessions[t] ?? null) : null),
        findOperator: (userId) => Promise.resolve(grants[userId] ?? null),
        touchSession: () => Promise.resolve({} as never),
      }),
    record: (entry) => {
      if (options.recordFails === true || entries.length === options.recordFails)
        return Promise.reject(new Error('write concern timeout'))
      entries.push(entry)

      return Promise.resolve()
    },
    endSession: (token) => {
      ended.push(token ?? '')

      return Promise.resolve(true)
    },
    nonces: new NonceMemory(),
    now: () => NOW,
    perMinute: options.perMinute,
    searchesPer10Minutes: options.searchesPer10Minutes,
    readsPer10Minutes: options.readsPer10Minutes,
    browsesPer10Minutes: options.browsesPer10Minutes,
    data: options.data,
  })

  return { app, unsigned, entries, ended, codes, started }
}

export function signedRequest(
  path: string,
  options: {
    method?: string
    body?: string
    session?: string
    key?: Buffer
    type?: string
    bodyHash?: string
  } = {},
) {
  const method = options.method ?? 'GET'
  const body = options.body ?? ''
  const bodyHash = options.bodyHash ?? (body ? sha256Hex(body) : EMPTY_BODY_HASH)
  const fields = {
    method,
    target: path,
    timestamp: String(NOW.getTime()),
    nonce: randomBytes(16).toString('base64url'),
    bodyHash,
    session: options.session,
    clientIp: '203.0.113.7',
  }
  const headers: Record<string, string> = {
    [CHANNEL_HEADERS.timestamp]: fields.timestamp,
    [CHANNEL_HEADERS.nonce]: fields.nonce,
    [CHANNEL_HEADERS.bodyHash]: bodyHash,
    [CHANNEL_HEADERS.clientIp]: fields.clientIp,
    [CHANNEL_HEADERS.signature]: signChannel(options.key ?? KEY, channelText(fields)),
    ...(options.session ? { [CHANNEL_HEADERS.session]: options.session } : {}),
    ...(body ? { 'Content-Type': options.type ?? 'application/json' } : {}),
  }

  return new Request(`http://entry.internal${path}`, {
    method,
    headers,
    ...(body ? { body } : {}),
  })
}
