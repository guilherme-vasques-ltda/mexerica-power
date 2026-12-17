// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Calendar-specific provenance stamping and existing-description preservation (MEP-900).
import { AppError } from '@/lib/errors'
import { executeComposioTool } from '@/lib/personal-credentials/composio'

import { injectField, resolveArgsFormat, stampTextField } from './connector-provenance-direct'
import { appendProvenanceStamp, detectProvenanceFormat } from './connector-provenance-format'
import {
  GCAL_CREATE_TOOLS,
  GCAL_UPDATE_TOOLS,
  OUTLOOK_CAL_COMMENT_TOOLS,
  OUTLOOK_CAL_EVENT_TOOLS,
} from './connector-provenance-tools'

import type { StampOutcome } from './connector-provenance-direct'
import type { ProvenanceFormat, ResolvedProvenance } from './connector-provenance-format'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const STAMPABLE_BATCH_OPS = new Set(['create', 'insert', 'import', 'update'])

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

function batchEntryOperation(entry: Record<string, unknown>): string | null {
  for (const opKey of ['operation', 'action', 'method', 'type']) {
    const raw = entry[opKey]

    if (typeof raw === 'string' && raw.trim()) return raw.trim().toLowerCase()
  }

  return null
}

function hasExplicitDescription(entry: Record<string, unknown>): boolean {
  if (typeof entry.description === 'string') return true
  if (isRecord(entry.body) && typeof entry.body.description === 'string') return true

  return isRecord(entry.event_data) && typeof entry.event_data.description === 'string'
}

function isStampableBatchEntry(entry: Record<string, unknown>): boolean {
  const op = batchEntryOperation(entry)

  if (!op) return false
  if (STAMPABLE_BATCH_OPS.has(op)) return true

  return op === 'patch' && hasExplicitDescription(entry)
}

function stampBatchOperation(
  entry: Record<string, unknown>,
  provenance: ResolvedProvenance,
): Record<string, unknown> {
  if (isRecord(entry.event_data)) {
    return { ...entry, event_data: stampCalendarEventRecord(entry.event_data, provenance) }
  }
  if (isRecord(entry.body)) {
    return { ...entry, body: stampCalendarEventRecord(entry.body, provenance) }
  }

  return stampCalendarEventRecord(entry, provenance)
}

function stampCalendarBatch(
  args: Record<string, unknown>,
  provenance: ResolvedProvenance,
): StampOutcome {
  const entries = Array.isArray(args.operations) ? (args.operations as unknown[]) : []

  if (
    entries.length === 0 ||
    !entries.every((e): e is Record<string, unknown> => isRecord(e) && isStampableBatchEntry(e))
  ) {
    return { args, stamped: false }
  }

  return {
    args: { ...args, operations: entries.map((e) => stampBatchOperation(e, provenance)) },
    stamped: true,
    stampedFields: ['operations'],
  }
}

function stampOutlookCalendarEvent(
  args: Record<string, unknown>,
  provenance: ResolvedProvenance,
): StampOutcome {
  if (args.body !== undefined) {
    if (!isRecord(args.body) || typeof args.body.content !== 'string') {
      throw new AppError(
        400,
        'invalid_outlook_body_schema',
        'Outlook Calendar event body must be a Graph ItemBody object ({ contentType, content })',
      )
    }
    const ct =
      typeof args.body.contentType === 'string' ? args.body.contentType.toLowerCase() : undefined
    const format = detectProvenanceFormat(
      ct === 'html' || ct === 'text' ? ct : undefined,
      args.body.content,
    )
    const defaultContentType = format === 'html' ? 'HTML' : 'Text'
    const contentType =
      typeof args.body.contentType === 'string' ? args.body.contentType : defaultContentType

    return {
      args: {
        ...args,
        body: {
          ...args.body,
          contentType,
          content: appendProvenanceStamp(args.body.content, provenance, { format }),
        },
      },
      stamped: true,
      stampedFields: ['body'],
    }
  }
  const existing = stampTextField(args, 'description', provenance)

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
    if (GCAL_UPDATE_TOOLS.has(tool) && !hasExplicitDescription(args)) {
      return { args, stamped: false }
    }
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

function unwrapEventData(data: unknown): Record<string, unknown> | null {
  if (!isRecord(data)) return null
  if (isRecord(data.data)) return data.data
  if (isRecord(data.event)) return data.event

  return data
}

function firstStringArg(
  args: Record<string, unknown>,
  keys: readonly string[],
  fallback = '',
): string {
  for (const key of keys) {
    const val = args[key]

    if (typeof val === 'string' && val.trim()) return val
  }

  return fallback
}

/** Preserves existing Calendar event description before stamping a patch/update that omitted it. */
export async function hydrateCalendarPatchArgs(params: {
  tool: string
  args: Record<string, unknown>
  provenance: ResolvedProvenance
  connectedAccountId: string
  composioUserId: string
}): Promise<Record<string, unknown>> {
  const { tool, args, provenance, connectedAccountId, composioUserId } = params

  if (provenance.kind === 'owner_direct' || !GCAL_UPDATE_TOOLS.has(tool)) return args
  if (hasExplicitDescription(args)) return args
  const eventId = firstStringArg(args, ['event_id', 'eventId'])
  const calendarId = firstStringArg(args, ['calendar_id', 'calendarId'], 'primary')

  if (!eventId) {
    throw new AppError(
      403,
      'provenance_stamp_required',
      `${tool} requires event_id to preserve existing description before stamping provenance`,
    )
  }
  const existing = await executeComposioTool({
    tool: 'GOOGLECALENDAR_EVENTS_GET',
    connectedAccountId,
    composioUserId,
    arguments: { calendar_id: calendarId, event_id: eventId },
  }).catch(() => null)
  const record = existing?.successful ? unwrapEventData(existing.data) : null

  if (!record) {
    throw new AppError(
      503,
      'provenance_existing_description_unavailable',
      `Could not load existing event ${eventId} to preserve description before provenance stamping`,
    )
  }
  const description = typeof record.description === 'string' ? record.description : ''

  return { ...args, description }
}
