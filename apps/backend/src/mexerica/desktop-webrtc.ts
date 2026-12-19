// Mexerica: WebRTC on a desktop stream (MEP-1245). The server says it can set WebRTC up before a
// viewer asks (MEP-52), and each stream that asked is counted by how it ended, with no person in it.
import { config } from '@/config'
import { logEvent } from '@/lib/observability'

/** Invitees get WebRTC too, unless the server sets MEXERICA_WEBRTC_INVITEES=false. */
export const webrtcInvitees = (): boolean => config.mexericaWebrtc.invitees

/** Sent first to a viewer that opened the stream with `?rtc=1`; an older server never sends it. */
export const RTC_READY_FRAME = '{"rtc":{"kind":"ready"}}'

/** The viewer can wait for {@link RTC_READY_FRAME} before its `hello`. */
export const asksForRtc = (url: URL | null | undefined): boolean =>
  url?.searchParams.get('rtc') === '1'

export type WebrtcUnsupported = 'browser_view' | 'invitee' | 'no_servers' | 'computer'

export type WebrtcHello = {
  tab: boolean
  invited: boolean
  servers: number
  webrtc: boolean
}

/** Why a viewer that asked stays on the WebSocket stream, in the order the stream checks it. */
export function unsupportedReason(hello: WebrtcHello): WebrtcUnsupported | undefined {
  if (hello.tab) return 'browser_view'
  if (hello.invited) return 'invitee'
  if (!hello.servers) return 'no_servers'
  if (!hello.webrtc) return 'computer'

  return undefined
}

export type WebrtcOutcome =
  | { outcome: 'live' }
  | { outcome: 'fallback' }
  | { outcome: 'unsupported'; reason: WebrtcUnsupported }

/** One stream's WebRTC story: asked, offered, live. It logs once, when the stream ends. */
export function webrtcTally(record: (outcome: WebrtcOutcome) => void = logWebrtcOutcome) {
  let asked = false
  let reason: WebrtcUnsupported | undefined
  let live = false
  let ended = false

  return {
    hello(hello: WebrtcHello) {
      asked = true
      reason = unsupportedReason(hello)
    },
    /** The viewer's picture plays over WebRTC. */
    live() {
      live = true
    },
    end() {
      if (ended || !asked) return
      ended = true
      if (reason) record({ outcome: 'unsupported', reason })
      else record({ outcome: live ? 'live' : 'fallback' })
    },
  }
}

function logWebrtcOutcome(outcome: WebrtcOutcome): void {
  logEvent('info', 'desktop_webrtc_outcome', outcome)
}
