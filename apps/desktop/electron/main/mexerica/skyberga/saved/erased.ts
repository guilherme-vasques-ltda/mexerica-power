// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The saved requests and the notes of an account that was deleted go from this computer too. Signing
// out keeps them, locked: only the server that had the account can say that it is no more.
import type { SkybergaSavedStore } from './store.ts'

type Account = { api: string; userId: string }
type Deps = {
  store: Pick<SkybergaSavedStore, 'accounts' | 'erase'>
  /** An account in use here is not asked about: its own server signs it out first. */
  signedIn: (account: Account) => Promise<boolean>
  get: (url: string) => Promise<Response>
}

function readAccount(key: string): Account | null {
  const at = key.lastIndexOf('#')
  const account = { api: key.slice(0, at), userId: key.slice(at + 1) }

  return at > 0 && /^[a-f0-9]{24}$/u.test(account.userId) ? account : null
}

/** Only a plain yes counts. No network, an older server or any error leaves the file as it is. */
async function isErased({ api, userId }: Account, get: Deps['get']) {
  try {
    const answer = await get(`${api}/auth/account-erased/${userId}`)
    const body = answer.ok ? ((await answer.json()) as { erased?: unknown } | null) : null

    return body?.erased === true
  } catch {
    return false
  }
}

export async function forgetErased({ store, signedIn, get }: Deps) {
  for (const key of await store.accounts()) {
    const account = readAccount(key)

    if (account && !(await signedIn(account)) && (await isErased(account, get)))
      await store.erase(key)
  }
}
