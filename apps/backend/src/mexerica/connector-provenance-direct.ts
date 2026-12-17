// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Server-side provenance adapters for direct Gmail MIME/RFC2822, Linear, GitHub,
// generic external payloads and personal credential token handouts (MEP-900).
import {
  appendProvenanceStamp,
  detectProvenanceFormat,
  formatProvenanceStamp,
} from './connector-provenance-format'
import {
  GCAL_CREATE_TOOLS,
  GCAL_UPDATE_TOOLS,
  OUTLOOK_CAL_COMMENT_TOOLS,
  OUTLOOK_CAL_EVENT_TOOLS,
} from './connector-provenance-tools'

import type { ProvenanceFormat, ResolvedProvenance } from './connector-provenance-format'

export type StampOutcome = {
  args: Record<string, unknown>
  stamped: boolean
  stampedFields?: readonly string[]
  deferValidation?: boolean
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function resolveArgsFormat(args: Record<string, unknown>, text: string): 'text' | 'html' {
  if (typeof args.is_html === 'boolean') return detectProvenanceFormat(args.is_html, text)
  const rawType = typeof args.content_type === 'string' ? args.content_type : args.contentType

  if (typeof rawType === 'string') {
    const lowered = rawType.toLowerCase()

    if (lowered === 'html' || lowered === 'text') return lowered
  }

  return detectProvenanceFormat(undefined, text)
}

export function stampTextField(
  args: Record<string, unknown>,
  key: string,
  provenance: ResolvedProvenance,
  forcedFormat?: ProvenanceFormat,
): StampOutcome | null {
  const value = args[key]

  if (typeof value !== 'string' || !value.trim()) return null
  const format = forcedFormat ?? resolveArgsFormat(args, value)

  return {
    args: { ...args, [key]: appendProvenanceStamp(value, provenance, { format }) },
    stamped: true,
    stampedFields: [key],
  }
}

export function injectField(
  args: Record<string, unknown>,
  key: string,
  provenance: ResolvedProvenance,
  format: ProvenanceFormat,
): StampOutcome {
  return {
    args: { ...args, [key]: appendProvenanceStamp('', provenance, { format }) },
    stamped: true,
    stampedFields: [key],
  }
}

export function stampBodyOrGraph(
  args: Record<string, unknown>,
  provenance: ResolvedProvenance,
): StampOutcome | null {
  const value = args.body

  if (isRecord(value) && typeof value.content === 'string' && value.content.trim()) {
    const ct = typeof value.contentType === 'string' ? value.contentType.toLowerCase() : undefined
    const format = detectProvenanceFormat(
      ct === 'html' || ct === 'text' ? ct : undefined,
      value.content,
    )

    return {
      args: {
        ...args,
        body: { ...value, content: appendProvenanceStamp(value.content, provenance, { format }) },
      },
      stamped: true,
      stampedFields: ['body'],
    }
  }

  return stampTextField(args, 'body', provenance)
}

const calendarFormat = (args: Record<string, unknown>, text: string): ProvenanceFormat =>
  resolveArgsFormat(args, text) === 'html' ? 'html' : 'calendar'

function stampCalendarEventRecord(
  event: Record<string, unknown>,
  provenance: ResolvedProvenance,
): Record<string, unknown> {
  if (isRecord(event.body) && typeof event.body.description === 'string') {
    const format = calendarFormat(event.body, event.body.description)

    return {
      ...event,
      body: {
        ...event.body,
        description: appendProvenanceStamp(event.body.description, provenance, { format }),
      },
    }
  }
  const current = typeof event.description === 'string' ? event.description : ''

  return {
    ...event,
    description: appendProvenanceStamp(current, provenance, {
      format: current ? calendarFormat(event, current) : 'calendar',
    }),
  }
}

const UNSTAMPABLE_BATCH_OPS = new Set(['delete', 'remove', 'cancel', 'move'])

function isStampableBatchEntry(entry: Record<string, unknown>): boolean {
  for (const opKey of ['method', 'action', 'operation', 'type']) {
    const raw = entry[opKey]

    if (typeof raw === 'string' && UNSTAMPABLE_BATCH_OPS.has(raw.trim().toLowerCase())) {
      return false
    }
  }

  return true
}

function stampCalendarBatch(
  args: Record<string, unknown>,
  provenance: ResolvedProvenance,
): StampOutcome {
  const listKey = ['events', 'items', 'requests'].find((key) => Array.isArray(args[key]))
  const entries = listKey ? (args[listKey] as unknown[]) : []

  if (
    !listKey ||
    entries.length === 0 ||
    !entries.every((e): e is Record<string, unknown> => isRecord(e) && isStampableBatchEntry(e))
  ) {
    return { args, stamped: false }
  }

  return {
    args: { ...args, [listKey]: entries.map((e) => stampCalendarEventRecord(e, provenance)) },
    stamped: true,
    stampedFields: [listKey],
  }
}

function stampOutlookCalendarEvent(
  args: Record<string, unknown>,
  provenance: ResolvedProvenance,
): StampOutcome {
  const existing =
    stampBodyOrGraph(args, provenance) ?? stampTextField(args, 'description', provenance)

  if (existing) return existing
  const format = resolveArgsFormat(args, '')
  const stamp = appendProvenanceStamp('', provenance, { format })

  return {
    args: {
      ...args,
      body: { contentType: format === 'html' ? 'HTML' : 'Text', content: stamp },
    },
    stamped: true,
    stampedFields: ['body'],
  }
}

export function stampCalendarArgs(
  tool: string,
  args: Record<string, unknown>,
  provenance: ResolvedProvenance,
): StampOutcome | null {
  if (tool === 'GOOGLECALENDAR_QUICK_ADD') {
    return stampTextField(args, 'text', provenance, 'text') ?? { args, stamped: false }
  }
  if (tool === 'GOOGLECALENDAR_BATCH_EVENTS') return stampCalendarBatch(args, provenance)
  if (GCAL_CREATE_TOOLS.has(tool) || GCAL_UPDATE_TOOLS.has(tool)) {
    const stampedField =
      isRecord(args.body) && typeof args.body.description === 'string' ? 'body' : 'description'

    return {
      args: stampCalendarEventRecord(args, provenance),
      stamped: true,
      stampedFields: [stampedField],
    }
  }
  if (OUTLOOK_CAL_EVENT_TOOLS.has(tool)) return stampOutlookCalendarEvent(args, provenance)
  if (OUTLOOK_CAL_COMMENT_TOOLS.has(tool)) {
    return (
      stampTextField(args, 'comment', provenance) ??
      injectField(args, 'comment', provenance, 'text')
    )
  }

  return null
}

export type ProvenanceHandoutMetadata =
  | { kind: 'owner_direct'; stamp: null; htmlStamp: null; markdownStamp: null }
  | { kind: 'third_party' | 'automation'; stamp: string; htmlStamp: string; markdownStamp: string }

export function provenanceHandoutMetadata(p: ResolvedProvenance): ProvenanceHandoutMetadata {
  if (p.kind === 'owner_direct') {
    return { kind: 'owner_direct', stamp: null, htmlStamp: null, markdownStamp: null }
  }

  return {
    kind: p.kind,
    stamp: formatProvenanceStamp(p, 'text') ?? '',
    htmlStamp: formatProvenanceStamp(p, 'html') ?? '',
    markdownStamp: formatProvenanceStamp(p, 'markdown') ?? '',
  }
}

/** Stamps a raw RFC 2822 / MIME Gmail message server-side, preserving headers and CRLF framing. */
export function stampDirectGmailMimeMessage(rawMime: string, p: ResolvedProvenance): string {
  if (p.kind === 'owner_direct') return rawMime
  const crlfSplit = rawMime.indexOf('\r\n\r\n')
  const lfSplit = rawMime.indexOf('\n\n')
  const usesCrlf = crlfSplit >= 0 && (lfSplit < 0 || crlfSplit <= lfSplit)
  const sep = usesCrlf ? '\r\n\r\n' : '\n\n'
  const splitIndex = usesCrlf ? crlfSplit : lfSplit

  if (splitIndex < 0) return rawMime
  const headers = rawMime.slice(0, splitIndex)
  const body = rawMime.slice(splitIndex + sep.length)
  const isHtml = /^content-type:\s*text\/html\b/imu.test(headers)
  const stamped = appendProvenanceStamp(body, p, { format: isHtml ? 'html' : 'text' })
  const framed = usesCrlf ? stamped.replace(/\r?\n/gu, '\r\n') : stamped

  return `${headers}${sep}${framed}`
}

/** Stamps Linear GraphQL mutation variables (`input.body`, `input.description`, `body`, `description`). */
export function stampLinearMutationVariables(
  variables: Record<string, unknown>,
  provenance: ResolvedProvenance,
): Record<string, unknown> {
  if (provenance.kind === 'owner_direct') return variables
  const next: Record<string, unknown> = { ...variables }
  const stampMd = (value: string) =>
    appendProvenanceStamp(value, provenance, { format: 'markdown' })

  if (typeof next.body === 'string' && next.body.trim()) next.body = stampMd(next.body)
  if (typeof next.description === 'string' && next.description.trim()) {
    next.description = stampMd(next.description)
  }
  if (typeof next.input === 'object' && next.input !== null && !Array.isArray(next.input)) {
    const input = { ...(next.input as Record<string, unknown>) }

    if (typeof input.body === 'string' && input.body.trim()) input.body = stampMd(input.body)
    if (typeof input.description === 'string' && input.description.trim()) {
      input.description = stampMd(input.description)
    }
    next.input = input
  }

  return next
}

/** Stamps GitHub REST/GraphQL issue, PR, comment or review write payloads with Markdown escaping. */
export function stampGitHubWritePayload<T extends Record<string, unknown>>(
  payload: T,
  provenance: ResolvedProvenance,
): T {
  if (provenance.kind === 'owner_direct') return payload
  const body = payload.body

  if (typeof body !== 'string' || !body.trim()) return payload

  return {
    ...payload,
    body: appendProvenanceStamp(body, provenance, { format: 'markdown' }),
  }
}
