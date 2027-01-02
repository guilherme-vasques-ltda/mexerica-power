// The window's preload also runs in every frame inside it (nodeIntegrationInSubFrames),
// which is the only code that reaches a frame a page creates for itself before
// that page's script does. An artifact or a visualization runs under a CSP that
// keeps it off the network, but no CSP covers WebRTC, and a frame it creates
// (srcdoc, javascript:, nested) gets a fresh window where the page's own removal
// never ran. So no frame below the app gets WebRTC: the app uses none there.

import { contextBridge } from 'electron'

export const WEBRTC_GLOBALS = ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel']

/** Takes WebRTC away from this frame's page before any of its script runs. */
export function lockSubFrame(): void {
  contextBridge.executeInMainWorld({
    func: (names: string[]) => {
      for (const name of names) {
        try {
          Reflect.deleteProperty(globalThis, name)
          Object.defineProperty(globalThis, name, {
            value: undefined,
            configurable: false,
            writable: false,
          })
        } catch {
          // A name the frame does not have.
        }
      }
    },
    args: [WEBRTC_GLOBALS],
  })
}
