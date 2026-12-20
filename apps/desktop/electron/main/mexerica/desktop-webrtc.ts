// Mexerica: a computer's owner can keep its screen off WebRTC with MEXERICA_DESKTOP_WEBRTC=0. It then
// never reports `webrtc`, and every viewer stays on the WebSocket stream.
export function desktopWebrtcEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const value = env.MEXERICA_DESKTOP_WEBRTC?.trim().toLowerCase()

  return value !== '0' && value !== 'false' && value !== 'off'
}
