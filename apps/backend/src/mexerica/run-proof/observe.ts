// Follows the calls of one turn and says, at its end, what came of them (MEP-474). It hears only
// the runtime's updates, never what the Bot writes: trying is not doing, and a call with no result
// is told as not confirmed.
import { callRole, fieldsOf, subjectsOf } from './call'
import { proofPart } from './part'

import type { CallRole, Subject, ToolUpdate } from './call'
import type { ProofItem, ProofPart, ProofState, RunProof } from './part'

type Call = {
  role: CallRole | null
  input?: unknown
  subjects: Subject[]
  end?: 'completed' | 'failed' | 'refused' | 'cancelled'
  exitedBadly?: true
  background?: true
}
type Outcome = ProofItem & { key: string }

const MAX_CALLS = 2000
const MAX_ITEMS = 6

const badExit = (value: unknown) => typeof value === 'number' && value !== 0

function saysFailed(output: unknown): boolean {
  const outer = fieldsOf(output)

  // OpenCode says how a command ended in `metadata.exit`.
  return (
    badExit(fieldsOf(outer.metadata).exit) ||
    [outer, fieldsOf(outer.result)].some(
      (one) => one.isError === true || badExit(one.exitCode) || badExit(one.exit_code),
    )
  )
}

function endOf(update: ToolUpdate, call: Call): Call['end'] {
  const { status, acpCall } = update

  // The permission bridge closes a refused call itself, without a word from the runtime.
  if (status === 'failed') return update.revealed && !acpCall ? 'refused' : 'failed'
  if (status === 'cancelled' || status === 'canceled') return 'cancelled'
  if (status !== 'completed') return undefined

  return acpCall?.didNotRun || call.exitedBadly || saysFailed(update.rawOutput)
    ? 'failed'
    : 'completed'
}

function stateOf({ role, end, background }: Call): ProofState | null {
  if (role?.kind === 'quiet' || role?.kind === 'ask') return null
  if (end === 'failed' || end === 'refused') return end
  if (role?.reads) return end === 'completed' ? 'read' : null
  if (end !== 'completed' || background) return 'unconfirmed'

  return role?.shown ? null : 'done'
}

function outcomesOf([id, call]: [string, Call]): Outcome[] {
  const state = stateOf(call)

  if (!state) return []
  const role: CallRole = call.role ?? { kind: 'action' }
  const kind = role.kind as ProofItem['kind']
  const about: Subject[] = call.subjects.length > 0 ? call.subjects : [{ key: id }]

  return about.map(({ key, name }) => ({
    state,
    kind,
    ...(name ? { name } : {}),
    ...(role.tool ? { tool: role.tool } : {}),
    key: `${kind}:${role.reads ? 'read' : 'act'}:${key}`,
  }))
}

/**
 * One success and one problem at most for each thing. A success takes back the problem before it;
 * a problem after a success is told beside it.
 */
function settled(calls: Iterable<[string, Call]>): Outcome[] {
  const last = new Map<string, Outcome>()

  for (const outcome of [...calls].flatMap(outcomesOf)) {
    const good = outcome.state === 'done' || outcome.state === 'read'

    if (good) last.delete(`problem:${outcome.key}`)
    last.set(`${good ? 'good' : 'problem'}:${outcome.key}`, outcome)
  }

  return [...last.values()]
}

function itemsOf(outcomes: Outcome[]): ProofItem[] {
  const seen = new Set<string>()
  const taken = new Map<ProofState, number>()

  return outcomes.flatMap(({ key: _key, ...item }) => {
    const good = item.state === 'done' || item.state === 'read'
    const same = JSON.stringify(item)
    const count = taken.get(item.state) ?? 0

    if ((good && !item.name && !item.tool) || seen.has(same) || count >= MAX_ITEMS) return []
    seen.add(same)
    taken.set(item.state, count + 1)

    return [item]
  })
}

function factsOf(calls: Map<string, Call>, continues: boolean): RunProof | null {
  const outcomes = settled(calls).filter((one) => !continues || one.state !== 'unconfirmed')
  const count = (state: ProofState, ...kinds: ProofItem['kind'][]) =>
    outcomes.filter((one) => one.state === state && (!kinds.length || kinds.includes(one.kind)))
      .length
  const asked = [...calls.values()].filter(
    ({ role, end }) => role?.kind === 'ask' && end !== 'failed' && end !== 'refused',
  ).length

  if (outcomes.length === 0 && asked === 0) return null

  return {
    v: 1,
    read: {
      files: count('read', 'file'),
      pages: count('read', 'page'),
      searches: count('read', 'search'),
    },
    done: {
      files: count('done', 'file'),
      messages: count('done', 'message'),
      commands: count('done', 'command'),
      other: count('done', 'action', 'helper'),
    },
    asked,
    failed: count('failed'),
    unconfirmed: count('unconfirmed'),
    refused: count('refused'),
    items: itemsOf(outcomes),
  }
}

export function observeRunProof(chats: readonly string[] = []) {
  const calls = new Map<string, Call>()

  return {
    tool(update: ToolUpdate): void {
      const known = calls.get(update.toolCallId)

      if (known?.end || (!known && calls.size >= MAX_CALLS)) return
      const call: Call = known ?? { role: null, subjects: [] }
      const { bashTerminal } = update.acpCall ?? {}

      calls.set(update.toolCallId, call)
      call.input = update.rawInput ?? call.input
      // A command stays one: its later updates can bring a title cut from its own text.
      if (call.role?.kind !== 'command')
        call.role = callRole(update, call.input, chats) ?? call.role
      if (call.role) {
        const found = subjectsOf(update, call.input, call.role)

        if (found.length > 0) call.subjects = found
      }
      if (bashTerminal?.exitCode) call.exitedBadly = true
      if (bashTerminal?.background || fieldsOf(call.input).run_in_background === true)
        call.background = true
      call.end = endOf(update, call)
    },
    /**
     * The receipt as a part for the reply, or none when there is nothing to tell. `continues`:
     * another run goes on from here, so a call still open is not yet one without a result.
     */
    parts: ({ continues = false } = {}): ProofPart[] => {
      const facts = factsOf(calls, continues)

      return facts ? [proofPart(facts)] : []
    },
  }
}
