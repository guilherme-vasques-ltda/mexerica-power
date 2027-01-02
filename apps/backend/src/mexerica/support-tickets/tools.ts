// The Bot's tool for reporting a problem to the Mexerica team (MEP-991). It sends nothing: it
// keeps the report, masked, as a proposal and draws the card where the person sees exactly what
// would leave and decides. Only the person's own app session can send it, never the Bot.
import { config } from '@/config'
import { supportTicketsAvailable } from '@/config/mexerica-support-tickets'
import { publishPreviewFrame } from '@/lib/claude-code-preview/run-frame-bridge'
import { toolError, toolResult } from '@/lib/mcp/protocol'
import { logEvent } from '@/lib/observability'

import { BRAND_NAME } from '../brand'
import { ownerDmTurn } from '../memory-control/owner-dm-turn'
import { signedInOwnerDmTurn } from '../notebooks/turn'
import { REPORT_CARD } from '../turn-cards/kept'

import { maskReportText } from './mask'
import { mongoSupportReportStore, REPORT_KINDS } from './store'
import { reportRuntime } from './view'

import type { ReportKind, SupportReportStore } from './store'
import type {
  PreviewToolContext,
  PreviewToolModule,
  PublishPreviewFrame,
} from '@/lib/claude-code-preview/preview-tool-context'

export const REPORT_TOOL = 'mexerica_report_problem'
export { REPORT_CARD }

/** How long the person has to send a card. */
export const REPORT_CARD_TTL_MS = 60 * 60_000
/** A report, text and facts together, never passes this. */
export const REPORT_MAX_BYTES = 1_000_000

export const LIMITS = { title: [5, 200], description: [20, 20_000], steps: [0, 10_000] } as const

export type ReportToolDeps = {
  store: SupportReportStore
  publish: PublishPreviewFrame
  now: () => Date
  available: () => boolean
  ownerPost?: typeof ownerDmTurn
}

const defaults: ReportToolDeps = {
  store: mongoSupportReportStore,
  publish: publishPreviewFrame,
  now: () => new Date(),
  available: () => supportTicketsAvailable(config.mexericaSupportTickets),
}

function text(args: Record<string, unknown>, field: keyof typeof LIMITS): string | null {
  const value = args[field]
  const [min, max] = LIMITS[field]

  if (value === undefined && min === 0) return ''
  if (typeof value !== 'string') return null
  const trimmed = value.trim()

  return trimmed.length >= min && trimmed.length <= max ? trimmed : null
}

