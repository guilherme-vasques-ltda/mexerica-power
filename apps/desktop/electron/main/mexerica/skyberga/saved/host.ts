// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Saved requests as the rest of Skyberga uses them: what a sentence does, what the windows may ask
// for, and what they are told.
import { isSavedCommand } from '../../../../../shared/mexerica/skyberga-saved/messages.ts'
import { SAVED_IPC, SAVED_STATE_IPC } from '../../../../../shared/mexerica/skyberga-saved/types.ts'
import { stepWords } from '../../../../../shared/mexerica/skyberga-saved/step-words.ts'
import { frameOf } from '../ipc.ts'
import { parseLocalVoiceControl } from '../voice/control.ts'

import { createSavedBook } from './book.ts'
import { readPhrase } from './phrases.ts'
import { controlOf, createSavedHelp } from './help.ts'
import { createSavedRecorder } from './recorder.ts'
import { createSavedRunner } from './runner.ts'
import { unsavable } from './savable.ts'
import { createYours } from './yours.ts'

import type { Locale } from '../../../../../shared/mexerica/skyberga-saved/step-words.ts'
import type {
  SavedCommand,
  SavedReply,
  SavedRequest,
  SavedState,
} from '../../../../../shared/mexerica/skyberga-saved/types.ts'
import type { BarSaved } from '../../../../../../../packages/skyberga/src/bar.ts'
import type { SkybergaGrant } from '../../../../../../../packages/skyberga/src/v1.3.ts'
import type { TrustedFrame } from '../ipc.ts'
import type { QuickRunResult } from '../quick-runner-types.ts'
import type { SkybergaStepWork } from '../step-work.ts'
import type { SkybergaWork } from '../work.ts'
import type { VolumeAction } from '../volume.ts'
import type { Failure } from './book.ts'
import type { Target } from './read-step.ts'
import type { SkybergaSavedStore } from './store.ts'
import type { YoursDeps } from './yours.ts'
import type { IpcMain, WebContents, WebFrameMain } from 'electron'

export type SavedHostDeps = {
  ipc: Pick<IpcMain, 'handle' | 'removeHandler'>
  trusted: (sender: WebContents) => TrustedFrame | undefined
  store: SkybergaSavedStore
  /** The switch, on a computer that has saved requests. */
  on: () => boolean
  account: () => string | null
  locale: () => Locale
  grant: () => SkybergaGrant | null
  steps: Pick<
    SkybergaStepWork,
    'start' | 'lastAsked' | 'wait' | 'subscribe' | 'drop' | 'leave' | 'current'
  >
  work: Pick<SkybergaWork, 'checkpoint' | 'paused'>
  /** The conversation is still answering what was asked before. */
  answering: () => boolean
  volume: (change: VolumeAction) => Promise<boolean>
  target: Target
  /** Asks the AI, in the conversation of Skyberga. Null when it cannot be asked. */
  ask?: Parameters<typeof createSavedHelp>[0]['ask']
  mayAsk?: () => boolean
  forgetPurchase?: () => void
  /** What lets go of a password field on this computer. Without it a request stops there. */
  yours?: YoursDeps
  /** The bar has something else to say. */
  barChanged: () => void
}

const DONE: QuickRunResult = { handled: true, ok: true, intent: 'control' }

