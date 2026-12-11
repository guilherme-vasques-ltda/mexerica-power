// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

import { MAX_AUTH_KEYS_PER_CALL, MAX_AUTH_VALUE_BYTES, ProtocolError } from './protocol'
import type { SessionStore } from './session-store'

export type Rpc = (method: string, params: unknown) => Promise<unknown>

export type Codec = {
  encode(value: unknown): string
  decode(text: string): any
  initCreds(): any
}

const CREDS = 'creds'
let lastSeq = 0

/** Orders this process's writes after any earlier process's, so a late write never wins. */
export function nextSeq(): number {
  lastSeq = Math.max(lastSeq + 1, Date.now() * 1000)

  return lastSeq
}
// eslint-disable-next-line no-control-regex
const KEY_NAME = /^[^\u0000-\u001f]{1,512}$/

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = []

  for (let index = 0; index < items.length; index += size)
    out.push(items.slice(index, index + size))

  return out
}

/**
 * The session of one WhatsApp number. Two backings, one interface: over the authenticated
 * socket the server seals the values (the server-side bridge), or in a local store on the
 * bot's own computer (the host bridge), where the host seals them before they touch disk.
 * With a store, no read or write ever leaves this process.
 */
export class SessionKeys {
  private current: any

  constructor(
    readonly account: string,
    private readonly rpc: Rpc,
    private readonly codec: Codec,
    /** Each attempt keeps its own session apart, so clearing one never touches another. */
    readonly generation = 0,
    private readonly store?: SessionStore,
  ) {}

  async loadCreds(): Promise<any> {
    const values = await this.read([CREDS])
    const stored = values[CREDS]

    this.current = stored ? this.codec.decode(stored) : this.codec.initCreds()

    return this.current
  }

  registered(): boolean {
    return this.current?.registered === true || Boolean(this.current?.me?.id)
  }

  async saveCreds(): Promise<void> {
    if (!this.current) return
    const encoded = this.codec.encode(this.current)

    if (Buffer.byteLength(encoded) > MAX_AUTH_VALUE_BYTES) {
      throw new ProtocolError('too_large', 'session value exceeds the size limit')
    }
    await this.write({ [CREDS]: encoded })
  }

  async get(type: string, ids: string[]): Promise<Record<string, any>> {
    const names = ids.map((id) => keyName(type, id))
    const values = await this.read(names)
    const result: Record<string, any> = {}

    ids.forEach((id, index) => {
      const stored = values[names[index] as string]

      if (stored) result[id] = this.codec.decode(stored)
    })

    return result
  }

  async set(data: Record<string, Record<string, unknown> | undefined>): Promise<void> {
    const values: Record<string, string | null> = {}

    for (const [type, entries] of Object.entries(data)) {
      for (const [id, value] of Object.entries(entries ?? {})) {
        const encoded = value == null ? null : this.codec.encode(value)

        if (encoded !== null && Buffer.byteLength(encoded) > MAX_AUTH_VALUE_BYTES) {
          throw new ProtocolError('too_large', 'session value exceeds the size limit')
        }
        values[keyName(type, id)] = encoded
      }
    }
    await this.write(values)
  }

  async clear(): Promise<void> {
    this.current = undefined
    if (this.store) return this.store.clear(this.account, this.generation)
    await this.rpc('auth.clear', {
      account: this.account,
      generation: this.generation,
      seq: nextSeq(),
    })
  }

  private async read(keys: string[]): Promise<Record<string, string | null>> {
    if (this.store) return this.store.read(this.account, this.generation, keys)
    const merged: Record<string, string | null> = {}

    for (const part of chunks(keys, MAX_AUTH_KEYS_PER_CALL)) {
      const answer = (await this.rpc('auth.read', {
        account: this.account,
        generation: this.generation,
        keys: part,
      })) as {
        values?: Record<string, unknown>
      }

      for (const key of part) {
        const value = answer?.values?.[key]

        merged[key] = typeof value === 'string' ? value : null
      }
    }

    return merged
  }

  private async write(values: Record<string, string | null>): Promise<void> {
    if (this.store) return this.store.write(this.account, this.generation, values)
    const entries = Object.entries(values)
    const seq = nextSeq()

    for (const part of chunks(entries, MAX_AUTH_KEYS_PER_CALL)) {
      await this.rpc('auth.write', {
        account: this.account,
        generation: this.generation,
        values: Object.fromEntries(part),
        seq,
      })
    }
  }
}

function keyName(type: string, id: string): string {
  const name = `${type}:${id}`

  if (!KEY_NAME.test(name)) throw new ProtocolError('bad_key', 'unexpected session key name')

  return name
}
