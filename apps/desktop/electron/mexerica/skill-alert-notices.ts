// A system notification when a skill in use needs a decision or was stopped. It is asked for
// with the skill pack updates, every half hour, and shown once for each version of the skill.
import { Notification } from 'electron'

import { parseSkillAlertNotices } from '../../shared/mexerica/skill-alerts.ts'
import { call } from '../atlas/client'
import { openAppPath } from '../main/deep-links'
import { t } from '../main/i18n'

import { openNotice } from './notice-gate.ts'
import { refreshNoticeSilence } from './notice-silence.ts'

import type { SkillAlertNotice } from '../../shared/mexerica/skill-alerts.ts'

const live = new Set<Notification>()

function show({ name, stopped, teamId }: SkillAlertNotice): void {
  const notice = openNotice('other', {
    title: stopped ? t('A skill was stopped') : t('A skill needs your decision'),
    body: stopped
      ? t('{name} could harm you, so Agents no longer use it. Open Skills to see why.', { name })
      : t('{name} no longer passes the check. Agents still use it. Open Skills to decide.', {
          name,
        }),
  })

  // Silenced: told all the same by the mark on the Skills page.
  if (!notice) return
  live.add(notice)
  notice.on('close', () => live.delete(notice))
  notice.on('click', () => {
    live.delete(notice)
    void openAppPath(`/teams/${encodeURIComponent(teamId)}/agent/skills`)
  })
  notice.show()
}

export async function announceSkillAlerts(): Promise<void> {
  if (!Notification.isSupported()) return
  try {
    const notices = parseSkillAlertNotices(await call('GET', '/mexerica-skill-alerts/notices'))

    if (notices.length === 0) return
    await refreshNoticeSilence()
    notices.forEach(show)
    await call(
      'POST',
      '/mexerica-skill-alerts/notices/seen',
      { notices: notices.map(({ id, digest }) => ({ id, digest })) },
      { retry: false },
    )
  } catch {
    // Signed out or an old server: nothing to tell. A failed mark tells it again later.
  }
}
