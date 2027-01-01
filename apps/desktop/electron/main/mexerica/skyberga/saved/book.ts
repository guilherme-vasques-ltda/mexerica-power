// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a sentence or a button does to the saved list, and the card that says how it went.
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

import { MAX_SAVED } from '../../../../../shared/mexerica/skyberga-saved/types.ts'

import { cleanName, nameKey, nameProblem } from './names.ts'
import { readStep, readSteps } from './read-step.ts'
import { unsavable } from './savable.ts'

import type { Locale } from '../../../../../shared/mexerica/skyberga-saved/step-words.ts'
import type {
  EditedStep,
  SavedCard,
  SavedProblem,
  SavedRequest,
  SavedStep,
} from '../../../../../shared/mexerica/skyberga-saved/types.ts'
import type { SavedPhrase } from './phrases.ts'
import type { Target } from './read-step.ts'
import type { SkybergaRecorder } from './recorder.ts'
import type { SkybergaSavedStore } from './store.ts'

export type Failure = { problem: SavedProblem; at?: number }
type Deps = {
  store: SkybergaSavedStore
  recorder: Pick<SkybergaRecorder, 'now'>
  account: () => string | null
  locale: () => Locale
  target: Target
  /** Steps are still being done. */
  working: () => boolean
  changed: () => void
}

/** Undo waits this long. */
const UNDO_MS = 10 * 60_000

