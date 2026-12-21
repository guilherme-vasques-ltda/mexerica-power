import { z } from 'zod'

import { mcpMessageFromHttp, readMcpHttpStream } from '@/lib/mcp/http-response'

import { confirmationRequired, confirmGoogleCalendarRead } from './agent-mcp-elicitation'
import { defaultFetch, GoogleCalendarError, TIMEOUT_MS } from './google-http'

import type { AgentCalendarConfirmation } from './agent-mcp-elicitation'
import type { GoogleCalendarListEntry, GoogleEvent } from './google'
import type { GoogleFetch } from './google-http'

const ENDPOINT = 'https://calendarmcp.googleapis.com/mcp/v1'
const PROTOCOL_VERSION = '2026-07-28'
const MAX_PAGES = 10
const PAGE_SIZE = 250
const EVENT_TYPES = [
  'DEFAULT',
  'OUT_OF_OFFICE',
  'FOCUS_TIME',
  'WORKING_LOCATION',
  'BIRTHDAY',
  'FROM_GMAIL',
]
const DETAILED_READ_ROLES = new Set(['reader', 'writerWithoutPrivateAccess', 'writer', 'owner'])

const record = z.record(z.unknown())
const id = z.string().min(1)
const text = z.string().optional()
const flag = z.boolean().optional()

const calendar = z.object({ id, summary: text })
const time = z.object({ date: text, dateTime: text, timeZone: text })
const principal = z.object({ email: text, self: flag })
const attendee = principal.extend({ organizer: flag, resource: flag, responseStatus: text })
const event = z.object({
  id,
  status: text,
  summary: text,
  description: text,
  location: text,
  start: time.optional(),
  end: time.optional(),
  organizer: principal.optional(),
  attendees: z.array(attendee).optional(),
  recurringEventId: text,
  recurrence: z.array(z.string()).optional(),
  htmlLink: text,
  eventType: text,
})

const calendarsPage = z
  .object({ calendars: z.array(calendar).optional(), nextPageToken: text })
  .refine((page) => page.calendars !== undefined || Boolean(page.nextPageToken))
const eventsPage = z
  .object({ events: z.array(event).optional(), nextPageToken: text, accessRole: text })
  .refine((page) => page.events !== undefined || !!page.nextPageToken || !!page.accessRole)

const invalidResponse = () => new GoogleCalendarError(502, 'mcp_invalid_response')

function isDatedOccurrence(entry: GoogleEvent): boolean {
  return Boolean(
    (!entry.recurrence?.length || entry.recurringEventId) &&
    (entry.start?.date || entry.start?.dateTime) &&
    (entry.end?.date || entry.end?.dateTime),
  )
}

function toolPayload(message: unknown, rpcId: number) {
  const envelope = record.parse(message)

  if (envelope.jsonrpc !== '2.0' || envelope.id !== rpcId || 'method' in envelope) {
    throw invalidResponse()
  }
  if ('error' in envelope) {
    if (!('result' in envelope) && record.parse(envelope.error).code === -32021) {
      throw confirmationRequired()
    }
    throw invalidResponse()
  }
  const result = record.parse(envelope.result)

  if (result.isError !== undefined && result.isError !== false) {
    throw new GoogleCalendarError(502, 'mcp_tool_failed')
  }
  if (
    result.resultType === 'input_required' ||
    'inputRequests' in result ||
    'requestState' in result
  ) {
    return { kind: 'confirmation' as const, result }
  }
  if (result.resultType !== undefined && result.resultType !== 'complete') throw invalidResponse()
  if ('structuredContent' in result)
    return { kind: 'complete' as const, value: result.structuredContent }

  const blocks = z.tuple([z.object({ type: z.literal('text'), text: z.string() })])
  const value = JSON.parse(blocks.parse(result.content)[0].text) as unknown

  return { kind: 'complete' as const, value }
}

async function readResponse(response: Response, rpcId: number, signal: AbortSignal) {
  const media = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()

  if (response.redirected || (response.status >= 300 && response.status < 400)) {
    void response.body?.cancel().catch(() => {})
    throw new GoogleCalendarError(502, 'mcp_redirect')
  }
  if (!response.ok) {
    void response.body?.cancel().catch(() => {})
    throw new GoogleCalendarError(response.status, 'mcp_http_error')
  }
  if (media !== 'application/json' && media !== 'text/event-stream') {
    void response.body?.cancel().catch(() => {})
    throw invalidResponse()
  }
  try {
    signal.throwIfAborted()
    const { text: body } = await readMcpHttpStream(response, undefined, {
      expectedId: rpcId,
      signal,
    })

    signal.throwIfAborted()

    return toolPayload(mcpMessageFromHttp(media, body, rpcId), rpcId)
  } catch (error) {
    if (signal.aborted) throw new GoogleCalendarError(0, 'mcp_timeout')
    if (error instanceof GoogleCalendarError) throw error
    throw invalidResponse()
  }
}

