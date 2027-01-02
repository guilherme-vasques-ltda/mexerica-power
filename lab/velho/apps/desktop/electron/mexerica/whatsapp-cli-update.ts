// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
//
// WhatsApp on a computer that runs the CLI, which has no Plugins page to update it from
// (MEP-1826). The newest signed version (plugin-components.ts) is taken when a WhatsApp
// connection opens, before its program starts: one already running, and what it is sending, is
// never touched. The new version is opened on its own first, and must answer before it is switched
// to. Whatever goes wrong, the version installed keeps running.
import { randomBytes } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { newerVersion } from './plugin-components.ts'
import { WhatsappBridgeStream } from './whatsapp-bridge-stream.ts'
import { whatsappNotice } from './whatsapp-cli-copy.ts'

import type { ComponentStore } from './plugin-components.ts'

/** Below the 10 s the server waits for the connection; a slower download serves the next one. */
const WAIT_MS = 6_000
const CHECK_EVERY_MS = 10 * 60_000
const ANSWER_MS = 30_000

export type CliWhatsappDeps = {
  /** This computer's switch for updating by itself. */
  enabled: () => boolean
  say?: (line: string) => void
  waitMs?: number
  answerMs?: number
  now?: () => number
}

/** What a line says of the one request made; nothing for any other line, such as an event. */
function answerIn(line: string): boolean | undefined {
  try {
    const frame = JSON.parse(line) as { t?: unknown; id?: unknown; ok?: unknown } | null

    return frame?.t === 'res' && frame.id === 1 ? frame.ok === true : undefined
  } catch {
    return undefined
  }
}

/** Whether the program opens and answers, in an empty folder: no session, so no number connects. */
async function answers(program: string, withinMs: number): Promise<boolean> {
  const dir = await mkdtemp(path.join(tmpdir(), 'mexerica-whatsapp-'))
  const stream = new WhatsappBridgeStream(() => Promise.resolve(program), dir, randomBytes(32))
  let timer: ReturnType<typeof setTimeout> | undefined
  let out = ''

  try {
    return await new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), withinMs)
      stream.addEventListener('close', () => resolve(false))
      stream.addEventListener('message', ({ data }) => {
        const lines = (out + String(data)).split('\n')

        out = lines.pop() ?? ''
        for (const line of lines) {
          const ok = answerIn(line)

          if (ok !== undefined) resolve(ok)
        }
      })
      stream.addEventListener('open', () =>
        stream.send(`${JSON.stringify({ t: 'req', id: 1, m: 'host.features' })}\n`),
      )
    })
  } finally {
    clearTimeout(timer)
    stream.close()
    await rm(dir, { recursive: true, force: true, maxRetries: 5 }).catch(() => {})
  }
}

/** The program each new WhatsApp connection runs: installed when missing, and kept current. */
export function cliWhatsappProgram({
  enabled,
  say = console.log,
  waitMs = WAIT_MS,
  answerMs = ANSWER_MS,
  now = Date.now,
}: CliWhatsappDeps): (store: ComponentStore) => Promise<string> {
  let updating: Promise<void> | undefined
  let checkedAt = Number.NEGATIVE_INFINITY
  let waiting = 0
  let toldFailure = false
  /** A version that did not open is left alone until this CLI starts again. */
  let refused: string | undefined

  async function update(store: ComponentStore, from: string) {
    try {
      const { version } = await store.available()

      if (version === refused || !newerVersion(version, from)) return
      const next = await store.install(async (program) => {
        if (await answers(program, answerMs)) return
        refused = version
        toldFailure = false
        throw new Error(`WhatsApp ${version} does not open on this computer`)
      })
      const to = next.installed?.version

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
