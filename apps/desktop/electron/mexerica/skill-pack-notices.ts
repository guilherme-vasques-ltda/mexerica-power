// Skill pack updates found by the server's background check, shown as system
// notifications. The Desktop asks every half hour; a server without skill packs
// answers 404 and nothing is shown. Each notice is shown once, then marked seen.
import { BrowserWindow, Notification } from 'electron'

import { parseSkillPackNotices } from '../../src/mexerica/skill-packs/contract'
import { call } from '../atlas/client'
import { openAppPath } from '../main/deep-links'
import { t } from '../main/i18n'

import { announceSkillAlerts } from './skill-alert-notices'
import { openNotice } from './notice-gate.ts'
import { refreshNoticeSilence } from './notice-silence.ts'

import type { SkillPackNotice } from '../../src/mexerica/skill-packs/contract'

const FIRST_MS = 90_000
const EVERY_MS = 30 * 60_000
const live = new Set<Notification>()

function show(notice: SkillPackNotice): boolean {
  if (!Notification.isSupported()) return false
  // On screen, the Skills page's badge already says it.
  if (BrowserWindow.getAllWindows().some((w) => w.isFocused())) return false
  const n = openNotice('other', {
    title: t('Skill pack update available'),
    body: t('{title}: {count} skills can be updated. Open Skills to review the changes.', {
      title: notice.title,
      count: String(notice.count),
    }),
  })

  // Silenced: marked seen all the same; the Skills page still shows it.
  if (!n) return true
  live.add(n)
  n.on('close', () => live.delete(n))
  n.on('click', () => {
    live.delete(n)
    void openAppPath(`/teams/${encodeURIComponent(notice.teamId)}/agent/skills`)
  })
  n.show()

  return true
}

export async function announceSkillPackUpdates(): Promise<void> {
  let notices: SkillPackNotice[]

  try {
    notices = parseSkillPackNotices(await call('GET', '/mexerica-skill-packs/notices'))
  } catch {
    // Signed out, an old server, or packs off: nothing to tell.
    return
  }
  if (notices.length > 0) await refreshNoticeSilence()
  const shown = notices.filter(show).map(({ id, latestCommit }) => ({ id, latestCommit }))

  if (shown.length > 0)
    await call(
      'POST',
      '/mexerica-skill-packs/notices/seen',
      { notices: shown },
      { retry: false },
    ).catch(() => {})
}

/** Starts the half-hourly check; returns a stop function. */
export function startSkillPackNotices(): () => void {
  const tell = () => {
    void announceSkillPackUpdates()
    void announceSkillAlerts()
  }
  const first = setTimeout(tell, FIRST_MS)
  const timer = setInterval(tell, EVERY_MS)

  first.unref()
  timer.unref()

  return () => {
    clearTimeout(first)
    clearInterval(timer)
  }
}
