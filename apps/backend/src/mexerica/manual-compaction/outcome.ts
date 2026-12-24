// MEP-1981: which command compacts an agent's session, and what counts as proof that it did.
import type { AgentCommand } from '@/lib/claude-code-preview/runtime-execution-snapshot'
import type { OpenAbProvider } from '@/lib/claude-code-preview/runtime-provider'
import type { ContextUsage } from '@/mexerica/context-usage'

export type CompactionResult =
  | 'compacted'
  /** The agent has no compaction of its own: its next message opens a session on the recent history. */
  | 'renewed'
  | 'nothing'
  | 'busy'
  | 'offline'
  | 'failed'
  /** The agent ended without saying that it compacted. */
  | 'unconfirmed'

/** What a manual compaction turn saw. */
export type CompactionEvidence = {
  text: string
  /** The agent's own compaction step, as the patched Claude and Codex adapters report it. */
  step?: { status: string; detail: string }
  usage?: ContextUsage
}

/** Agents whose pinned adapter compacts, for a sleeping session that lists no commands yet. */
const NATIVE: Partial<Record<OpenAbProvider, string>> = {
  'claude-code': '/compact',
  codex: '/compact',
  opencode: '/compact',
  pi: '/compact',
  hermes: '/compress',
}

export function nativeCompactCommand(
  provider: OpenAbProvider,
  commands?: readonly AgentCommand[],
): string | undefined {
  if (!commands) return NATIVE[provider]
  if (commands.some(({ name }) => name === 'compact')) return '/compact'

  return provider === 'hermes' && commands.some(({ name }) => name === 'compress')
    ? '/compress'
    : undefined
}

const COMPACTION_STEP = /^Context (?:compacting|compacted|compaction failed)$/
const NOTHING = /not enough messages|nothing to comp(?:act|ress)/i
const CONFIRMED = /^(?:Context compressed:|Compaction completed\.)/m

export const nothingToCompact = (text: string) => NOTHING.test(text)

export function compactionStep(update: {
  kind: string
  title?: string
  status?: string
  rawOutput?: unknown
}): CompactionEvidence['step'] {
  if (update.kind !== 'tool' || !COMPACTION_STEP.test(update.title ?? '')) return undefined

  return {
    status: update.status ?? '',
    detail: typeof update.rawOutput === 'string' ? update.rawOutput : '',
  }
}

export function compactionResult(
  { text, step, usage }: CompactionEvidence,
  before?: ContextUsage,
): CompactionResult {
  if (step?.status === 'failed') return nothingToCompact(step.detail) ? 'nothing' : 'failed'
  if (step?.status === 'completed' || CONFIRMED.test(text)) return 'compacted'
  if (nothingToCompact(text)) return 'nothing'
  if (before && usage && usage.model === before.model && usage.usedTokens < before.usedTokens)
    return 'compacted'

  return 'unconfirmed'
}
