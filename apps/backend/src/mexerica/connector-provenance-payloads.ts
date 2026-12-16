// Idempotent provenance stamping for Composio tool arguments and backend external payloads (MEP-900).
import { appendProvenanceStamp, detectProvenanceFormat } from './connector-provenance-format'

import type { ResolvedProvenance } from './connector-provenance-format'

export type ExternalPayloadTarget =
  | { kind: 'email'; text?: string; html?: string; body?: string; isHtml?: boolean }
  | { kind: 'calendar_event'; description?: string; body?: string; isHtml?: boolean }
  | { kind: 'teams_message'; content: string; contentType?: 'text' | 'html' }
  | { kind: 'comment'; body: string; provider?: 'linear' | 'github' }

const GMAIL_BODY_TOOLS = new Set([
  'GMAIL_SEND_EMAIL',
  'GMAIL_CREATE_EMAIL_DRAFT',
  'GMAIL_UPDATE_DRAFT',
  'GMAIL_FORWARD_MESSAGE',
])
const OUTLOOK_BODY_TOOLS = new Set([
  'OUTLOOK_SEND_EMAIL',
  'OUTLOOK_CREATE_DRAFT',
  'OUTLOOK_UPDATE_EMAIL',
])
const OUTLOOK_REPLY_TOOLS = new Set([
  'OUTLOOK_REPLY_EMAIL',
  'OUTLOOK_REPLY_ALL',
  'OUTLOOK_FORWARD_MESSAGE',
  'OUTLOOK_CREATE_DRAFT_REPLY',
  'OUTLOOK_CREATE_FORWARD_DRAFT',
  'OUTLOOK_CREATE_REPLY_ALL_DRAFT',
])
const GCAL_CREATE_TOOLS = new Set(['GOOGLECALENDAR_CREATE_EVENT', 'GOOGLECALENDAR_EVENTS_IMPORT'])
const GCAL_UPDATE_TOOLS = new Set(['GOOGLECALENDAR_UPDATE_EVENT', 'GOOGLECALENDAR_PATCH_EVENT'])
const OUTLOOK_CAL_EVENT_TOOLS = new Set([
  'OUTLOOK_CREATE_CALENDAR_EVENT',
  'OUTLOOK_CALENDAR_CREATE_EVENT',
  'OUTLOOK_CREATE_CALENDAR_EVENT_IN_CALENDAR',
  'OUTLOOK_UPDATE_CALENDAR_EVENT',
  'OUTLOOK_UPDATE_CALENDAR_EVENT_IN_CALENDAR',
])
const OUTLOOK_CAL_COMMENT_TOOLS = new Set([
  'OUTLOOK_CANCEL_EVENT',
  'OUTLOOK_CANCEL_CALENDAR_EVENT',
  'OUTLOOK_ACCEPT_EVENT',
  'OUTLOOK_DECLINE_EVENT',
])
const TEAMS_MESSAGE_TOOLS = new Set([
  'MICROSOFT_TEAMS_TEAMS_POST_CHANNEL_MESSAGE',
  'MICROSOFT_TEAMS_TEAMS_POST_CHAT_MESSAGE',
  'MICROSOFT_TEAMS_TEAMS_POST_MESSAGE_REPLY',
  'MICROSOFT_TEAMS_POST_MESSAGE_REPLY',
])
const ALL_STAMPED_COMPOSIO_TOOLS = new Set([
  ...GMAIL_BODY_TOOLS,
  'GMAIL_REPLY_TO_THREAD',
  ...OUTLOOK_BODY_TOOLS,
  ...OUTLOOK_REPLY_TOOLS,
  ...GCAL_CREATE_TOOLS,
  ...GCAL_UPDATE_TOOLS,
  ...OUTLOOK_CAL_EVENT_TOOLS,
  ...OUTLOOK_CAL_COMMENT_TOOLS,
  ...TEAMS_MESSAGE_TOOLS,
])

export function isProvenanceStampedComposioTool(tool: string): boolean {
  return ALL_STAMPED_COMPOSIO_TOOLS.has(tool)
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
      body: appendProvenanceStamp(target.body, provenance, { format: 'text' }),
    } as T
  }
  if (target.kind === 'calendar_event') {
    const next = { ...target }

    if (typeof next.body === 'string' && next.body.trim()) {
      next.body = appendProvenanceStamp(next.body, provenance, {
        format: detectProvenanceFormat(next.isHtml, next.body),
      })
    } else if (typeof next.description === 'string') {
      next.description = appendProvenanceStamp(next.description, provenance, {
        format: detectProvenanceFormat(next.isHtml, next.description),
      })
    }

    return next as T
  }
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

  return next as T
}