async function request(
  accessToken: string,
  rpcId: number,
  params: Record<string, unknown>,
  fetchImpl: GoogleFetch,
  confirmation?: AgentCalendarConfirmation,
) {
  const deadline = AbortSignal.timeout(TIMEOUT_MS)
  const signal = confirmation?.signal ? AbortSignal.any([deadline, confirmation.signal]) : deadline
  const locale = confirmation?.locale
  let response: Response

  try {
    signal.throwIfAborted()
    response = await fetchImpl(ENDPOINT, {
      method: 'POST',
      redirect: 'error',
      signal,
      headers: {
        authorization: `Bearer ${accessToken}`,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': PROTOCOL_VERSION,
        ...(locale && /^[A-Za-z0-9-]{1,64}$/u.test(locale) ? { 'accept-language': locale } : {}),
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: rpcId, method: 'tools/call', params }),
    })
  } catch {
    throw new GoogleCalendarError(0, signal.aborted ? 'mcp_timeout' : 'mcp_unreachable')
  }

  return await readResponse(response, rpcId, signal)
}

async function call<T>(
  accessToken: string,
  name: 'list_calendars' | 'list_events',
  args: Record<string, unknown>,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  { fetchImpl, confirmation }: { fetchImpl: GoogleFetch; confirmation?: AgentCalendarConfirmation },
): Promise<T> {
  const params = {
    name,
    arguments: args,
    _meta: {
      'io.modelcontextprotocol/protocolVersion': PROTOCOL_VERSION,
      'io.modelcontextprotocol/clientInfo': { name: 'Mexerica', version: '1.0.0' },
      'io.modelcontextprotocol/clientCapabilities': confirmation
        ? { elicitation: { form: {} } }
        : {},
    },
  }
  let reply = await request(accessToken, 1, params, fetchImpl, confirmation)

  if (reply.kind === 'confirmation') {
    const approved = await confirmGoogleCalendarRead(reply.result, confirmation, accessToken).catch(
      () => {
        throw confirmationRequired()
      },
    )
    const { accessToken: freshToken, requestState, inputResponses } = approved

    reply = await request(
      freshToken,
      2,
      { ...params, requestState, inputResponses },
      fetchImpl,
      confirmation,
    )
  }
  if (reply.kind === 'confirmation') throw confirmationRequired()
  const parsed = schema.safeParse(reply.value)

  if (!parsed.success) throw invalidResponse()

  return parsed.data
}

export async function listCalendars(
  accessToken: string,
  fetchImpl: GoogleFetch = defaultFetch,
  confirmation?: AgentCalendarConfirmation,
): Promise<GoogleCalendarListEntry[]> {
  const calendars: GoogleCalendarListEntry[] = []
  const seen = new Set<string>()
  let pageToken: string | undefined

  for (let page = 0; page < MAX_PAGES; page++) {
    const body = await call(
      accessToken,
      'list_calendars',
      { pageSize: PAGE_SIZE, pageToken },
      calendarsPage,
      { fetchImpl, confirmation },
    )

    calendars.push(...(body.calendars ?? []))
    pageToken = body.nextPageToken
    if (!pageToken) return calendars
    if (seen.has(pageToken)) break
    seen.add(pageToken)
  }

  throw new GoogleCalendarError(502, 'mcp_calendar_pagination_incomplete')
}

export async function listEvents(
  accessToken: string,
  calendarId: string,
  window: { from: string; to: string; limit: number },
  fetchImpl: GoogleFetch = defaultFetch,
  confirmation?: AgentCalendarConfirmation,
): Promise<{ items: GoogleEvent[]; truncated: boolean }> {
  const items: GoogleEvent[] = []
  const seen = new Set<string>()
  let pageToken: string | undefined
  let truncated = false

  const explicitCalendar = calendarId.trim().toLowerCase()

  if (!explicitCalendar || explicitCalendar === 'primary') {
    throw new GoogleCalendarError(400, 'mcp_invalid_calendar')
  }
  if (window.limit <= 0) return { items, truncated: true }
  for (let page = 0; page < MAX_PAGES; page++) {
    const body = await call(
      accessToken,
      'list_events',
      {
        calendarId,
        startTime: window.from,
        endTime: window.to,
        eventType: EVENT_TYPES,
        orderBy: 'startTime',
        pageSize: PAGE_SIZE,
        pageToken,
      },
      eventsPage,
      { fetchImpl, confirmation },
    )

    if (!DETAILED_READ_ROLES.has(body.accessRole ?? '')) truncated = true
    for (const entry of body.events ?? []) {
      if (entry.status === 'cancelled') continue
      if (!isDatedOccurrence(entry)) {
        truncated = true
        continue
      }
      items.push(entry)
    }
    if (items.length >= window.limit)
      return { items: items.slice(0, window.limit), truncated: true }
    pageToken = body.nextPageToken
    if (!pageToken) return { items, truncated }
    if (seen.has(pageToken)) break
    seen.add(pageToken)
  }

  return { items, truncated: true }
}
