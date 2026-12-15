// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { LocalBrowserStream } from './browser-stream.ts'
import { runBrowserCall } from './browser-tabs.ts'
import { BrowserViewStream } from './browser-view.ts'
import { watchDockTab } from './dock-tabs.ts'
import { browserTotpReady, fillTotpCall } from '../../mexerica/vault-totp/fill-live.ts'

import type { SocketLike } from './tunnel-client.ts'

/** The device tunnel's browser streams: the agent's `local_browser` calls, and a phone watching a dock tab. */
export const browserStreams = {
  // fill_totp never reaches the tabs' eval: its own handler answers a status only (MEP-804).
  connectBrowser: (): SocketLike =>
    new LocalBrowserStream((call) =>
      call.action === 'fill_totp' ? fillTotpCall(call) : runBrowserCall(call),
    ),
  browserTotp: browserTotpReady,
  connectBrowserView: (): SocketLike => new BrowserViewStream(watchDockTab),
}
