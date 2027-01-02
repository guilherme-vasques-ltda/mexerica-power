import { readLocalStorage, writeLocalStorage } from '../../app/localStorage.ts'
import { t } from '../../i18n/index.ts'

import { stepReason } from './labels.ts'

import type { BergaAttentionItem } from './types.ts'

/** Enough to remember what was set aside for as long as it can still be listed. */
const KEPT = 200

const storageKey = (userId: string, teamId: string) =>
  `mexerica.attention.dismissed.${userId}.${teamId}`

export function readDismissed(userId: string, teamId: string): string[] {
  try {
    const saved: unknown = JSON.parse(readLocalStorage(storageKey(userId, teamId)) ?? '[]')

    return Array.isArray(saved) ? saved.filter((key): key is string => typeof key === 'string') : []
  } catch {
    return []
  }
}

/** Sets an item aside on this device. A Task that fails again, or a routine paused again, has a new key. */
export function dismissAttention(userId: string, teamId: string, key: string): string[] {
  const next = [...new Set([...readDismissed(userId, teamId), key])].slice(-KEPT)

  writeLocalStorage(storageKey(userId, teamId), JSON.stringify(next))

  return next
}

/** Removes only this dismissal, even if another notice was set aside in the meantime. */
export function restoreAttention(userId: string, teamId: string, key: string): string[] {
  const next = readDismissed(userId, teamId).filter((dismissed) => dismissed !== key)

  writeLocalStorage(storageKey(userId, teamId), JSON.stringify(next))

  return next
}

/** What still waits: the items the person has not set aside. */
export const visibleAttention = (
  items: readonly BergaAttentionItem[],
  dismissed: readonly string[],
) => items.filter((item) => !dismissed.includes(item.key))

/** What the item says, in the person's language; the server's own reason follows as the detail. */
export function attentionHeadline(
  item: Pick<BergaAttentionItem, 'kind' | 'title' | 'checkDay'>,
): string {
  if (item.kind === 'task_failed') return t('Task failed: {title}', { title: item.title })
  if (item.kind === 'step_blocked') return t('Step blocked: {title}', { title: item.title })
  if (item.kind === 'workflow_waiting' || item.kind === 'workflow_repair')
    return t('Waiting for your approval: {title}', { title: item.title })

  if (item.kind === 'workflow_failed')
    return t('A step failed, choose how to go on: {title}', { title: item.title })
  if (item.kind === 'autopilot_paused') return t('Automatic checks are paused.')
  if (item.kind === 'autopilot_review') return t('Keep or pause automatic checks?')
  if (item.kind === 'page_check')
    return item.checkDay
      ? `${t('Page checks')} · ${t('Check after {days} days', { days: item.checkDay })}`
      : t('Page checks')

  return t('Automation paused: {title}', { title: item.title })
}

/** The button that leads straight to the case. */
export const attentionOpenLabel = (kind: BergaAttentionItem['kind']) => {
  if (kind === 'page_check') return t('My pages')
  if (kind === 'routine_paused') return t('Open automation')
  if (kind.startsWith('workflow_')) return t('Open workflow')
  if (kind === 'autopilot_paused') return t('Open Control tower')

  return t('Open task')
}

/** Why it stopped, as the app says it when it knows the reason, else as the server wrote it. */
export function attentionDetail(
  item: Pick<BergaAttentionItem, 'detail' | 'reasonCode' | 'unread' | 'scans' | 'opened'>,
) {
  if (item.scans !== undefined)
    return t('After 30 days on. Checks: {checks}. Notices opened: {opened}.', {
      checks: item.scans,
      opened: item.opened ?? 0,
    })
  if (item.unread !== undefined) return t('Unread notices: {count}', { count: item.unread })

  return stepReason({ reason: item.detail, reasonCode: item.reasonCode })
}
