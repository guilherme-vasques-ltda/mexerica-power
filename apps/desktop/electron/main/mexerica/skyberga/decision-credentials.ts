// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFile } from 'node:child_process'
import { isMexericaKeyReuse, jevKeyOrigin } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type {
  JevKeySource,
  JevKeyStatus,
  MexericaKeyReuse,
} from '../../../../../../packages/skyberga/src/v1.3.ts'

import { firstPartyBase, isDirectSource, jevKeyAccount } from './decision-http.ts'
import type { DirectSource } from './decision-http.ts'

type Existing = {
  account: string
  saved?: { baseUrl: string; type?: string }
  oauth: boolean
}
type Store = {
  get: (account: string) => Promise<string | null>
  has?: (account: string) => Promise<boolean>
}

export function macKeyPresence(service: string, account: string): Promise<boolean> {
  if (process.platform !== 'darwin') return Promise.resolve(false)

  // Without -w or -g, security queries the item without requesting its secret.
  return new Promise((resolve, reject) => {
    execFile(
      '/usr/bin/security',
      ['find-generic-password', '-s', service, '-a', account],
      { timeout: 1000 },
      (error) => {
        if (!error || error.code === 44) resolve(error === null)
        else reject(new Error('Provider Keychain unavailable'))
      },
    )
  })
}

export function createDecisionCredentials(
  dedicated: Store,
  existing: { at: (source: DirectSource) => Existing | null; store: Store },
) {
  const present = async (store: Store, account: string) =>
    (await store.has?.(account).catch(() => false)) === true

  const eligible = (source: DirectSource, entry: Existing | null) =>
    entry?.saved && !entry.saved.type && firstPartyBase(source, entry.saved.baseUrl)
      ? entry.account
      : null

  async function getExisting(source: DirectSource) {
    const account = eligible(source, existing.at(source))
    const available = account !== null && (await present(existing.store, account))
    const live = existing.at(source)

    return {
      account: available && eligible(source, live) === account ? account : null,
      oauth: !live?.saved && live?.oauth === true,
    }
  }

  return {
    /** The key the person keeps in Connect your AI for this provider, read only in main. */
    async existingKey(source: DirectSource, current: () => boolean) {
      const peer = await getExisting(source)

      if (!peer.account || !current()) return null

      return existing.store.get(peer.account).catch(() => null)
    },
    async hasExisting(source: DirectSource) {
      return (await getExisting(source)).account !== null
    },
    async status(): Promise<JevKeyStatus> {
      const [byok, openrouter, gemini, openai, fromGemini, fromOpenAI] = await Promise.all([
        present(dedicated, jevKeyAccount('byok')),
        present(dedicated, jevKeyAccount('openrouter')),
        present(dedicated, jevKeyAccount('gemini')),
        present(dedicated, jevKeyAccount('openai')),
        getExisting('gemini'),
        getExisting('openai'),
      ])

      return {
        keySaved: byok,
        openrouterKeySaved: openrouter,
        geminiKeySaved: gemini,
        openaiKeySaved: openai,
        geminiMexericaKeyAvailable: fromGemini.account !== null,
        openaiMexericaKeyAvailable: fromOpenAI.account !== null,
        geminiOAuthOnly: fromGemini.oauth,
        openaiOAuthOnly: fromOpenAI.oauth,
      }
    },
    async read(
      source: JevKeySource,
      reuse: MexericaKeyReuse | undefined,
      current: () => boolean | Promise<boolean>,
    ) {
      if (!(await current())) return null
      const account = jevKeyAccount(source)

      if (reuse === undefined) return dedicated.get(account).catch(() => null)
      if (!isDirectSource(source) || !isMexericaKeyReuse(reuse) || reuse.source !== source)
        return null
      const peer = await getExisting(source)
      const status = {
        keySaved: false,
        [source === 'gemini' ? 'geminiMexericaKeyAvailable' : 'openaiMexericaKeyAvailable']:
          peer.account !== null,
      }

      if (
        !peer.account ||
        jevKeyOrigin(status, source, reuse) !== 'mexerica' ||
        !(await current()) ||
        eligible(source, existing.at(source)) !== peer.account
      )
        return null

      return existing.store.get(peer.account).catch(() => null)
    },
  }
}
