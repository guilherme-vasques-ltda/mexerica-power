// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Calendar-specific provenance stamping (MEP-900).
import { AppError } from '@/lib/errors'

import {
  injectField,
  resolveArgsFormat,
  stampBodyOrGraph,
  stampTextField,
} from './connector-provenance-direct'
import { appendProvenanceStamp, detectProvenanceFormat } from './connector-provenance-format'
import {
  DRIVE_COMMENT_TOOLS,
  DRIVE_FILE_WRITE_TOOLS,
  GCAL_CREATE_TOOLS,
  GCAL_UPDATE_TOOLS,
  OUTLOOK_CAL_COMMENT_TOOLS,
  OUTLOOK_CAL_CREATE_TOOLS,
  OUTLOOK_CAL_UPDATE_TOOLS,
  TEAMS_MEETING_TOOLS,
  TEAMS_MESSAGE_TOOLS,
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
  isUpdate: boolean,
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
  // Never overwrite an existing Outlook event body / Teams meeting metadata on update without explicit body.
  if (isUpdate) return { args, stamped: false }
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
  if (OUTLOOK_CAL_CREATE_TOOLS.has(tool)) return stampOutlookCalendarEvent(args, provenance, false)
  if (OUTLOOK_CAL_UPDATE_TOOLS.has(tool)) return stampOutlookCalendarEvent(args, provenance, true)
  if (OUTLOOK_CAL_COMMENT_TOOLS.has(tool)) {
    return (
      stampTextField(args, 'comment', provenance) ??
      injectField(args, 'comment', provenance, 'text')
    )
  }

  return null
}

export function firstStampedText(
  args: Record<string, unknown>,
  keys: readonly string[],
  provenance: ResolvedProvenance,
  forcedFormat?: ProvenanceFormat,
): StampOutcome | null {
  for (const key of keys) {
    const res = stampTextField(args, key, provenance, forcedFormat)

    if (res) return res
  }

  return null
}

export function stampDriveOrTeamsArgs(
  tool: string,
  args: Record<string, unknown>,
  provenance: ResolvedProvenance,
): StampOutcome | null {
  if (DRIVE_COMMENT_TOOLS.has(tool) || tool === 'ONE_DRIVE_ONEDRIVE_CREATE_TEXT_FILE')
    return stampTextField(args, 'content', provenance, 'text') ?? { args, stamped: false }
  if (DRIVE_FILE_WRITE_TOOLS.has(tool)) {
    return (
      firstStampedText(args, ['text_content', 'content', 'description'], provenance, 'text') ??
      (tool === 'GOOGLEDRIVE_CREATE_FILE' || tool === 'GOOGLEDRIVE_UPLOAD_FILE'
        ? injectField(args, 'description', provenance, 'text')
        : { args, stamped: false })
    )
  }
  if (TEAMS_MESSAGE_TOOLS.has(tool)) {
    return (
      firstStampedText(args, ['content', 'message'], provenance) ??
      stampBodyOrGraph(args, provenance) ?? { args, stamped: false }
    )
  }
  if (TEAMS_MEETING_TOOLS.has(tool)) {
    return (
      stampBodyOrGraph(args, provenance) ??
      stampTextField(args, 'description', provenance) ??
      firstStampedText(args, ['topic', 'subject'], provenance, 'text') ?? { args, stamped: false }
    )
  }

  return null
}
