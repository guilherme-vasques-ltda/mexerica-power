// The name this computer gives itself in the Vault: its own, then what the app is. The server takes
// up to 64 (routes/vault.ts), so a longer one is cut between letters, never inside one or an emoji.
import os from 'node:os'

const MAX_NAME = 64
const APP = ' (Desktop)'

export function vaultDeviceName(host = os.hostname()): string {
  let name = ''

  for (const { segment } of new Intl.Segmenter().segment(host.trim())) {
    if (name.length + segment.length > MAX_NAME - APP.length) break
    name += segment
  }

  return `${name.trimEnd()}${APP}`.trim()
}
