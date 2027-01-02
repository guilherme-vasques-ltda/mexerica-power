// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A file may hold an order to send what it says to a site. After one is read, an address that could
// carry text does not open in that request: to search for something, the page opens and it is typed.
import type { LiveDirectStep } from './live-direct-step.ts'

const PATH_MAX = 64
const HOST_MAX = 40

function carriesText(address: string) {
  try {
    const { search, hash, pathname, hostname, username, password } = new URL(address)

    return (
      search !== '' ||
      hash !== '' ||
      address.includes('?') ||
      address.includes('#') ||
      username !== '' ||
      password !== '' ||
      pathname.length > PATH_MAX ||
      hostname.length > HOST_MAX
    )
  } catch {
    return true
  }
}

export function createAfterRead() {
  let turn: string | null = null

  return {
    read(turnId: string) {
      turn = turnId
    },
    keeps: (turnId: string, step: LiveDirectStep) =>
      turn === turnId && step.action === 'open_url' && carriesText(step.url),
  }
}
