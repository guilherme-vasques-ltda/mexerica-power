// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

import { Buffer } from 'node:buffer'
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'

import { HostBridge } from './host-server'
import { LocalInbox } from './local-inbox'
import { silenceConsole, say } from './quiet'
import { fileSessionStore, type SessionStore } from './session-store'
import { dropLeftFiles, useOwnTempDir } from './temp-files'
import { codec, connectWhatsApp } from './whatsapp'

const TALLY_MS = 10 * 60_000

/**
 * The host entry point: the same bridge, serving one stdio stream instead of a unix socket.
 *
 * The host process (Desktop or CLI runtime, Apache-2.0) spawns this as a separate program and
 * pipes the tunnel's `whatsapp` stream to its stdin/stdout. Stdout carries only bridge frames;
 * every log line goes to stderr. The session directory and its sealing key come from the host
 * by environment, and the key never leaves this computer.
 */
type SealKey = { id: string; key: Buffer }

function sealKeyOf(raw: string): SealKey {
  const key = /^[a-f0-9]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64')

  if (key.length !== 32) throw new Error('MEXERICA_WHATSAPP_HOST_KEY must decode to 32 bytes')

  return { id: `host-${createHash('sha256').update(key).digest('hex').slice(0, 12)}`, key }
}

type SealedValue = {
  v: 1
  alg: 'A256GCM'
  keyId: string
  iv: string
  authTag: string
  ciphertext: string
}

function seal(key: SealKey, context: string, plaintext: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key.key, iv)

  cipher.setAAD(Buffer.from(context, 'utf8'))
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const envelope: SealedValue = {
    v: 1,
    alg: 'A256GCM',
    keyId: key.id,
    iv: iv.toString('base64'),
    authTag: cipher.getAuthTag().toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  }

  return JSON.stringify(envelope)
}

function open(key: SealKey, context: string, text: string): string {
  const envelope = JSON.parse(text) as SealedValue

  if (envelope.v !== 1 || envelope.alg !== 'A256GCM' || envelope.keyId !== key.id) {
    throw new Error('session sealed with an unknown key')
  }
  const decipher = createDecipheriv('aes-256-gcm', key.key, Buffer.from(envelope.iv, 'base64'))

  decipher.setAAD(Buffer.from(context, 'utf8'))
  decipher.setAuthTag(Buffer.from(envelope.authTag, 'base64'))

  return Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8')
}

/** The local store, sealing every value with the host key under `mexerica-whatsapp-host\n<account#generation>\n<key>`. */
function sealedStore(root: string, key: SealKey): SessionStore {
  const files = fileSessionStore(root)
  const context = (account: string, generation: number, name: string) =>
    `mexerica-whatsapp-host\n${account}#${generation}\n${name}`

  return {
    async read(account, generation, keys) {
      const sealed = await files.read(account, generation, keys)
      const values: Record<string, string | null> = {}

      for (const name of keys) {
        const value = sealed[name]

        values[name] = value == null ? null : open(key, context(account, generation, name), value)
      }

      return values
    },
    async write(account, generation, values) {
      const sealed: Record<string, string | null> = {}

      for (const [name, value] of Object.entries(values)) {
        sealed[name] = value === null ? null : seal(key, context(account, generation, name), value)
      }

      return files.write(account, generation, sealed)
    },
    clear: (account, generation) => files.clear(account, generation),
    list: (account, generation) => files.list(account, generation),
    attempts: (account) => files.attempts(account),
  }
}

async function main(): Promise<void> {
  silenceConsole()
  // The WhatsApp library writes a file it sends to the temporary folder: only this user reads it.
  process.umask(0o077)
  const dir = process.env.MEXERICA_WHATSAPP_HOST_DIR ?? ''
  const rawKey = process.env.MEXERICA_WHATSAPP_HOST_KEY ?? ''

  if (!dir || !rawKey) {
    say('host session directory or key is not set; not starting')
    process.exit(0)
  }
  const temp = path.join(dir, 'tmp')

  await mkdir(dir, { mode: 0o700, recursive: true })
  await useOwnTempDir(temp)
  void dropLeftFiles(temp)
  const key = sealKeyOf(rawKey)
  const noticeKey = createHash('sha256')
    .update('mexerica-whatsapp-notice\n')
    .update(key.key)
    .digest()
  const inbox = new LocalInbox(sealedStore(path.join(dir, 'inbox'), key), noticeKey)
  const bridge = new HostBridge(
    connectWhatsApp,
    codec,
    sealedStore(path.join(dir, 'session'), key),
    inbox,
  )
  const connection = {
    write: (data: string) => {
      process.stdout.write(data)
    },
    close: () => {
      process.stdin.destroy()
    },
  }
  const feed = bridge.open(connection)

  process.stdin.on('data', (chunk: Buffer) => feed(new Uint8Array(chunk)))
  process.stdin.on('end', () => bridge.closed())
  process.stdin.on('error', () => bridge.closed())
  say('listening (stdio)')
  setInterval(() => {
    void dropLeftFiles(temp)
    const line = bridge.accounts.tally.take()

    if (line) say(`last 10 min: ${line}`)
  }, TALLY_MS).unref()

  const shutdown = () => {
    void bridge.accounts.stopAll().finally(() => process.exit(0))
  }

  process.on('SIGTERM', shutdown)
  process.on('SIGINT', shutdown)
}

if (import.meta.main) await main()
