import { RESOURCE_PATH } from '@/mexerica/external-mcp/contract'

type Permission = 'conversation:pull' | 'conversation:reply'
type Conversation = { teamId: string; ownerId: string; linkId: string; epoch: string }
type Consent = Conversation & { audience: string; scopes: Permission[]; expiresAt: number }

export const base = 'https://mexerica.test'
const conversationResource = `${base}/lab/conversation`

export const listingResource = `${base}${RESOURCE_PATH}`

/** Fictitious capabilities for this test. Only the real listing app below uses OAuth keys. */
export function conversationConsent() {
  const pending = new Map<symbol, Consent>()
  const issued = new Map<string | symbol, Consent>()

  return {
    request(consent: Consent) {
      const handle = Symbol('proposal')

      pending.set(handle, { ...consent, scopes: [...consent.scopes] })

      return handle
    },
    decide(handle: symbol, ownerId: string, approved: boolean) {
      const proposal = pending.get(handle)

      if (ownerId !== proposal?.ownerId) return
      pending.delete(handle)
      if (!approved || proposal.audience !== conversationResource || !proposal.scopes.length) return
      const key = Symbol('approved conversation')

      issued.set(key, proposal)

      return key
    },
    allows(
      token: string | symbol,
      context: Conversation & { audience: string },
      permission: Permission,
      now: number,
    ) {
      const grant = issued.get(token)

      return (
        grant?.audience === context.audience &&
        grant.teamId === context.teamId &&
        grant.ownerId === context.ownerId &&
        grant.linkId === context.linkId &&
        grant.epoch === context.epoch &&
        grant.expiresAt > now &&
        grant.scopes.includes(permission)
      )
    },
    revoke: (key: symbol) => issued.delete(key),
  }
}

export const proposal: Consent = {
  teamId: 'team',
  ownerId: 'owner',
  linkId: 'link',
  epoch: 'authorization',
  audience: conversationResource,
  scopes: ['conversation:pull'],
  expiresAt: 10_000,
}
