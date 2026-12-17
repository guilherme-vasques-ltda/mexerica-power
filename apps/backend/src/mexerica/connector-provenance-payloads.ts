// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Fail-closed Composio tool argument stamping and enforcement (MEP-900).
import { AppError } from '@/lib/errors'

import {
  injectField,
  resolveArgsFormat,
  stampBodyOrGraph,
  stampCalendarArgs,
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

  if (typeof next.body === 'string' && next.body.trim()) {
    const format = detectProvenanceFormat(next.isHtml, next.body) === 'html' ? 'html' : 'calendar'

    next.body = appendProvenanceStamp(next.body, provenance, { format })
  } else if (typeof next.description === 'string') {
    const format =
      detectProvenanceFormat(next.isHtml, next.description) === 'html' ? 'html' : 'calendar'

    next.description = appendProvenanceStamp(next.description, provenance, { format })
  }

  return next
}

function applyEmailProvenance(
  target: Extract<ExternalPayloadTarget, { kind: 'email' }>,
  provenance: ResolvedProvenance,
) {
  const next = { ...target }

  if (typeof next.text === 'string' && next.text.trim()) {
    next.text = appendProvenanceStamp(next.text, provenance, { format: 'text' })
  }
  if (typeof next.html === 'string' && next.html.trim()) {
    next.html = appendProvenanceStamp(next.html, provenance, { format: 'html' })
  }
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
  if (target.kind === 'calendar_event') {
    return applyCalendarProvenance(target, provenance) as T
  }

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
    if (typeof args.additional_text === 'string') {
      const format = resolveArgsFormat(args, args.additional_text)

      return {
        args: {
          ...args,
          additional_text: appendProvenanceStamp(args.additional_text, provenance, { format }),
        },
        stamped: true,
      }
    }

    return (
      firstStamped(args, ['body', 'message_body'], provenance) ??
      injectField(args, 'additional_text', provenance, resolveArgsFormat(args, ''))
    )
  }
  if (!GMAIL_BODY_TOOLS.has(tool)) return null

  return (
    firstStamped(args, ['body', 'message_body'], provenance) ??
    (args.attachment || tool !== 'GMAIL_SEND_EMAIL'
      ? injectField(args, 'body', provenance, resolveArgsFormat(args, ''))
      : { args, stamped: false, deferValidation: true })
  )
}

function stampOutlookMessageArgs(
  args: Record<string, unknown>,
  isReply: boolean,
  provenance: ResolvedProvenance,
): StampOutcome {
  const html = stampTextField(args, 'html_body', provenance, 'html')
  const text = stampTextField(html?.args ?? args, 'text_body', provenance, 'text')

  if (html || text) return { args: text?.args ?? html?.args ?? args, stamped: true }
  const body = stampBodyOrGraph(args, provenance)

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

  return stampOutlookMessageArgs(args, isReply, provenance)
}

function stampDriveOrTeamsArgs(
  tool: string,
  args: Record<string, unknown>,
  provenance: ResolvedProvenance,
): StampOutcome | null {
  if (DRIVE_COMMENT_TOOLS.has(tool) || tool === 'ONE_DRIVE_ONEDRIVE_CREATE_TEXT_FILE') {
    return stampTextField(args, 'content', provenance, 'text') ?? { args, stamped: false }
  }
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

function runComposioAdapter(
  tool: string,
  args: Record<string, unknown>,
  provenance: ResolvedProvenance,
): StampOutcome | null {
  return (
    stampGmailArgs(tool, args, provenance) ??
    stampOutlookArgs(tool, args, provenance) ??
    stampCalendarArgs(tool, args, provenance) ??
    stampDriveOrTeamsArgs(tool, args, provenance)
  )
}

export function stampComposioToolArguments(
  tool: string,
  args: Record<string, unknown>,
  provenance: ResolvedProvenance,
): Record<string, unknown> {
  if (provenance.kind === 'owner_direct') return args

  return runComposioAdapter(tool, args, provenance)?.args ?? args
}

export function enforceComposioToolProvenance(
  tool: string,
  args: Record<string, unknown>,
  provenance: ResolvedProvenance,
): Record<string, unknown> {
  const action = classifyComposioToolProvenance(tool)

  if (provenance.kind === 'owner_direct' || action === 'read_only') return args
  if (action === 'block_non_direct') {
    throw new AppError(
      403,
      'provenance_stamp_required',
      `${tool} cannot run in an automated or third-party turn without deterministic provenance stamping`,
    )
  }
  const outcome = runComposioAdapter(tool, args, provenance)

  if (!outcome || (!outcome.stamped && !outcome.deferValidation)) {
    throw new AppError(
      403,
      'provenance_stamp_required',
      `${tool} requires a stampable text field in an automated or third-party turn`,
    )
  }

  return outcome.args
}
