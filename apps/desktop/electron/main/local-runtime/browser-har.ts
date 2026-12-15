// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A recorded tab's requests as HAR 1.2 entries, moved out of browser-recording.ts unchanged.

export type Headers = Record<string, string>
export type CdpRequest = { url: string; method: string; headers: Headers; postData?: string }
export type CdpResponse = {
  url: string
  status: number
  statusText: string
  protocol?: string
  headers: Headers
  mimeType: string
}
export type Entry = {
  started: number
  wallTime: number
  request: CdpRequest
  response?: CdpResponse
  ended?: number
  size?: number
  error?: string
  /** Whether `request.headers` already came from the wire (ExtraInfo). */
  wire?: boolean
  body?: Promise<{ body: string; base64Encoded: boolean } | undefined>
}

const pairs = (headers: Headers = {}) =>
  Object.entries(headers).map(([name, value]) => ({ name, value }))

const header = (headers: Headers = {}, name: string) =>
  Object.entries(headers).find(([key]) => key.toLowerCase() === name)?.[1] ?? ''

function harRequest({ request, response }: Entry) {
  const postData = request.postData ?? ''

  return {
    method: request.method,
    url: request.url,
    httpVersion: response?.protocol ?? '',
    headers: pairs(request.headers),
    queryString: [...new URL(request.url).searchParams].map(([name, value]) => ({ name, value })),
    cookies: [],
    headersSize: -1,
    bodySize: postData.length,
    ...(postData
      ? { postData: { mimeType: header(request.headers, 'content-type'), text: postData } }
      : {}),
  }
}

async function harContent({ response, size = 0, body }: Entry) {
  const content = await body

  return {
    size,
    mimeType: response?.mimeType ?? '',
    ...(content?.body === undefined ? {} : { text: content.body }),
    ...(content?.base64Encoded ? { encoding: 'base64' } : {}),
  }
}

async function harResponse(entry: Entry) {
  const { response } = entry

  return {
    status: response?.status ?? 0,
    statusText: response?.statusText ?? entry.error ?? '',
    httpVersion: response?.protocol ?? '',
    headers: pairs(response?.headers),
    cookies: [],
    content: await harContent(entry),
    redirectURL: header(response?.headers, 'location'),
    headersSize: -1,
    bodySize: entry.size ?? 0,
  }
}

export async function harEntry(entry: Entry) {
  const time = entry.ended === undefined ? -1 : (entry.ended - entry.started) * 1000

  return {
    startedDateTime: new Date(entry.wallTime * 1000).toISOString(),
    time,
    request: harRequest(entry),
    response: await harResponse(entry),
    cache: {},
    timings: { send: 0, wait: Math.max(time, 0), receive: 0 },
  }
}
