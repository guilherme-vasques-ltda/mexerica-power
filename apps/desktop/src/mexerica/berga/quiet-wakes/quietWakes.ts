import { failedOutput } from '../../../components/agent/panel/activity.ts'
import { withoutNoResponsePlaceholder } from '../../../components/agent/panel/stoppedTurn.ts'
import { TURN_PART } from '../../chat/checkpoints/turnPart.ts'
import { PROBLEMS, PROOF_PART, proofRows, readProofPart } from '../../run-proof/proof.ts'

import type { Message } from '../../../components/agent/panel/model'
import type { Part, ToolPart } from '../../../components/agent/panel/parts'
import type { ProofPart } from '../../run-proof/proof'

export type QuietGroup = { messages: Message[]; count: number }
export type QuietWakes = { hidden: Set<string>; groups: Map<string, QuietGroup> }

/** The runtime's "(no response)": how a turn says it has nothing to tell. */
const isSilence = (part: Part) => withoutNoResponsePlaceholder([part]).length === 0

/** Read tools by exact name: the runtime's own, then Mexerica's. A tool not listed stays in sight. */
const NATIVE_READS = new Set([
  'Read',
  'read_file',
  'NotebookRead',
  'Grep',
  'Glob',
  'LS',
  'ToolSearch',
])
const OWN_READS = new Set(
  ['skill', 'plan_get', 'mexerica_docs', 'team_directory', 'bot_status', 'task_status'].concat([
    'memory_search',
    'berga_overview',
    'berga_directory',
  ]),
)
const isReadName = (name: string) =>
  NATIVE_READS.has(name) || OWN_READS.has(name.replace(/^(?:mcp__nuphos__|nuphos: )/u, ''))

const isQuietRead = (part: ToolPart) =>
  isReadName(part.toolName) &&
  part.state === 'output-available' &&
  !failedOutput(part.output) &&
  !part.outsideSignals?.length &&
  !part.needsFullAccess &&
  !part.approval &&
  part.authorization?.decision !== 'require_auth'

const READ_ROWS = new Set(['files', 'pages', 'searches'])

/** A receipt that shows nothing but what was read. Zen mode draws only its problems. */
function isReadReceipt(part: ProofPart, zen: boolean): boolean {
  const proof = readProofPart(part)?.data

  return (proof ? proofRows(proof) : [])
    .filter(({ key }) => !zen || PROBLEMS.has(key))
    .every(({ key }) => READ_ROWS.has(key))
}

/**
 * The only parts a silent turn may fold. Everything else is for the person: any text, any card or
 * control, and any part this app does not know.
 */
function isCalm(part: Part, zen: boolean): boolean {
  if (part.type === 'reasoning' || part.type === 'step-start' || part.type === TURN_PART)
    return true
  // Only tells which memories were recalled. Saving or proposing one is another part.
  if (part.type === 'memory-provenance') return true
  if (part.type === 'text') return !part.text.trim() || isSilence(part)
  if (part.type === 'tool') return isQuietRead(part)

  // The opened line draws this receipt. Anything else stays in sight.
  return part.type === PROOF_PART && isReadReceipt(part, zen)
}

const FILE_OR_FAILURE = new Set(['local-file', 'image', 'transfer-upload', 'turn-interrupted'])

const isAnswer = (part: Part) =>
  part.type === 'text' &&
  part.phase !== 'commentary' &&
  Boolean(part.text.trim()) &&
  !isSilence(part)

/** A turn: the messages that open it, then the replies until the next one of those. */
function turnsOf(messages: Message[]) {
  const turns: { opens: Message[]; replies: Message[] }[] = []

  for (const message of messages) {
    const turn = turns.at(-1)

    if (message.role !== 'user') turn?.replies.push(message)
    else if (turn && !turn.replies.length) turn.opens.push(message)
    else turns.push({ opens: [message], replies: [] })
  }

  return turns
}

/**
 * Which of Berga's background wakes fold into one line (MEP-2768). A turn with nothing for the
 * person folds whole; one with an answer folds only its wakes; anything in doubt stays.
 * A group is keyed by its first message, where its line is drawn.
 */
export function quietWakes(
  messages: Message[],
  {
    running,
    protectedIds,
    boundaryIds,
    zen = false,
  }: {
    running: boolean
    protectedIds: ReadonlySet<string>
    boundaryIds: ReadonlySet<string>
    zen?: boolean
  },
): QuietWakes {
  const hidden = new Set<string>()
  const groups = new Map<string, QuietGroup>()
  let group: QuietGroup | undefined
  const turns = turnsOf(messages)

  turns.forEach(({ opens, replies }, index) => {
    const all = [...opens, ...replies]
    const candidate =
      opens.every((message) => message.metadata?.bergaWake) &&
      replies.length > 0 &&
      !(running && index === turns.length - 1) &&
      !all.some((message, at) => at > 0 && boundaryIds.has(message.id)) &&
      !all.some((message) => protectedIds.has(message.id) || message.stoppedByUser) &&
      !replies.some((reply) => reply.parts.some((part) => FILE_OR_FAILURE.has(part.type)))
    const silent =
      candidate &&
      opens.every((message) => message.metadata?.bergaWake === 'quiet') &&
      replies.every((reply) => reply.parts.every((part) => isCalm(part, zen)))
    const answered = candidate && !silent && replies.some((reply) => reply.parts.some(isAnswer))

    if (!silent && !answered) {
      group = undefined

      return
    }
    if (!group || boundaryIds.has(opens[0].id)) {
      group = { messages: [], count: 0 }
      groups.set(opens[0].id, group)
    }
    for (const message of silent ? all : opens) {
      group.messages.push(message)
      hidden.add(message.id)
    }
    group.count += opens.length
    // A visible answer closes the line.
    if (answered) group = undefined
  })

  return { hidden, groups }
}
