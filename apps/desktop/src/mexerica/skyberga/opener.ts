// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The icon on the app rail opens Skyberga in the conversation on the screen. That conversation
// says here how, since it is the one that sends what the person asks.
type Open = () => Promise<void>

let current: Open | null = null

export function offerOpen(open: Open): () => void {
  current = open

  return () => {
    if (current === open) current = null
  }
}

export const openHere = (): Open | null => current
