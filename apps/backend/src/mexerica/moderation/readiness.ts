import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { isOfficialServer } from '@/config/mexerica-support-tickets'
import { AppError } from '@/lib/errors'
import { users } from '@/lib/identity/shared'

import { findActiveOperator } from '../gestao/operators'

let listening = false

export const setModerationListener = (ready: boolean) => {
  listening = ready
}

export const moderationOperator = () => config.mexericaModeration.operator

export async function canOfferReports(
  settings: Pick<typeof config.mexericaModeration, 'operator' | 'reports' | 'linear'>,
  canReachPanel: boolean,
  publicUrl: string | undefined,
  operatorCanSignIn: (id: string) => Promise<boolean>,
) {
  if (
    !canReachPanel ||
    !settings.reports ||
    !settings.operator ||
    !settings.linear.apiKey ||
    !settings.linear.teamId ||
    !isOfficialServer(publicUrl)
  )
    return false

  return operatorCanSignIn(settings.operator)
}

async function operatorCanSignIn(id: string) {
  if ((await findActiveOperator(id))?.role !== 'owner') return false

  return Boolean(
    await users().findOne(
      { _id: new ObjectId(id), 'mfa.passkeys.0': { $exists: true } },
      { projection: { _id: 1 } },
    ),
  )
}

export const moderationReportsReady = () =>
  canOfferReports(
    config.mexericaModeration,
    listening,
    config.mexericaSupportTickets.publicUrl,
    operatorCanSignIn,
  )

export async function publicationReviewReady() {
  const operator = moderationOperator()

  return Boolean(listening && operator && (await operatorCanSignIn(operator)))
}

export async function requirePublicationReviewReady() {
  if (!(await publicationReviewReady()))
    throw new AppError(
      503,
      'server_not_configured',
      'Publication review needs an active operator with a passkey',
    )
}
