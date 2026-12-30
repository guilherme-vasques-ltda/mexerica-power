export function supportsTransferClipboard(platform = process.platform, env = process.env): boolean {
  if (env.MEXERICA_COPY_TRANSFER_ENABLED === '0') return false
  if (platform === 'win32' || platform === 'darwin') return true

  // Wayland can silently drop an Electron clipboard write after focus changes.
  return (
    platform === 'linux' &&
    Boolean(env.DISPLAY) &&
    !env.WAYLAND_DISPLAY &&
    env.XDG_SESSION_TYPE !== 'wayland'
  )
}
