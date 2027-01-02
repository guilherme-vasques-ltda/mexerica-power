import { t } from '../../i18n/index.ts'

import type { SkillTrial } from '../../../shared/mexerica/skill-trial.ts'

export function trialFailureText(failure: string | undefined): string {
  if (!failure) return t('It stopped before finishing.')
  switch (failure) {
    case 'unsupported':
      return t('The computer of this AI needs an update before it can answer a test.')
    case 'offline':
      return t('The computer of this AI is offline. Turn it on and try again.')
    case 'sign_in':
      return t('This AI asks you to sign in again.')
    case 'timeout':
      return t('The AI took too long to answer.')
    case 'limit':
      return t('You reached today’s limit of tests. Try again tomorrow.')
    default:
      return t('The AI did not answer. Try again.')
  }
}

/** The server's stable codes in the app's language; anything else keeps the usual error text. */
export function trialRefusalText(code = ''): string | undefined {
  switch (code) {
    case 'skill_trial_running':
      return t('Another test is still running. Wait for it or stop it.')
    case 'skill_trial_changed':
      return t('The skill changed. Start the test again.')
    case 'skill_trial_unavailable':
      return t('Agents do not get this skill now, so it cannot be tested.')
    case 'skill_trial_too_long':
      return t('This skill is too long for a test.')
    case 'skill_trial_ai_unavailable':
      return t('This AI is not available now. Choose another one.')
    case 'skill_trial_limit':
      return trialFailureText('limit')
    default:
      return undefined
  }
}

export function conclusionText({ score }: SkillTrial): string {
  if (!score || score.with === score.without) return t('It made no difference in this test.')

  return score.with > score.without
    ? t('It helps: with the skill, more answers were right.')
    : t('It got in the way: without the skill, more answers were right.')
}
