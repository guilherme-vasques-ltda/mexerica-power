import { cloudCheckouts } from '../cloud-checkout/store'

import { resolveResumeOffer } from './resume-offer'

import type { CustomerReadSettings } from './read'

/** What an administrator can accept now to bring an ended purchase back, or null. */
export async function readResumeOffer(
  teamId: string,
  settings: CustomerReadSettings,
  purchase: { step: string } | null,
) {
  if (purchase) return null
  const sale = await cloudCheckouts().findOne({
    teamId,
    phase: 'linked',
    reclaiming: { $exists: false },
    'renewal.status': 'retained',
    'renewal.keepUntil': { $gt: settings.now?.() ?? new Date() },
  })

  if (!sale) return null
  const { response } = await resolveResumeOffer(sale, settings)

  return response.kind === 'offer' ? response.offer : null
}
