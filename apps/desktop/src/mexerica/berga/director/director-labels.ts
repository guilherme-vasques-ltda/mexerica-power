import { LOCALES, t } from '../../../i18n/index.ts'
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

function settingLabel(key: string) {
  switch (key) {
    case 'mode':
      return directorName()
    case 'locale':
      return t('Language')
    case 'intervalMinutes':
      return t('Check every|director')
    case 'dailyModelWakeLimit':
      return t('AI checks per day')
    case 'dailyNoticeLimit':
      return t('Notices per day')
    case 'models':
      return t('Models')
    case 'decisionConnection':
    case 'decisionModel':
      return t('Decision model|director')
    case 'focus':
      return t('Where it can work')
    case 'role':
      return t('What it should do')
    case 'wakeMessage':
      return t('What to ask each time')
    case 'compactionPercent':
      return t('Summarize memory when it fills up')
    case 'limitGuard':
      return t('Stop before the plan limit')
    case 'offerOpenChat':
      return t('Offer to look after the open conversation')
  }
}

function settingValue(key: string, value: string) {
  if (key === 'locale') return LOCALES.find(({ code }) => code === value)?.name
  if (key === 'mode') {
    if (value === 'learning') return t('Just tell me')
    if (value === 'autonomous') return t('Handle it when possible')
    if (value === 'off') return t('Off|director')
  }
  if (!/^\d{1,4}$/.test(value)) return
  if (key === 'intervalMinutes') return intervalLabel(Number(value))
  if (key === 'dailyNoticeLimit' || key === 'dailyModelWakeLimit') return value
}

export function settingsSummary(note: string) {
  const changes = new Set<string>()

  for (const line of note.split('\n')) {
    const [key, change] = line.split(': ', 2)
    const label = settingLabel(key)

    if (!label || !change) continue
    const [before, after] = change.split(' → ')

    if (before === after) continue
    const from = settingValue(key, before)
    const to = after && settingValue(key, after)

    changes.add(from && to ? `${label}: ${from} → ${to}` : label)
  }

  return [...changes].join(' · ')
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

export const RECOMMENDED_MODEL = 'DeepSeek V4.1 Flash 1214'
export const GEMINI_DECISION = 'Gemini Decision 2'

export function modelLabel(model: string) {
  return model === 'deepseek/deepseek-v4.1-flash-1214' ? RECOMMENDED_MODEL : model
}

export const decisionProviders = {
  gemini: 'Google',
  jev: 'TypeSafe',
  'openrouter-jev': 'OpenRouter',
  'openrouter-gemini': 'OpenRouter',
  'vercel-jev': 'Vercel AI Gateway',
  'vercel-gemini': 'Vercel AI Gateway',
}

export function tokensLabel(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`
  if (tokens >= 1000) return `${String(Math.round(tokens / 1000))}k`

  return String(tokens)
}

export function directorPause(reason?: string) {
  if (!reason) return
  switch (reason) {
    case 'paused':
      return t('Automatic checks are paused.')
    case 'focus':
      return t('Waiting for Focus mode to end.')
    case 'quiet_hours':
      return t('Quiet hours now: notices wait.')
    case 'daily_limit':
      return t('The AI checks of today are used up. Try again tomorrow.')
    case 'usage_limit':
      return t('Usage limit reached')
    case 'no_model':
      return t('Model unavailable')
    case 'error':
      return t('Could not check the tasks.')
  }
}
