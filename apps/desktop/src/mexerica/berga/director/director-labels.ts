import { t } from '../../../i18n/index.ts'
import { AGENT_PROVIDER } from '../../../types/runtime.ts'

import type {
  DirectorEngine,
  DirectorLessonScope,
  DirectorLimitGuard,
  DirectorMode,
  DirectorModel,
  DirectorOutcome,
  DirectorSkipReason,
  DirectorVerdict,
} from './director-types.ts'

export const directorName = () => t('Director mode')

export function modeLabel(mode: DirectorMode): string {
  if (mode === 'off') return t('Off|director')
  if (mode === 'learning') return t('Learning|director')

  return t('Autonomous|director')
}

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

export function skipLabel(reason: DirectorSkipReason): string {
  switch (reason) {
    case 'quiet_hours':
      return t('quiet hours')
    case 'focus':
      return t('focus is on')
    case 'daily_limit':
      return t('daily limit reached')
    case 'usage_limit':
      return t('plan limit guard')
    case 'no_model':
      return t('no model available')
    case 'error':
      return t('an error')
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

export function engineLabel(engine: DirectorEngine | 'berga'): string {
  if (engine === 'berga') return t('Same as Berga')
  if (engine === 'mexerica-ai') return t('Mexerica AI')

  return AGENT_PROVIDER[engine].label
}

export function modelLine(model: DirectorModel): string {
  if (model.engine === 'berga') return engineLabel('berga')

  return [engineLabel(model.engine), model.model ?? t('its default model'), model.effort]
    .filter(Boolean)
    .join(' · ')
}

/** "in 12 min" or "in 2 h" from now; nothing when the time is unknown or past. */
export function untilLabel(at: string | undefined, now: number): string | undefined {
  const time = at ? Date.parse(at) : Number.NaN

  if (!Number.isFinite(time)) return undefined
  const minutes = Math.max(0, Math.round((time - now) / 60_000))

  if (minutes < 60) return t('in {n} min', { n: minutes })

  return t('in {n} h', { n: Math.round(minutes / 60) })
}

export function tokensLabel(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`
  if (tokens >= 1000) return `${String(Math.round(tokens / 1000))}k`

  return String(tokens)
}
