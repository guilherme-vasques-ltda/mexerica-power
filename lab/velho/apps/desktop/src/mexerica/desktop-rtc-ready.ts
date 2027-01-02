// Mexerica: the viewer asks for WebRTC only once the server said it can set it up (MEP-52). An older
// server reads any brace frame as a control frame, so a `hello` sent to it could hand the desktop
// back to the agent; it never sends `ready`, and the viewer then never says `hello`.
import type { DesktopRtc } from '../lib/desktopRtc'
import type { IpcVncChannel } from '../lib/ipcVncChannel'

/** Says `hello` on the server's `ready`; every other signal goes on to the WebRTC viewer. */
export function helloWhenReady(channel: IpcVncChannel, rtc: DesktopRtc): void {
  const handle = channel.onsignal

  channel.onsignal = (signal) => {
    if ((signal as { kind?: string } | undefined)?.kind === 'ready') rtc.hello()
    else handle?.(signal)
  }
}

/** Tells the server the picture plays over WebRTC, so it counts this stream as live, not a fallback. */
export function reportLive(channel: IpcVncChannel): void {
  channel.signal({ kind: 'live' })
}