function resolveArgsFormat(args: Record<string, unknown>, text: string): 'text' | 'html' {
  if (typeof args.is_html === 'boolean') return detectProvenanceFormat(args.is_html, text)
  const rawType = typeof args.content_type === 'string' ? args.content_type : args.contentType

  if (typeof rawType === 'string') {
    const lowered = rawType.toLowerCase()

    if (lowered === 'html' || lowered === 'text') return lowered
  }

  return detectProvenanceFormat(undefined, text)
}

function stampTextField(
  args: Record<string, unknown>,
  key: string,
  provenance: ResolvedProvenance,
  forcedFormat?: 'text' | 'html',
): Record<string, unknown> | null {
  const value = args[key]

  if (typeof value !== 'string' || !value.trim()) return null
  const format = forcedFormat ?? resolveArgsFormat(args, value)

  return { ...args, [key]: appendProvenanceStamp(value, provenance, { format }) }
}

function stampBodyOrGraph(
  args: Record<string, unknown>,
  provenance: ResolvedProvenance,
): Record<string, unknown> | null {
  const value = args.body

  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const body = value as Record<string, unknown>

    if (typeof body.content === 'string' && body.content.trim()) {
      const ct = typeof body.contentType === 'string' ? body.contentType.toLowerCase() : undefined
      const format = detectProvenanceFormat(
        ct === 'html' || ct === 'text' ? ct : undefined,
        body.content,
      )

      return {
        ...args,
        body: { ...body, content: appendProvenanceStamp(body.content, provenance, { format }) },
      }
    }
  }

  return stampTextField(args, 'body', provenance)
}

function stampOutlookArgs(
  args: Record<string, unknown>,
  provenance: ResolvedProvenance,
  includeComment: boolean,
): Record<string, unknown> {
  const html = stampTextField(args, 'html_body', provenance, 'html')
  const text = stampTextField(html ?? args, 'text_body', provenance, 'text')

  if (html || text) return text ?? html ?? args
  const body = stampBodyOrGraph(args, provenance)

  if (body) return body
  if (!includeComment) return args

  return (
    stampTextField(args, 'comment', provenance) ??
    stampTextField(args, 'message_body', provenance) ??
    args
  )
}

function stampCalendarArgs(
  tool: string,
  args: Record<string, unknown>,
  provenance: ResolvedProvenance,
): Record<string, unknown> | null {
  if (GCAL_CREATE_TOOLS.has(tool)) {
    const current = typeof args.description === 'string' ? args.description : ''
    const format = current ? resolveArgsFormat(args, current) : 'text'

    return { ...args, description: appendProvenanceStamp(current, provenance, { format }) }
  }
  if (GCAL_UPDATE_TOOLS.has(tool)) {
    return typeof args.description === 'string'
      ? {
          ...args,
          description: appendProvenanceStamp(args.description, provenance, {
            format: resolveArgsFormat(args, args.description),
          }),
        }
      : args
  }
  if (OUTLOOK_CAL_EVENT_TOOLS.has(tool)) {
    return (
      stampBodyOrGraph(args, provenance) ?? stampTextField(args, 'description', provenance) ?? args
    )
  }
  if (OUTLOOK_CAL_COMMENT_TOOLS.has(tool)) {
    return stampTextField(args, 'comment', provenance) ?? args
  }

  return null
}

export function stampComposioToolArguments(
  tool: string,
  args: Record<string, unknown>,
  provenance: ResolvedProvenance,
): Record<string, unknown> {
  if (provenance.kind === 'owner_direct' || !isProvenanceStampedComposioTool(tool)) return args
  if (tool === 'GMAIL_REPLY_TO_THREAD') {
    return stampTextField(args, 'message_body', provenance) ?? args
  }
  if (GMAIL_BODY_TOOLS.has(tool)) {
    return (
      stampTextField(args, 'body', provenance) ??
      stampTextField(args, 'message_body', provenance) ??
      args
    )
  }
  if (OUTLOOK_BODY_TOOLS.has(tool)) return stampOutlookArgs(args, provenance, false)
  if (OUTLOOK_REPLY_TOOLS.has(tool)) return stampOutlookArgs(args, provenance, true)
  const calendar = stampCalendarArgs(tool, args, provenance)

  if (calendar) return calendar

  return (
    stampTextField(args, 'content', provenance) ??
    stampTextField(args, 'message', provenance) ??
    stampBodyOrGraph(args, provenance) ??
    args
  )
}