export function createSavedHost(deps: SavedHostDeps) {
  const { account, store } = deps
  const receivers = new Map<WebContents, WebFrameMain>()
  let telling = false

  const working = () => {
    const status = deps.steps.current()?.status

    return runner.running() || status === 'running' || status === 'paused'
  }
  const recorder = createSavedRecorder({ account, target: deps.target, changed: tell })
  const book = createSavedBook({ ...deps, recorder, working, changed: tell })
  const help = createSavedHelp({
    steps: deps.steps,
    ask: deps.ask ?? (() => null),
    forgetPurchase: deps.forgetPurchase ?? (() => {}),
  })
  const yours = deps.yours && createYours(deps.yours)
  const runner = createSavedRunner({
    ...deps,
    yours,
    help: () => (deps.mayAsk?.() ? help.find : null),
    checkpoint: deps.work.checkpoint,
    changed: () => deps.barChanged(),
  })

  async function stateOf(owner: string): Promise<SavedState> {
    const { vault, list } = await store.read(owner)
    const now = recorder.now()

    return {
      on: deps.on(),
      vault,
      list,
      now: 'steps' in now && !working() ? now.steps : null,
      card: book.card(owner),
      removed: book.removed(owner),
    }
  }

  /** Several changes in a row are told once. */
  function tell() {
    if (telling) return
    telling = true
    queueMicrotask(() => void tellNow())
  }

  async function tellNow() {
    telling = false
    const owner = account()
    const state = owner ? await stateOf(owner).catch(() => null) : null

    for (const [sender, frame] of receivers) {
      if (!sender.isDestroyed() && state && frameOf(sender, frame, deps.trusted(sender)))
        frame.send(SAVED_STATE_IPC, state)
      else receivers.delete(sender)
    }
  }

  /** Runs it, and says on a card where it stopped. Null when it began. */
  function run(owner: string, request: SavedRequest, from = 0): Failure | null {
    const grant = deps.grant()

    if (!grant) return { problem: 'closed' }
    if (working() || deps.answering()) {
      book.show(owner, { kind: 'busy' })

      return { problem: 'busy' }
    }
    // The rules may have grown since it was saved.
    const problem = unsavable(request.steps)

    if (problem) {
      book.show(owner, { kind: 'refused', why: problem.why })

      return { problem: problem.why }
    }
    if (grant.mode === 'show') {
      book.show(owner, { kind: 'stopped', request, at: from, reason: 'mode' })

      return { problem: 'other' }
    }
    book.show(owner, null)
    void runner.run(request, from).then((ended) => {
      if (ended.how === 'stopped')
        book.show(owner, { kind: 'stopped', request, at: ended.at, reason: ended.reason })
      if (ended.how === 'done' && ended.renamed) book.offer(owner, request, ended.renamed)
    })

    return null
  }

  async function obey(owner: string, command: SavedCommand): Promise<Failure | null> {
    const find = async (id: string) => (await store.read(owner)).list.find((one) => one.id === id)

    switch (command.type) {
      case 'state':
        return null
      case 'close':
        book.show(owner, null)

        return null
      case 'startOver':
        await store.erase(owner)
        book.show(owner, null)

        return null
      case 'remove':
        if (!(await book.remove(owner, command.id))) return { problem: 'nothing' }
        if (book.card(owner)) book.show(owner, null)

        return null
      case 'restore':
        return book.restore(owner, command.id)
      case 'askName': {
        const now = recorder.now()

        if (!('steps' in now)) return { problem: now.why }
        book.show(owner, { kind: 'name', problem: null, said: '', steps: now.steps })

        return null
      }
      case 'name': {
        const card = book.card(owner)

        if (card?.kind !== 'name') return { problem: 'nothing' }
        await book.keep(owner, command.name, card.steps)

        return null
      }
      case 'replace':
        return book.replace(owner)
      case 'update':
        return book.update(owner)
      case 'save':
        return book.save(owner, command)
      case 'run': {
        const request = await find(command.id)

        if (!request || (command.from ?? 0) >= request.steps.length) return { problem: 'nothing' }

        return run(owner, request, command.from)
      }
    }
  }

  deps.ipc.handle(SAVED_IPC, async (event, command: unknown): Promise<SavedReply | null> => {
    const { sender, senderFrame } = event
    const trusts = () => frameOf(sender, senderFrame, deps.trusted(sender))
    const owner = account()

    if (!owner || !senderFrame || !trusts() || !isSavedCommand(command)) return null
    if (!receivers.has(sender)) sender.once('destroyed', () => receivers.delete(sender))
    receivers.set(sender, senderFrame)
    // Off, the list can still be read and erased.
    const idle = ['state', 'close', 'remove', 'restore', 'startOver'].includes(command.type)
    const failed = deps.on() || idle ? await obey(owner, command) : { problem: 'off' as const }

    if (account() !== owner || !trusts()) return null

    return failed ? { ok: false, ...failed } : { ok: true, state: await stateOf(owner) }
  })

  return {
    recorder,
    /** A list of steps is over, whoever asked for it. */
    over(job: Parameters<typeof help.over>[0] & Parameters<typeof runner.over>[0]) {
      help.over(job)
      runner.over(job)
      recorder.job(job.steps, job.report)
    },
    plannedFor: help.plannedFor,
    /** What the person wrote or said, when it is about a saved request. Null when it is not. */
    async hears(text: string): Promise<QuickRunResult | null> {
      const owner = account()

      if (!owner || !deps.on() || !deps.grant()) return null
      if (parseLocalVoiceControl(text) === 'cancel' && runner.cut()) return DONE
      const phrase = readPhrase(text, deps.locale())

      if (phrase) return (await book.said(owner, phrase)) ? DONE : null
      // Something else is asked for now.
      if (book.card(owner)) book.show(owner, null)
      if (text.length > 200) return null
      const { list } = await store.read(owner)
      const request = book.named(list, text)

      if (!request) return null
      if (deps.work.paused())
        return { handled: true, ok: false, intent: 'control', error: 'quick_paused' }
      run(owner, request)

      return DONE
    },
    cut: () => runner.cut(),
    /** Continue, in the bar, while a request waits for a password. */
    carryOn: () => yours?.carryOn() ?? false,
    changed: tell,
    /** For the bar: which request is being done again, and where it is. */
    bar(): BarSaved | null {
      const now = runner.progress()

      return (
        now && {
          name: now.request.name,
          at: now.at,
          total: now.request.steps.length,
          step: (now.help && now.state === 'running'
            ? controlOf(now.request.steps[now.at]!)
            : stepWords(now.request.steps[now.at]!, deps.locale(), true)
          ).slice(0, 200),
          state: now.state,
          ...(now.help && { help: true as const }),
          ...(now.yours && { yours: now.yours }),
        }
      )
    },
    dispose() {
      runner.dispose()
      recorder.dispose()
      receivers.clear()
      deps.ipc.removeHandler(SAVED_IPC)
    },
  }
}
