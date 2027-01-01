import { t } from '../../../i18n/index.ts'
import { AGENT_PROVIDER } from '../../../types/runtime.ts'

import type {
  DirectorEngine,
  DirectorLessonConfidence,
  DirectorLessonScope,
  DirectorLimitGuard,
  DirectorOutcome,
  DirectorVerdict,
} from './director-types.ts'

export const directorName = () => t('Director mode')

export function intervalLabel(minutes: number): string {
  if (minutes % 60 === 0) return t('{n} h', { n: minutes / 60 })

  return t('{n} min', { n: minutes })
}

export function outcomeLabel(outcome: DirectorOutcome | undefined): string {
  switch (outcome) {
    case 'nothing_new':
      return t('nothing new')
    case 'summarized':
      return t('summarized')
    case 'proposed':
      return t('proposed a next step')
    case 'skipped':
      return t('skipped')
    case 'failed':
      return t('failed|director')
    case undefined:
      return t('not yet')
  }
}

/** `listed` when the check still showed jobs: a limit then only cost them the AI's look. */
export function wakeNoteLabel(note: string, listed: boolean): string {
  switch (note) {
    case 'quiet_hours':
      return t('Quiet hours were active.')
    case 'focus':
      return t('Focus mode was on.')
    case 'daily_limit':
      return listed
        ? t(
            'The Director reached its daily limit for model checks, so these jobs have no AI analysis.',
          )
        : t('The Director reached its daily limit for model checks.')
    case 'usage_limit':
      return listed
        ? t('AI usage reached the limit set for the Director, so these jobs have no AI analysis.')
        : t('AI usage reached the limit set for the Director.')
    case 'no_model':
      return t('No AI model was available for this check.')
    case 'error':
      return t('An error kept the Director from finishing the check.')
    default:
      return note
  }
}

/** Why a job is on the list, or nothing when the verdict beside it already says it. */
export function reasonLabel(reason: string): string {
  switch (reason) {
    case 'decision':
      return t('Waiting for your answer')
    case 'failed':
      return t('Finished with an error')
    case 'blocked':
      return t('Blocked|work')
    case 'stalled':
      return t('Stopped')
    case 'model_needs_you':
      return t('Needs your decision')
    case 'proposal':
      return t('proposed a next step')
    case 'finished':
    case 'checked':
      return ''
    default:
      return reason
  }
}

export function verdictLabel(verdict: DirectorVerdict): string {
  switch (verdict) {
    case 'unblocked':
      return t('Unblocked')
    case 'needs_you':
      return t('Needs you')
    case 'finished':
      return t('Finished|director')
    case 'skipped':
      return t('Skipped|director')
  }
}

export function guardLabel(guard: DirectorLimitGuard): string {
  if (guard === 'auto') return t('Auto')
  if (guard === 'off') return t('Off|director')

  return `${guard}%`
}

export function scopeLabel(scope: DirectorLessonScope): string {
  if (scope === 'task') return t('Task|director')
  if (scope === 'project') return t('Project|director')

  return t('General|director')
}

export function confidenceLabel(confidence: DirectorLessonConfidence): string {
  if (confidence === 'high') return t('High confidence|director')
  if (confidence === 'medium') return t('Medium confidence|director')

  return t('Low confidence|director')
}

export function engineLabel(engine: DirectorEngine | 'berga'): string {
  if (engine === 'berga') return t('Same as Berga')
  if (engine === 'mexerica-ai') return t('Mexerica AI')

  return AGENT_PROVIDER[engine].label
}

export function tokensLabel(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`
  if (tokens >= 1000) return `${String(Math.round(tokens / 1000))}k`

  return String(tokens)
}
