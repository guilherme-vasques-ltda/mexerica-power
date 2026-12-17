// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Fail-closed Composio tool argument stamping and enforcement (MEP-900).
import { AppError } from '@/lib/errors'

import { stampCalendarArgs } from './connector-provenance-calendar'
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
  GMAIL_BODY_TOOLS,
  OUTLOOK_BODY_TOOLS,
  OUTLOOK_CONTACT_TOOLS,
  OUTLOOK_REPLY_TOOLS,
  TEAMS_MEETING_TOOLS,
  TEAMS_MESSAGE_TOOLS,
  classifyComposioToolProvenance,
} from './connector-provenance-tools'

import type { StampOutcome } from './connector-provenance-direct'
import type { ProvenanceFormat, ResolvedProvenance } from './connector-provenance-format'

export type ExternalPayloadTarget =
  | { kind: 'email'; text?: string; html?: string; body?: string; isHtml?: boolean }
  | { kind: 'calendar_event'; description?: string; body?: string; isHtml?: boolean }
  | { kind: 'teams_message'; content: string; contentType?: 'text' | 'html' }
  | { kind: 'comment'; body: string; provider?: 'linear' | 'github' }

function applyCalendarProvenance(
  target: Extract<ExternalPayloadTarget, { kind: 'calendar_event' }>,
  provenance: ResolvedProvenance,
) {
  const next = { ...target }
  const calFmt = (text: string) =>
    detectProvenanceFormat(next.isHtml, text) === 'html' ? 'html' : 'calendar'

  if (typeof next.body === 'string' && next.body.trim()) {
    next.body = appendProvenanceStamp(next.body, provenance, { format: calFmt(next.body) })
  } else if (typeof next.description === 'string') {
    next.description = appendProvenanceStamp(next.description, provenance, {
      format: calFmt(next.description),
    })
  }

  return next
}

function applyEmailProvenance(
  target: Extract<ExternalPayloadTarget, { kind: 'email' }>,
  provenance: ResolvedProvenance,
) {
  const next = { ...target }

  if (typeof next.text === 'string' && next.text.trim())
    next.text = appendProvenanceStamp(next.text, provenance, { format: 'text' })
  if (typeof next.html === 'string' && next.html.trim())
    next.html = appendProvenanceStamp(next.html, provenance, { format: 'html' })
  if (typeof next.body === 'string' && next.body.trim()) {
    next.body = appendProvenanceStamp(next.body, provenance, {
      format: detectProvenanceFormat(next.isHtml, next.body),
    })
  }

  return next
}

export function applyProvenanceToExternalPayload<T extends ExternalPayloadTarget>(
  payload: T,
  provenance: ResolvedProvenance,
): T {
  if (provenance.kind === 'owner_direct') return payload
  const target: ExternalPayloadTarget = payload

  if (target.kind === 'teams_message') {
    const format = detectProvenanceFormat(target.contentType, target.content)

    return {
      ...target,
      content: appendProvenanceStamp(target.content, provenance, { format }),
    } as T
  }
  if (target.kind === 'comment') {
    return {
      ...target,
      body: appendProvenanceStamp(target.body, provenance, { format: 'markdown' }),
    } as T
  }
  if (target.kind === 'calendar_event') return applyCalendarProvenance(target, provenance) as T

  return applyEmailProvenance(target, provenance) as T
}