export function createSavedBook(deps: Deps) {
  let card: { account: string; now: SavedCard } | null = null
  /** In memory alone: nothing erased stays on the disk. */
  let removed: { account: string; request: SavedRequest; at: number; on: number } | null = null

  const show = (account: string, now: SavedCard | null) => {
    card = now && { account, now }
    deps.changed()
  }
  const named = (list: readonly SavedRequest[], name: string) =>
    list.find((one) => nameKey(one.name) === nameKey(name))

  /** Writes one request over the one with its id, or after the others. */
  async function put(account: string, request: SavedRequest): Promise<Failure | null> {
    let full = false
    const written = await deps.store.change(account, (list) => {
      const at = list.findIndex(({ id }) => id === request.id)

      if (at >= 0) return list.with(at, request)
      full = list.length >= MAX_SAVED

      return full ? list : [...list, request]
    })

    if (!written) return { problem: 'vault' }
    deps.changed()

    return full ? { problem: 'full' } : null
  }

  /** Saves with what was said, or shows what is in the way. */
  async function keep(account: string, said: string, steps: SavedStep[]) {
    const problem = unsavable(steps)
    const wrong = nameProblem(said)
    const { vault, list } = await deps.store.read(account)

    if (vault !== 'ready') return show(account, { kind: 'vault' })
    if (problem) return show(account, { kind: 'refused', why: problem.why })
    // A secret said as a name is not shown back either.
    if (wrong)
      return show(account, {
        kind: 'name',
        problem: wrong,
        said: wrong === 'secret' ? '' : said.slice(0, 60),
        steps,
      })
    const existing = named(list, said)

    if (existing) return show(account, { kind: 'taken', existing, steps })
    const request = { id: randomUUID(), name: cleanName(said), steps }
    const failed = await put(account, request)

    if (failed) show(account, { kind: failed.problem === 'full' ? 'full' : 'vault' })
    else show(account, { kind: 'saved', request })
  }

  async function remove(account: string, id: string) {
    let gone: { request: SavedRequest; at: number } | null = null
    const written = await deps.store.change(account, (list) => {
      const at = list.findIndex((one) => one.id === id)
      const request = list[at]

      if (request) gone = { request, at }

      return list.filter((one) => one.id !== id)
    })

    if (!written || !gone) return null
    removed = { account, ...(gone as { request: SavedRequest; at: number }), on: Date.now() }
    deps.changed()

    return removed.request
  }

  const undoable = (account: string) =>
    removed?.account === account && Date.now() - removed.on < UNDO_MS ? removed : null

  return {
    card: (account: string) => (card?.account === account ? card.now : null),
    removed: (account: string) => undoable(account)?.request ?? null,
    show,
    named,
    keep,
    remove,
    async restore(account: string, id: string): Promise<Failure | null> {
      const back = undoable(account)

      if (back?.request.id !== id) return { problem: 'nothing' }
      const written = await deps.store.change(account, (list) =>
        named(list, back.request.name) ? list : list.toSpliced(back.at, 0, back.request),
      )

      if (!written) return { problem: 'vault' }
      removed = null
      if (card?.now.kind === 'removed') card = null
      deps.changed()

      return null
    },
    /** What the phrase came to. False when it is for the conversation instead. */
    async said(account: string, phrase: SavedPhrase): Promise<boolean> {
      if (phrase.kind === 'save') {
        if (deps.working()) show(account, { kind: 'refused', why: 'busy' })
        else {
          const now = deps.recorder.now()

          // With nothing done here, "this" is something of the conversation, such as a document.
          if (!('steps' in now) && now.why === 'nothing') return false
          if ('steps' in now) await keep(account, phrase.name, now.steps)
          else show(account, { kind: 'refused', why: now.why })
        }

        return true
      }
      if (phrase.kind === 'when') {
        const read = await readSteps(phrase.rest, deps.locale(), deps.target)

        if ('steps' in read) await keep(account, phrase.name, read.steps)
        else show(account, { kind: 'unclear', part: read.unclear.slice(0, 200) })

        return true
      }
      const { vault, list } = await deps.store.read(account)
      const request = named(list, phrase.name)

      if (!request && !phrase.sure) return false
      if (vault !== 'ready') show(account, { kind: 'vault' })
      else if (!request) show(account, { kind: 'missing', name: phrase.name.slice(0, 60) })
      else if (await remove(account, request.id)) show(account, { kind: 'removed', request })

      return true
    },
    /** From the editor: every step, as it was or as the person wrote it. */
    async save(
      account: string,
      { id, name, steps: edited }: { id?: string; name: string; steps: EditedStep[] },
    ): Promise<Failure | null> {
      const wrong = nameProblem(name)

      if (wrong) return { problem: wrong }
      const steps: SavedStep[] = []

      for (const [at, one] of edited.entries()) {
        const read = 'step' in one ? one.step : readStep(one.text, deps.locale(), one.was)
        const changed = 'text' in one && !(one.was && read === one.was)
        const step = read?.action === 'open_app' && changed ? await deps.target(read.app) : read

        if (!step) return { problem: 'unclear', at }
        steps.push(step)
      }
      const problem = unsavable(steps)

      if (problem)
        return { problem: problem.why, ...(problem.at !== undefined && { at: problem.at }) }
      const { vault, list } = await deps.store.read(account)
      const same = named(list, name)

      if (vault !== 'ready') return { problem: 'vault' }
      if (same && same.id !== id) return { problem: 'taken' }

      return put(account, { id: id ?? randomUUID(), name: cleanName(name), steps })
    },
    /** One step was found under another name: the person decides whether to keep it. */
    offer(account: string, request: SavedRequest, { at, step }: { at: number; step: SavedStep }) {
      if (!unsavable(request.steps.with(at, step)))
        show(account, { kind: 'renamed', request, at, step })
    },
    async update(account: string): Promise<Failure | null> {
      const now = card?.account === account ? card.now : null

      if (now?.kind !== 'renamed') return { problem: 'nothing' }
      const { list } = await deps.store.read(account)
      const saved = list.find(({ id }) => id === now.request.id)

      // It was edited or erased while the question was there.
      if (!isDeepStrictEqual(saved, now.request)) return { problem: 'nothing' }
      const request = { ...now.request, steps: now.request.steps.with(now.at, now.step) }
      const problem = unsavable(request.steps)

      if (problem) return { problem: problem.why }
      const failed = await put(account, request)

      if (!failed) show(account, { kind: 'saved', request })

      return failed
    },
    /** The steps waiting on a card take the place of the ones that had the name. */
    async replace(account: string): Promise<Failure | null> {
      const now = card?.account === account ? card.now : null

      if (now?.kind !== 'taken') return { problem: 'nothing' }
      const request = { ...now.existing, steps: now.steps }
      const failed = await put(account, request)

      if (!failed) show(account, { kind: 'saved', request })

      return failed
    },
  }
}

export type SkybergaSavedBook = ReturnType<typeof createSavedBook>
