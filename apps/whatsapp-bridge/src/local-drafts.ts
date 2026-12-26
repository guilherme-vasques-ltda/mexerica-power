import { ProtocolError } from './protocol'

import type { SessionStore } from './session-store'

const DAY = 86_400_000

export class LocalDrafts {
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly restored = new Set<string>()

  constructor(private readonly store: SessionStore) {}

  private schedule(account: string, generation: number, name: string, delay: number) {
    const key = `${account}#${generation}:${name}`

    if (this.timers.has(key)) return
    const timer = setTimeout(
      () => {
        void this.remove(account, generation, name).catch(() => undefined)
      },
      Math.min(delay, DAY),
    )

    timer.unref()
    this.timers.set(key, timer)
  }

  async remove(account: string, generation: number, name: string) {
    const key = `${account}#${generation}:${name}`

    clearTimeout(this.timers.get(key))
    this.timers.delete(key)
    await this.store.write(account, generation, { [name]: null })
  }

  async restore(account: string, generation: number) {
    const attempt = `${account}#${generation}`

    if (this.restored.has(attempt)) return
    for (const name of await this.store.list(account, generation)) {
      if (!name.startsWith('draft:')) continue
      const delay = Number(name.split(':')[3]) - Date.now()

      if (delay > 0) this.schedule(account, generation, name, delay)
      else await this.remove(account, generation, name)
    }
    this.restored.add(attempt)
  }

  clear(account: string, generation: number) {
    const attempt = `${account}#${generation}`

    this.restored.delete(attempt)
    for (const [key, timer] of this.timers) {
      if (!key.startsWith(attempt + ':')) continue
      clearTimeout(timer)
      this.timers.delete(key)
    }
  }

  async access(account: string, generation: number, params: Record<string, unknown>) {
    const { chatKey, id, action, expiresAt, text } = params

    if (
      typeof chatKey !== 'string' ||
      !/^[a-f0-9]{64}$/.test(chatKey) ||
      typeof id !== 'string' ||
      !/^[a-f0-9]{24}$/.test(id) ||
      typeof expiresAt !== 'number' ||
      !Number.isSafeInteger(expiresAt)
    )
      throw new ProtocolError('bad_request', 'invalid draft')
    const name = `draft:${chatKey}:${id}:${expiresAt}`
    const delay = expiresAt - Date.now()

    if (action === 'delete' || delay <= 0) {
      await this.remove(account, generation, name)
      if (action === 'write') throw new ProtocolError('bad_request', 'expired draft')

      return undefined
    }
    if (action === 'read') {
      const value = (await this.store.read(account, generation, [name]))[name]
      const draft = value ? (JSON.parse(value) as { text?: unknown }) : null

      return typeof draft?.text === 'string' ? draft.text : undefined
    }
    if (
      action !== 'write' ||
      typeof text !== 'string' ||
      !text.trim() ||
      text.length > 4096 ||
      delay > DAY + 60_000 ||
      this.timers.size >= 2048
    )
      throw new ProtocolError('bad_request', 'cannot store draft')
    if ((await this.store.read(account, generation, [name]))[name] != null)
      throw new ProtocolError('bad_request', 'draft already stored')
    await this.store.write(account, generation, {
      [name]: JSON.stringify({ text, keptAt: Date.now() / 1000 }),
    })
    this.schedule(account, generation, name, delay)

    return undefined
  }
}