export async function proposeReport(
  ctx: PreviewToolContext,
  args: Record<string, unknown>,
  deps: ReportToolDeps,
) {
  const typedHere = ctx.turnOrigin !== 'trigger' && ctx.turnHuman !== false

  // What the owner writes in the Agent's own chat reaches it as a trigger.
  const ownerPost = deps.ownerPost ?? (args.source === 'dev' ? signedInOwnerDmTurn : ownerDmTurn)

  if (!typedHere && !(await ownerPost(ctx)))
    return toolError('Reports are sent only from a live chat with the person, never on your own.')
  const title = text(args, 'title')
  const description = text(args, 'description')
  const steps = text(args, 'steps')

  if (title === null) return toolError('Pass `title`: one line, 5 to 200 characters.')
  if (description === null) return toolError('Pass `description`: 20 to 20000 characters.')
  if (steps === null) return toolError('`steps` takes up to 10000 characters.')
  const kind: ReportKind = REPORT_KINDS.find((k) => k === args.kind) ?? 'bug'
  const report = {
    userId: ctx.userId,
    teamId: ctx.teamId,
    sessionId: ctx.sessionId,
    origin: args.source === 'dev' ? ('dev' as const) : ('bot' as const),
    kind,
    title: maskReportText(title),
    description: maskReportText(description),
    ...(steps ? { steps: maskReportText(steps) } : {}),
    ...(reportRuntime(ctx.agentRuntime) ? { runtime: reportRuntime(ctx.agentRuntime) } : {}),
  }

  if (Buffer.byteLength(JSON.stringify(report)) > REPORT_MAX_BYTES)
    return toolError('This report is over 1 MB: shorten it.')
  const saved = await deps.store.create(report, deps.now(), REPORT_CARD_TTL_MS)
  const reportId = saved._id.toHexString()
  const toolCallId = `mexerica-support-report-${reportId}`

  await deps
    .publish(ctx, {
      type: 'tool-input-available',
      toolCallId,
      toolName: REPORT_CARD,
      input: { mexericaSupportReport: { reportId } },
    })
    .catch(() => {})
  await deps
    .publish(ctx, { type: 'tool-output-available', toolCallId, output: { reportId } })
    .catch(() => {})
  logEvent('info', 'mexerica.support_ticket.proposed', {
    session_id: ctx.sessionId,
    report_id: reportId,
    origin: report.origin,
  })

  return toolResult({
    reportId,
    sent: false,
    shown: { title: saved.title, description: saved.description, steps: saved.steps ?? null },
    next:
      'Nothing was sent. The person sees a card below your message with exactly this text, secrets and personal data already hidden, ' +
      `and a button to send it to the ${BRAND_NAME} team or dismiss it. Point to the card in one short sentence in their language. ` +
      `The card opens in the ${BRAND_NAME} Desktop app; on another app, tell them to open this chat on the Desktop to send it. ` +
      'They can add screenshots there and mark each one that goes. ' +
      'Never say it was sent: only their button sends it. On an app that supports it, the person can also edit the text in the card before sending; if they ask you to change it, call this tool again for a new card.',
  })
}

const description =
  `Prepare a report of a problem with ${BRAND_NAME} itself for the ${BRAND_NAME} team. It sends nothing: the person sees a card with exactly what would be sent and decides there. ` +
  `Offer it when the person complains about something ${BRAND_NAME} does wrong and you confirmed it, or when the app itself fails (a screen or tool of the app that breaks, the same app error over and over). ` +
  'Never offer it for an outside service or provider, a usage limit, a missing permission or your own mistake, and at most once per problem in a conversation. ' +
  'When the person\'s message starts with @dev or /dev, they are reporting a problem themselves: call this tool with `source: "dev"`, using their words, after asking only for what is missing to reproduce it. ' +
  'Write the title and description in the language of the person. Include what happened, what was expected and the steps; never include keys, passwords, tokens, e-mail addresses or other personal data (the server hides the obvious ones anyway). ' +
  'No files or scripts: the person can add screenshots in the card and marks each one that goes.'

const definitions = [
  {
    name: REPORT_TOOL,
    description,
    inputSchema: {
      type: 'object',
      properties: {
        kind: {
          type: 'string',
          enum: [...REPORT_KINDS],
          description: '`bug` for something broken, `feature` for something missing.',
        },
        title: { type: 'string', description: 'One-line summary, 5 to 200 characters.' },
        description: {
          type: 'string',
          description: 'What happened and what was expected, 20 to 20000 characters.',
        },
        steps: { type: 'string', description: 'Steps to reproduce, when known.' },
        source: {
          type: 'string',
          enum: ['bot', 'dev'],
          description: '`dev` when the person asked with @dev or /dev; `bot` when you offered it.',
        },
      },
      required: ['title', 'description'],
      additionalProperties: false,
    },
  },
] as const

/** The report tool; none on a server that does not take reports. */
export function supportReportToolModule(
  overrides: Partial<ReportToolDeps> = {},
): PreviewToolModule {
  const deps = { ...defaults, ...overrides }

  if (!deps.available()) return { definitions: [], handlers: () => ({}) }

  return {
    definitions,
    handlers: (ctx) => ({ [REPORT_TOOL]: (args) => proposeReport(ctx, args, deps) }),
  }
}
