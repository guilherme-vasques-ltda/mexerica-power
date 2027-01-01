// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Saved requests as one piece: hears what is said, keeps what the screens show and answers them.
import { randomUUID } from 'node:crypto'

import {
  isSavedCommand,
  SAVED_IPC,
  SAVED_STATE_IPC,
} from '../../../../../shared/mexerica/skyberga-saved/types.ts'
import { frameOf } from '../ipc.ts'
import { parseLocalVoiceControl } from '../voice/control.ts'
import { withoutFillers } from '../voice/fillers.ts'

import { createBook } from './book.ts'
import { nameKey, nameProblem } from './names.ts'
import { parseSavedPhrase } from './phrases.ts'
import { createRecorder, instantDone } from './recorder.ts'
import { createRunner } from './runner.ts'

import type { BarUpdate } from '../../../../../../../packages/skyberga/src/bar.ts'
import type { SavedReply, SavedState } from '../../../../../shared/mexerica/skyberga-saved/types.ts'
import type { TrustedFrame } from '../ipc.ts'
import type { QuickRunResult } from '../quick-runner-types.ts'
import type { SkybergaSessionController } from '../session-controller.ts'
import type { Failure } from './book.ts'
import type { Target } from './phrases.ts'
import type { RunnerDeps } from './runner.ts'
import type { SkybergaSavedStore } from './store.ts'
import type { IpcMain, WebContents } from 'electron'

export type SavedHostDeps = Pick<RunnerDeps, 'engine' | 'work' | 'volume' | 'locale' | 'busy'> & {
  ipc: Pick<IpcMain, 'handle' | 'removeHandler'>
  trusted: (sender: WebContents) => TrustedFrame | undefined
  /** The windows that may be told the state. Each is checked again before it is. */
  windows: () => WebContents[]
  controller: Pick<SkybergaSessionController, 'grant' | 'subscribe'>
  /** The switch, on a Mac. */
  on: () => boolean
  /** Throws when nobody is signed in. */
  account: () => string
  store: SkybergaSavedStore
  target: Target
  /** The sentence was ours: "again" is no longer about what came before. */
  handled: () => void
  /** The bar has something new to draw. */
  moved: () => void
}

/** These change nothing that would have to be done again. */
const LEAVES_NOTHING = new Set(['control', 'clear', 'find', 'point'])
const DONE = { handled: true, ok: true, intent: 'control' } as const

export function createSavedHost(deps: SavedHostDeps) {
  let progress: BarUpdate['saved'] | null = null

  function account(): string | null {
    try {
      return deps.account()
    } catch {
      return null
    }
  }
  const switchedOn = () => account() !== null && deps.on()
  const recorder = createRecorder(() => {
    const grant = deps.controller.grant()

    return grant && switchedOn() ? `${account()!}:${grant.sessionId}` : null
  })

  async function stateOf(owner: string): Promise<SavedState> {
    const { vault, list } = await book.read(owner)

    return { on: switchedOn(), vault, list, now: recorder.now(), card: book.card(owner) }
  }

  const trustedFrame = (sender: WebContents, frame: Parameters<typeof frameOf>[1]) =>
    frameOf(sender, frame, deps.trusted(sender))

  async function publish() {
    const owner = account()

    if (!owner) return
    const state = await stateOf(owner)

    if (account() !== owner) return
    for (const sender of deps.windows())
      if (!sender.isDestroyed() && trustedFrame(sender, sender.mainFrame))
        sender.mainFrame.send(SAVED_STATE_IPC, state)
  }

  const runner = createRunner({
    ...deps,
    grant: () => deps.controller.grant(),
    progress(next) {
      progress = next
      deps.moved()
      // The end is told once.
      if (next?.ending) progress = null
    },
    failed(request, at, note) {
      const owner = account()

      if (!owner) return
      book.show(owner, { kind: 'stopped', request, at, note })
      void publish()
    },
  })

  const book = createBook({
    store: deps.store,
    target: deps.target,
    account,
    on: switchedOn,
    recorder,
    working() {
      const status = deps.engine()?.current()?.status

      return status === 'running' || status === 'paused'
    },
    run: (request, from) => runner.run(request, from),
  })

  async function ours(text: string): Promise<QuickRunResult | null> {
    const owner = account()

    if (!owner) return null
    const phrase = parseSavedPhrase(text)

    if (phrase) {
      if (!(await book.obey(owner, phrase))) return null
      void publish()

      return DONE
    }
    if (/[?？؟]/u.test(text) || nameProblem(text)) return null
    const { list } = await book.read(owner)
    const found = list.find((one) => nameKey(one.name) === nameKey(text))

    if (!found) return null
    const problem = runner.run(found)

    if (!problem) return DONE
    const error = problem === 'not_act' ? 'quick_not_allowed' : 'quick_unsupported'

    return { handled: true, ok: false, intent: 'control', error }
  }

  /** Every sentence of the person passes here before the instant commands and the Bot. */
  async function hears(
    text: string,
    next: (text: string) => Promise<QuickRunResult> | QuickRunResult,
  ): Promise<QuickRunResult> {
    // Whatever goes wrong here, ordinary commands go on.
    const mine = switchedOn() ? await ours(text).catch(() => null) : null

    if (mine) {
      deps.handled()

      return mine
    }
    const result = await next(text)
    const said = withoutFillers(text)

    if (!result.handled || parseLocalVoiceControl(said) === 'cancel') runner.cut()
    else if (result.ok && !LEAVES_NOTHING.has(result.intent) && switchedOn()) {
      // A command that worked with no step of its own, such as "again", is still part of it.
      const step = (await instantDone(said, deps.target)) ?? 'other'

      recorder.add(`instant:${randomUUID()}`, [step])
    }

    return result
  }

  deps.ipc.handle(SAVED_IPC, async (event, asked: unknown): Promise<SavedReply | null> => {
    const owner = account()
    const allowed = () =>
      account() === owner && trustedFrame(event.sender, event.senderFrame) !== null

    if (!owner || !allowed() || !isSavedCommand(asked)) return null
    const outcome = await book.command(owner, asked).catch((): Failure => ({ problem: 'no_vault' }))

    if (!allowed()) return null
    const state = await stateOf(owner)

    if (asked.type !== 'state') void publish()

    return 'problem' in outcome ? { ok: false, ...outcome, state } : { ok: true, ...outcome, state }
  })

  const offSession = deps.controller.subscribe(({ state }) => {
    if (state !== 'stopped') return
    runner.cut()
    recorder.forget()
    book.clear()
  })

  return {
    hears,
    recorder,
    /** What the bar shows of a request that is running. */
    progress: () => progress,
    /** "Cancel" or "stop". */
    cut: runner.cut,
    /** The settings changed: with the switch off, nothing runs and nothing stays in memory. */
    changed() {
      if (!switchedOn()) runner.cut()
      recorder.now()
      void publish()
    },
    dispose() {
      offSession()
      runner.cut()
      deps.ipc.removeHandler(SAVED_IPC)
    },
  }
}

export type SkybergaSavedHost = ReturnType<typeof createSavedHost>
