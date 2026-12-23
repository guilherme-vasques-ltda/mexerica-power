// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
//
// WhatsApp on a computer that runs the CLI, which has no Plugins page to update it from
// (MEP-1826). The newest signed version (plugin-components.ts) is taken when a WhatsApp
// connection opens, before its program starts: one already running, and what it is sending, is
// never touched. Whatever goes wrong, the version installed keeps running.
import { newerVersion } from './plugin-components.ts'
import { whatsappNotice } from './whatsapp-cli-copy.ts'

import type { ComponentStore } from './plugin-components.ts'

/** Below the 10 s the server waits for the connection; a slower download serves the next one. */
const WAIT_MS = 6_000
const CHECK_EVERY_MS = 10 * 60_000

export type CliWhatsappDeps = {
  /** This computer's switch for updating by itself. */
  enabled: () => boolean
  say?: (line: string) => void
  waitMs?: number
  now?: () => number
}

/** The program each new WhatsApp connection runs: installed when missing, and kept current. */
export function cliWhatsappProgram({
  enabled,
  say = console.log,
  waitMs = WAIT_MS,
  now = Date.now,
}: CliWhatsappDeps): (store: ComponentStore) => Promise<string> {
  let updating: Promise<void> | undefined
  let checkedAt = Number.NEGATIVE_INFINITY
  let waiting = 0
  let toldFailure = false

  async function update(store: ComponentStore, from: string) {
    try {
      if (!newerVersion((await store.available()).version, from)) return
      const to = (await store.install()).installed?.version

      toldFailure = false
      say(whatsappNotice(waiting > 0 ? 'updated' : 'ready', { from, to }))
    } catch {
      if (!toldFailure) say(whatsappNotice('failed', { from }))
      toldFailure = true
    }
  }

  return async (store) => {
    const from = store.state().installed?.version

    if (!from) return store.ensure()
    if (!updating && enabled() && now() - checkedAt >= CHECK_EVERY_MS) {
      checkedAt = now()
      updating = update(store, from).finally(() => {
        updating = undefined
      })
    }
    if (updating) {
      let timer: ReturnType<typeof setTimeout> | undefined

      waiting += 1
      await Promise.race([
        updating,
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, waitMs)
        }),
      ])
      clearTimeout(timer)
      waiting -= 1
    }

    return store.entry()
  }
}
