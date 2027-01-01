// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a sentence or a button does to the saved list, and the card that says how it went.
import { randomUUID } from 'node:crypto'

import { readStep } from '../../../../../shared/mexerica/skyberga-saved/step-words.ts'

import { nameKey, nameProblem } from './names.ts'
import { readSteps } from './phrases.ts'
import { instantStep } from './recorder.ts'
import { unsavable } from './savable.ts'
import { holdsSecret } from './secrets.ts'

import type {
  SavedCard,
  SavedCommand,
  SavedProblem,
  SavedRequest,
  SavedStep,
} from '../../../../../shared/mexerica/skyberga-saved/types.ts'
import type { SavedPhrase, Target } from './phrases.ts'
import type { SkybergaRecorder } from './recorder.ts'
import type { SkybergaSavedStore } from './store.ts'

export type BookDeps = {
  store: SkybergaSavedStore
  target: Target
  account: () => string | null
  /** The switch, on a Mac. */
  on: () => boolean
  recorder: SkybergaRecorder
  /** A job of the step engine is still in course. */
  working: () => boolean
  run: (request: SavedRequest, from?: number) => SavedProblem | null
}

export type Failure = { problem: SavedProblem; at?: number }

export function createBook(deps: BookDeps) {
  let card: { account: string; value: SavedCard } | null = null
  /** Deleted in this run of the app, for Undo. */
  const removed = new Map<string, { account: string; request: SavedRequest }>()

  const show = (owner: string, value: SavedCard | null) => {
    card = value && { account: owner, value }
  }
  const read = (owner: string) =>
    deps.store.read(owner).catch(() => ({ vault: 'unreadable' as const, list: [] }))

  const written = (text: string) => {
    const step = instantStep(text)

    return typeof step === 'string' ? null : step
  }

  async function write(owner: string, id: string, request: SavedRequest | null) {
    const still = () => {
      if (deps.account() !== owner) throw new Error('Account changed')
    }

    return deps.store.write(owner, still, id, request).catch(() => false)
  }

  /** Puts one request on disk, or says what is in the way. */
  async function save(
    owner: string,
    name: string,
    steps: SavedStep[],
    id: string = randomUUID(),
  ): Promise<{ request: SavedRequest } | (Failure & { existing?: SavedRequest })> {
    const problem = nameProblem(name)

    if (problem) return { problem }
    const { vault, list } = await read(owner)

    if (vault !== 'ready') return { problem: 'no_vault' }
    const existing = list.find((one) => one.id !== id && nameKey(one.name) === nameKey(name))

    if (existing) return { problem: 'taken', existing }
    const why = unsavable(steps)

    if (why) return { problem: why }
    const request = { id, name: name.trim(), steps }

    return (await write(owner, id, request)) ? { request } : { problem: 'full' }
  }

  /** Saves under a spoken name, and shows in the bar how that went. */
  async function offer(owner: string, name: string, steps: SavedStep[]) {
    const saved = await save(owner, name, steps)

    if ('request' in saved) return show(owner, { kind: 'saved', request: saved.request })
    const { problem, existing } = saved

    if (existing) return show(owner, { kind: 'taken', existing, steps })
    if (problem === 'command' || problem === 'invalid')
      return show(owner, { kind: 'name', problem, said: name, steps })
    // A name that holds a secret is not sent back to the screen.
    if (problem === 'secret' && nameProblem(name) === 'secret')
      return show(owner, { kind: 'name', problem, said: '', steps })
    if (problem === 'nothing' || problem === 'ends' || problem === 'secret' || problem === 'other')
      return show(owner, { kind: 'refused', why: problem })
    // The vault tells by itself; a full list has no card of its own.
    show(owner, problem === 'full' ? { kind: 'refused', why: 'other' } : null)
  }

  /** What was just done, unless a job of the step engine is still at it. */
  function doneNow() {
    return deps.working() ? { why: 'other' as const } : deps.recorder.now()
  }

  async function remove(owner: string, request: SavedRequest) {
    if (!(await write(owner, request.id, null))) return false
    removed.set(request.id, { account: owner, request })
    show(owner, { kind: 'removed', request })

    return true
  }

  /** False when the sentence turns out not to be ours. */
  async function obey(owner: string, phrase: SavedPhrase): Promise<boolean> {
    if (phrase.kind === 'save') {
      const done = doneNow()

      if (done && 'steps' in done) await offer(owner, phrase.name, done.steps)
      else show(owner, { kind: 'refused', why: done?.why ?? 'nothing' })

      return true
    }
    if (phrase.kind === 'remove') {
      const { vault, list } = await read(owner)
      const found = list.find((one) => nameKey(one.name) === nameKey(phrase.name))

      if (found) await remove(owner, found)
      else show(owner, vault === 'ready' ? { kind: 'missing', name: phrase.name } : null)

      return true
    }
    let unclear: { part: string; name: string } | undefined

    for (const { name, steps } of phrase.splits) {
      const found = await readSteps(steps, deps.target, written)

      if ('steps' in found) {
        await offer(owner, name, found.steps)

        return true
      }
      unclear ??= { part: found.part, name }
    }
    // With no comma and no step in sight, it was something else for the Bot.
    if (!phrase.sure || !unclear) return false
    const { part, name } = unclear
    const clean = (text: string) => (holdsSecret(text) ? '' : text)

    show(owner, { kind: 'unclear', part: clean(part), name: clean(name) })

    return true
  }

  /** A step as the person wrote it in the list, or null when it says none. */
  async function rewritten(text: string, was?: SavedStep) {
    const step = readStep(text, was, written)

    if (step?.action !== 'open_app' || step === was) return step
    const found = await readSteps(text, deps.target, written)

    return 'steps' in found && found.steps.length === 1 ? found.steps[0] : null
  }

  async function command(owner: string, asked: SavedCommand): Promise<Failure | { id?: string }> {
    switch (asked.type) {
      case 'state':
        return {}
      case 'close':
        card = null

        return {}
      case 'saveThis': {
        const done = doneNow()

        if (!done || 'why' in done) return { problem: done?.why ?? 'nothing' }
        const saved = await save(owner, asked.name, done.steps)

        if ('request' in saved) {
          show(owner, { kind: 'saved', request: saved.request })

          return { id: saved.request.id }
        }
        if (saved.existing)
          show(owner, { kind: 'taken', existing: saved.existing, steps: done.steps })

        return { problem: saved.problem }
      }
      case 'askName': {
        const done = doneNow()

        show(
          owner,
          done && 'steps' in done
            ? { kind: 'name', problem: null, said: '', steps: done.steps }
            : { kind: 'refused', why: done?.why ?? 'nothing' },
        )

        return {}
      }
      case 'replace': {
        const open = card?.account === owner ? card.value : null

        if (open?.kind !== 'taken') return { problem: 'nothing' }
        const { id, name } = open.existing
        const saved = await save(owner, name, open.steps, id)

        if (!('request' in saved)) return { problem: saved.problem }
        show(owner, { kind: 'saved', request: saved.request })

        return { id }
      }
      case 'save': {
        const steps: SavedStep[] = []

        for (const [at, item] of asked.steps.entries()) {
          const step = 'action' in item ? item : await rewritten(item.text, item.was)

          if (!step) return { problem: 'unclear', at }
          steps.push(step)
        }
        const saved = await save(owner, asked.name, steps, asked.id)

        if (!('request' in saved)) return { problem: saved.problem }
        card = null

        return { id: saved.request.id }
      }
      case 'remove': {
        const found = (await read(owner)).list.find((one) => one.id === asked.id)

        return found && (await remove(owner, found)) ? {} : { problem: 'nothing' }
      }
      case 'restore': {
        const gone = removed.get(asked.id)

        if (gone?.account !== owner) return { problem: 'nothing' }
        const { id, name, steps } = gone.request
        const saved = await save(owner, name, steps, id)

        if (!('request' in saved)) return { problem: saved.problem }
        removed.delete(id)
        card = null

        return { id }
      }
      case 'run': {
        if (!deps.on()) return { problem: 'not_act' }
        const found = (await read(owner)).list.find((one) => one.id === asked.id)

        if (!found) return { problem: 'nothing' }
        card = null
        const problem = deps.run(found, Math.min(asked.from ?? 0, found.steps.length - 1))

        return problem ? { problem } : {}
      }
      case 'startOver':
        if ((await read(owner)).vault === 'unreadable') await deps.store.erase(owner)

        return {}
    }
  }

  return {
    read,
    show,
    obey,
    command,
    card: (owner: string) => (card?.account === owner ? card.value : null),
    clear() {
      card = null
    },
  }
}
