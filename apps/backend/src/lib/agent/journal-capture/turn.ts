import { trackAgentProducer } from '@/lib/agent/producer-drain'
import { nuphosToolName } from '@/lib/claude-code-preview/preview-agent-update'

import { AgentJournal } from './journal'

import type { AgentJournalInit } from './types'
import type { PreviewAgentUpdate } from '@/lib/claude-code-preview/preview-agent-update'
import type { PreviewToolStep } from '@/lib/claude-code-preview/preview-transcript'

type ToolUpdate = Extract<PreviewAgentUpdate, { kind: 'tool' }>

/** For a runtime that gives a call a kind and no name. */
const KIND_NAMES: Record<string, string> = {
  execute: 'Bash',
  edit: 'Edit',
  delete: 'Delete',
  move: 'Move',
  read: 'Read',
  search: 'Search',
  fetch: 'Fetch',
}

/** Never the title: it can be the command itself, and people outside the conversation see this name. */
function toolName(update: ToolUpdate, known: string | undefined): string | undefined {
  return (
    nuphosToolName(update.mcpToolId) ??
    update.acpCall?.tool ??
    update.mcpToolId ??
    known ??
    KIND_NAMES[update.acpCall?.callKind ?? '']
  )
}

const isEmpty = (input: unknown) =>
  input === undefined || (typeof input === 'object' && input !== null && !Object.keys(input).length)

/**
 * Journals the calls of one turn, in order, from the steps its conversation stores: what is hidden
 * there is hidden here. `requestId` is the turn's execution id, which another replica that takes
 * the turn over keeps, so a call both of them saw is journaled once.
 */
export function journalTurnTools(turn: AgentJournalInit, steps: () => PreviewToolStep[]) {
  const journal = new AgentJournal(turn)
  const names = new Map<string, string | undefined>()
  const written = new Set<string>()
  const started = new Set<string>()
  let queue = Promise.resolve()

  const write = (step: PreviewToolStep) => {
    const call = { toolName: names.get(step.toolCallId) ?? 'tool', toolCallId: step.toolCallId }
    const { input, output, errorText, startedAt, completedAt } = step
    const over = output !== undefined || errorText !== undefined
    const before = queue
    // Its start was seen, and journaled, by the server that ran the turn before this one.
    const resumed = !started.has(step.toolCallId) && isEmpty(input)

    if (over) written.add(step.toolCallId)
    queue = trackAgentProducer(() =>
      before.then(async () => {
        if (!resumed) await journal.toolIntent({ ...call, input })
        if (!over) return
        await journal.toolResult({
          ...call,
          success: errorText === undefined,
          output: errorText ?? output,
          durationMs: startedAt && completedAt ? completedAt - startedAt : 0,
        })
      }),
    ).catch(() => {})
  }

  return {
    /** Call it once the turn's steps hold this update. */
    tool: (update: ToolUpdate) => {
      const id = update.toolCallId

      if (update.acpCall?.started) started.add(id)
      names.set(id, toolName(update, names.get(id)))
      if (update.status !== 'completed' && update.status !== 'failed') return
      if (written.has(id)) return
      const step = steps().find(({ toolCallId }) => toolCallId === id)

      if (step) write(step)
    },
    /** The turn ended or left this server: calls with no answer stay on record without a result. */
    end: () => {
      for (const step of steps())
        if (names.has(step.toolCallId) && !written.has(step.toolCallId)) write(step)

      return queue
    },
  }
}