function firstStamped(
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

function stampGmailArgs(
  tool: string,
  args: Record<string, unknown>,
  provenance: ResolvedProvenance,
): StampOutcome | null {
  if (tool === 'GMAIL_REPLY_TO_THREAD') {
    return (
      stampTextField(args, 'message_body', provenance) ??
      (args.attachment
        ? injectField(args, 'message_body', provenance, resolveArgsFormat(args, ''))
        : { args, stamped: false, deferValidation: true })
    )
  }
  if (tool === 'GMAIL_FORWARD_MESSAGE') {
    const existing = typeof args.additional_text === 'string' ? args.additional_text : ''
    const format = resolveArgsFormat(args, existing)

    return {
      args: {
        ...args,
        additional_text: appendProvenanceStamp(existing, provenance, { format }),
      },
      stamped: true,
      stampedFields: ['additional_text'],
    }
  }
  if (!GMAIL_BODY_TOOLS.has(tool)) return null

  return (
    firstStamped(args, ['body', 'message_body'], provenance) ??
    (args.attachment || tool !== 'GMAIL_SEND_EMAIL'
      ? injectField(args, 'body', provenance, resolveArgsFormat(args, ''))
      : { args, stamped: false, deferValidation: true })
  )
}

function stampOutlookHtmlAndText(
  args: Record<string, unknown>,
  provenance: ResolvedProvenance,
): StampOutcome | null {
  const html = stampTextField(args, 'html_body', provenance, 'html')
  const text = stampTextField(html?.args ?? args, 'text_body', provenance, 'text')

  if (!html && !text) return null
  const fields = [...(html ? ['html_body'] : []), ...(text ? ['text_body'] : [])]

  return { args: text?.args ?? html?.args ?? args, stamped: true, stampedFields: fields }
}

function stampOutlookMessageArgs(
  tool: string,
  args: Record<string, unknown>,
  isReply: boolean,
  provenance: ResolvedProvenance,
): StampOutcome {
  if (!isReply && args.body !== undefined && typeof args.body !== 'string') {
    throw new AppError(
      400,
      'invalid_outlook_body_schema',
      `${tool} requires body to be a string, not a Graph ItemBody object`,
    )
  }
  const split = stampOutlookHtmlAndText(args, provenance)

  if (split) return split
  const body = isReply
    ? stampBodyOrGraph(args, provenance)
    : stampTextField(args, 'body', provenance)

  if (body) return body
  if (isReply) {
    return (
      firstStamped(args, ['comment', 'message_body'], provenance) ??
      injectField(args, 'comment', provenance, resolveArgsFormat(args, ''))
    )
  }

  return injectField(args, 'body', provenance, resolveArgsFormat(args, ''))
}

function stampOutlookArgs(
  tool: string,
  args: Record<string, unknown>,
  provenance: ResolvedProvenance,
): StampOutcome | null {
  if (OUTLOOK_CONTACT_TOOLS.has(tool)) {
    return (
      firstStamped(args, ['personalNotes', 'notes'], provenance, 'text') ??
      (tool === 'OUTLOOK_CREATE_CONTACT'
        ? injectField(args, 'personalNotes', provenance, 'text')
        : { args, stamped: false })
    )
  }
  const isReply = OUTLOOK_REPLY_TOOLS.has(tool)

  if (!OUTLOOK_BODY_TOOLS.has(tool) && !isReply) return null

  return stampOutlookMessageArgs(tool, args, isReply, provenance)
}

function stampDriveOrTeamsArgs(
  tool: string,
  args: Record<string, unknown>,
  provenance: ResolvedProvenance,
): StampOutcome | null {
  if (DRIVE_COMMENT_TOOLS.has(tool) || tool === 'ONE_DRIVE_ONEDRIVE_CREATE_TEXT_FILE')
    return stampTextField(args, 'content', provenance, 'text') ?? { args, stamped: false }
  if (DRIVE_FILE_WRITE_TOOLS.has(tool)) {
    return (
      firstStamped(args, ['text_content', 'content', 'description'], provenance, 'text') ??
      (tool === 'GOOGLEDRIVE_CREATE_FILE' || tool === 'GOOGLEDRIVE_UPLOAD_FILE'
        ? injectField(args, 'description', provenance, 'text')
        : { args, stamped: false })
    )
  }
  if (TEAMS_MESSAGE_TOOLS.has(tool)) {
    return (
      firstStamped(args, ['content', 'message'], provenance) ??
      stampBodyOrGraph(args, provenance) ?? { args, stamped: false }
    )
  }
  if (TEAMS_MEETING_TOOLS.has(tool)) {
    return (
      stampBodyOrGraph(args, provenance) ??
      stampTextField(args, 'description', provenance) ??
      firstStamped(args, ['topic', 'subject'], provenance, 'text') ?? { args, stamped: false }
    )
  }

  return null
}

function runComposioAdapter(tool: string, args: Record<string, unknown>, p: ResolvedProvenance) {
  return (
    stampGmailArgs(tool, args, p) ??
    stampOutlookArgs(tool, args, p) ??
    stampCalendarArgs(tool, args, p) ??
    stampDriveOrTeamsArgs(tool, args, p)
  )
}

export function stampComposioToolArguments(
  tool: string,
  args: Record<string, unknown>,
  provenance: ResolvedProvenance,
): Record<string, unknown> {
  return provenance.kind === 'owner_direct'
    ? args
    : (runComposioAdapter(tool, args, provenance)?.args ?? args)
}

export type EnforcedComposioProvenance = {
  arguments: Record<string, unknown>
  requireSchema: boolean
  stampedFields: readonly string[]
}

const blockedError = (message: string) => new AppError(403, 'provenance_stamp_required', message)

export function enforceComposioToolProvenanceWithFields(
  tool: string,
  args: Record<string, unknown>,
  provenance: ResolvedProvenance,
): EnforcedComposioProvenance {
  const action = classifyComposioToolProvenance(tool)

  if (provenance.kind === 'owner_direct' || action === 'read_only')
    return { arguments: args, requireSchema: false, stampedFields: [] }
  if (action === 'block_non_direct')
    throw blockedError(`${tool} cannot run in a non-direct turn without deterministic provenance`)
  const outcome = runComposioAdapter(tool, args, provenance)

  if (!outcome || (!outcome.stamped && !outcome.deferValidation))
    throw blockedError(`${tool} requires a stampable text field in a non-direct turn`)

  return {
    arguments: outcome.args,
    requireSchema: outcome.stamped,
    stampedFields: outcome.stampedFields ?? [],
  }
}

export const enforceComposioToolProvenance = (
  tool: string,
  args: Record<string, unknown>,
  provenance: ResolvedProvenance,
): Record<string, unknown> =>
  enforceComposioToolProvenanceWithFields(tool, args, provenance).arguments
