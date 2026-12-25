// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { isShuttingDown } from '@/lib/lifecycle'

import { evaluateAutoEligibility } from './autopilot-auto-policy'
import { readAutopilotSettingsDoc } from './autopilot-settings'
import { inQuietHours } from './brief-policy'
import { readPreferences } from './brief-store'
import { directorAllowsAuto } from './director-autonomy'

import type { SafetyRefusal } from './autopilot-deliver-safety'
import type { AutopilotProposalDoc } from './autopilot-store'
import type { Scope } from './proposal-store'

const policyError = (status: 403 | 409, code: string, message: string): SafetyRefusal => ({
  ok: false,
  outcome: 'refused_policy',
  markStale: false,
  error: new AppError(status, code, message),
})

function hasActiveAutoConsent(
  settings: Awaited<ReturnType<typeof readAutopilotSettingsDoc>>,
  brief: Awaited<ReturnType<typeof readPreferences>>,
  now: Date,
): settings is NonNullable<typeof settings> & { autonomousEnabledAt: Date } {
  return Boolean(
    settings?.scheduleEnabled &&
    !settings.paused &&
    settings.autonomousEnabled &&
    settings.autonomousEnabledAt &&
    !brief.preferences.focus &&
    !inQuietHours(brief.preferences, now),
  )
}

/**
 * Final pre-launch check for `auto` mode after acquiring the session lock: ensures the kill-switch,
 * global flag, quiet hours, Focus mode, consent timestamp, and hard eligibility still hold.
 */
export async function recheckAutoDeliveryAllowed(
  scope: Scope,
  proposal: AutopilotProposalDoc,
  now: Date,
  consentAtMs: number,
): Promise<SafetyRefusal | null> {
  const paused = () =>
    policyError(
      409,
      'berga_autopilot_auto_paused',
      'Bounded autonomous replies are no longer active.',
    )

  if (
    !config.mexericaBergaAutopilot.autonomousEnabled ||
    !config.mexericaBergaAutopilot.schedulerEnabled ||
    isShuttingDown()
  )
    return paused()
  const [settings, brief] = await Promise.all([
    readAutopilotSettingsDoc(scope),
    readPreferences(scope),
  ])

  if (
    !hasActiveAutoConsent(settings, brief, now) ||
    settings.autonomousEnabledAt.getTime() !== consentAtMs ||
    !(await directorAllowsAuto(scope, proposal, now))
  )
    return paused()
  const eligible = evaluateAutoEligibility(proposal, settings.autonomousEnabledAt, {
    allowClaimedSending: true,
  })

  return eligible.ok
    ? null
    : policyError(
        403,
        'berga_autopilot_auto_unauthorized',
        'Proposal is not eligible for autonomous reply.',
      )
}
