export type CloudOffer = {
  revision: string
  currency: 'BRL' | 'USD'
  amountMinor: number
  region: string
  vcpus: number
  memoryGiB: number
}

export type CloudStatus =
  | 'awaitingPayment'
  | 'confirmingPayment'
  | 'preparing'
  | 'active'
  | 'blocked'
  | 'renewalDue'
  | 'suspended'
  | 'ending'
  | 'ended'

export type CloudRead =
  | { kind: 'hidden' }
  | { kind: 'unavailable'; reason: 'stock' | 'region' | 'permission' | 'ai' | 'offer' }
  | { kind: 'offer'; offer: CloudOffer }
  | { kind: 'subscription'; status: CloudStatus; periodEnd?: string; needsAI?: true }

export type CloudConfirmation =
  | { kind: 'changed'; offer: CloudOffer }
  | { kind: 'updated'; read: Exclude<CloudRead, { kind: 'offer' }> }

export type CloudPreview = {
  read: CloudRead
  confirm: (offer: CloudOffer) => Promise<CloudConfirmation>
}

export function eligibleCloudRead({
  enabled,
  authorized,
  compatibleAI,
  enabledRegion,
  hasStock,
  verifiedOffer,
}: {
  enabled: boolean
  authorized: boolean
  compatibleAI: boolean
  enabledRegion: boolean
  hasStock: boolean
  verifiedOffer: CloudOffer | null
}): CloudRead {
  if (!enabled) return { kind: 'hidden' }
  if (!authorized) return { kind: 'unavailable', reason: 'permission' }
  if (!enabledRegion) return { kind: 'unavailable', reason: 'region' }
  if (!compatibleAI) return { kind: 'unavailable', reason: 'ai' }
  if (!hasStock) return { kind: 'unavailable', reason: 'stock' }
  if (!verifiedOffer || !validCloudOffer(verifiedOffer))
    return { kind: 'unavailable', reason: 'offer' }

  return { kind: 'offer', offer: verifiedOffer }
}

export function validCloudOffer(offer: CloudOffer) {
  return (
    typeof offer.revision === 'string' &&
    offer.revision.trim().length > 0 &&
    (offer.currency === 'BRL' || offer.currency === 'USD') &&
    typeof offer.region === 'string' &&
    /^[A-Z]{2}$/.test(offer.region) &&
    [offer.amountMinor, offer.vcpus, offer.memoryGiB].every(
      (value) => Number.isSafeInteger(value) && value > 0,
    )
  )
}

export function sameCloudOffer(first: CloudOffer, second: CloudOffer) {
  return (
    first.revision === second.revision &&
    first.currency === second.currency &&
    first.amountMinor === second.amountMinor &&
    first.region === second.region &&
    first.vcpus === second.vcpus &&
    first.memoryGiB === second.memoryGiB
  )
}
