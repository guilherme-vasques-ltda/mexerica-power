import { stepOf } from '../../components/channels/botWork.ts'
import { t } from '../../i18n/index.ts'
import { mexericaToolLabel, stepTitle, toolDisplayName } from '../tool-labels.ts'

import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'

/** A runtime's own kinds of call, under the name each has among the app's tool labels. */
const KINDS = new Map([
  ['read', 'read'],
  ['edit', 'edit'],
  ['delete', 'edit'],
  ['move', 'edit'],
  ['search', 'grep'],
  ['execute', 'bash'],
  ['fetch', 'webfetch'],
])

const RUNNING = new Set(['running', 'in_progress', 'pending'])

export type LiveLine = { text: string; command?: string; callId?: string }

/** What the agent is doing this moment, in the person's language, and the call it is doing it with. */
export function liveLine(runtimeState: RuntimeExecution | undefined): LiveLine {
  const step = stepOf(runtimeState)
  const tool = runtimeState?.tools?.findLast(
    (item) => RUNNING.has(item.status ?? '') || item.terminal?.status === 'running',
  )
  const callId = tool ? { callId: tool.id } : {}

  if (step.kind === 'words') return { text: stepTitle(step.text), ...callId }
  if (step.kind === 'command')
    return { text: mexericaToolLabel('bash'), command: step.command, ...callId }
  if (step.kind === 'thinking') return { text: t('Thinking…') }
  const kind = KINDS.get(tool?.kind ?? '')
  const named = toolDisplayName(step.title) !== step.title || step.title.startsWith('mcp__')

  if (named) return { text: mexericaToolLabel(step.title), ...callId }

  return { text: kind ? mexericaToolLabel(kind) : stepTitle(step.title), ...callId }
}
