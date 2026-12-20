import { bool } from './env'

/**
 * WebRTC on a desktop stream, Mexerica's part (MEP-1245): whether a teammate invited to a
 * computer gets it too. On unless MEXERICA_WEBRTC_INVITEES is false; the servers themselves
 * are the WEBRTC_* settings (webrtc.ts), which turn it off for everyone.
 */
export type MexericaWebrtcSettings = {
  invitees: boolean
}

export function mexericaWebrtcConfig(): MexericaWebrtcSettings {
  return { invitees: bool('MEXERICA_WEBRTC_INVITEES', true) }
}
