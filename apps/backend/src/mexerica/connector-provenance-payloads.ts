// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Fail-closed Composio tool argument stamping and enforcement (MEP-900).
import { AppError } from '@/lib/errors'

import { stampCalendarArgs, stampDriveOrTeamsArgs } from './connector-provenance-calendar'
import {
  injectField,
  resolveArgsFormat,
  stampBodyOrGraph,
  stampTextField,
} from './connector-provenance-direct'
import { appendProvenanceStamp } from './connector-provenance-format'
import {
  GMAIL_BODY_TOOLS,
  OUTLOOK_BODY_TOOLS,
  OUTLOOK_CONTACT_TOOLS,
  OUTLOOK_REPLY_TOOLS,
  classifyComposioToolProvenance,
} from './connector-provenance-tools'

import type { StampOutcome } from './connector-provenance-direct'
import type { ProvenanceFormat, ResolvedProvenance } from './connector-provenance-format'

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

function stampGmailReply(
  args: Record<string, unknown>,
  provenance: ResolvedProvenance,
): StampOutcome {
  const stamped = stampTextField(args, 'message_body', provenance)

  if (stamped) return stamped
  if (args.attachment)
    return injectField(args, 'message_body', provenance, resolveArgsFormat(args, ''))
  if ('body' in args) {
    throw new AppError(
      400,
      'unknown_tool_arguments',
      'GMAIL_REPLY_TO_THREAD takes message_body, not body',
    )
  }
  throw new AppError(
    400,
    'empty_mail_body',
    'GMAIL_REPLY_TO_THREAD requires a non-empty message_body',
  )
}

function stampGmailArgs(
  tool: string,
  args: Record<string, unknown>,
  provenance: ResolvedProvenance,
): StampOutcome | null {
  if (tool === 'GMAIL_REPLY_TO_THREAD') return stampGmailReply(args, provenance)
  if (tool === 'GMAIL_FORWARD_MESSAGE') {
    const existing = typeof args.additional_text === 'string' ? args.additional_text : ''
    const format = resolveArgsFormat(args, existing)

    return {
      args: { ...args, additional_text: appendProvenanceStamp(existing, provenance, { format }) },
      stamped: true,
      stampedFields: ['additional_text'],
    }
  }
  if (!GMAIL_BODY_TOOLS.has(tool)) return null
  const stamped = firstStamped(args, ['body', 'message_body'], provenance)

  if (stamped) return stamped
  if (args.attachment || tool !== 'GMAIL_SEND_EMAIL') {
    return injectField(args, 'body', provenance, resolveArgsFormat(args, ''))
  }
  throw new AppError(400, 'empty_mail_body', 'GMAIL_SEND_EMAIL requires a non-empty body')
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

function runComposioAdapter(tool: string, args: Record<string, unknown>, p: ResolvedProvenance) {
  return (
    stampGmailArgs(tool, args, p) ??
    stampOutlookArgs(tool, args, p) ??
    stampCalendarArgs(tool, args, p) ??
    stampDriveOrTeamsArgs(tool, args, p)
  )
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

  if (!outcome?.stamped)
    throw blockedError(`${tool} requires a stampable text field in a non-direct turn`)

  return {
    arguments: outcome.args,
    requireSchema: true,
    stampedFields: outcome.stampedFields ?? [],
  }
}
