import { desktopFeatures } from '../../../../../../packages/skyberga/src/release.ts'
import { accountKeyOf } from '../../window-session-core.ts'
import { ownDecision, scopedItemName } from '../skyberga/byok-settings.ts'
import { jevKeyAccount } from '../skyberga/decision-http.ts'
import { preferences } from '../skyberga/preferences.ts'

import type { JevKeySource } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { KeyStore } from '../compatible-connection.ts'
import type { Identity } from './profile.ts'

export type QuickDecision = (
  identity: Identity,
) => { source: JevKeySource; model: string; key: () => Promise<string | null> } | undefined

type Options = {
  root: string
  identity: () => Identity | null
  enabled: () => boolean
  keys: Pick<KeyStore, 'get'>
}

/** Listing the active Quick decisions model never opens the credential store. */
export function createQuickDecision({ root, keys, identity, enabled }: Options): QuickDecision {
  return ({ owner, server, device }) => {
    const account = accountKeyOf(server, owner)

    if (!account || !device || !server) return
    const selected = () => {
      const active = identity()

      if (
        active?.owner !== owner ||
        active.device !== device ||
        active.server !== server ||
        !enabled()
      )
        return
      // The settings window writes through a different instance. Never reuse a cached consent.
      const saved = preferences(root).load(account)
      const decision = ownDecision(saved, desktopFeatures.jev && saved.enabled)

      if (decision.consent && decision.source !== 'cloud' && decision.model)
        return { source: decision.source, model: decision.model }
    }
    const choice = selected()

    if (!choice) return
    const current = () => {
      const now = selected()

      return now?.source === choice.source && now.model === choice.model
    }

    return {
      ...choice,
      async key() {
        if (!current()) return null
        const slot = scopedItemName(jevKeyAccount(choice.source), account)
        const key = await keys.get(slot).catch(() => null)

        return key && current() ? key : null
      },
    }
  }
}
