// Stands in for electron/mexerica/offline-announced.ts: this page cannot open without its server,
// so what the server said only has to last as long as the page.
import type { AccountContext } from '../electron/auth-session.ts'

type Account = Pick<AccountContext, 'api' | 'userId'>

const known = new Set<string | null>()

export const keepAnnouncedIn = () => undefined
export const offlineSendAnnounced = ({ userId }: Account) => known.has(userId)
export function rememberOfflineSend({ userId }: Account, announced: boolean) {
  known.delete(userId)
  if (announced) known.add(userId)
}
