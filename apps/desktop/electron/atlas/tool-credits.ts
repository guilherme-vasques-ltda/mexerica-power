// Workspace tool-credits wallet client over MEXERICA_BILLING_URL (MEP-834).
import { call } from './client'

import type { TeamToolCredits } from '../../src/mexerica/billing/tool-credits-types'

export function getTeamToolCredits(teamId: string): Promise<TeamToolCredits> {
  return call<TeamToolCredits>('GET', `/teams/${encodeURIComponent(teamId)}/tool-credits`)
}

export function createTeamToolCreditsCheckout(
  teamId: string,
  packId?: string,
): Promise<{ url: string }> {
  return call<{ url: string }>(
    'POST',
    `/teams/${encodeURIComponent(teamId)}/tool-credits/checkout`,
    packId ? { packId } : {},
    { retry: false },
  )
}
