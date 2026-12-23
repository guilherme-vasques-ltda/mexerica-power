// The phone notice for a skill pack update. An Android app from before skill packs reads the
// unknown `kind` as no chat and shows nothing.
import { logError } from '@/lib/observability'
import { createNoticePush } from '@/mexerica/notice-push'
import { fillTemplate, pushTemplate } from '@/mexerica/push-copy'

import type { NoticePushDeps } from '@/mexerica/notice-push'

export type SkillPackNotice = { teamId: string; title: string; count: number }

export type SkillPackPushDeps = NoticePushDeps

/** The Android app shows this `kind` as a skill pack notice. */
export const SKILL_PACK_PUSH_KIND = 'mexerica-skill-pack'

export function skillPackAlert(notice: SkillPackNotice, language: string | null = null) {
  return {
    title: pushTemplate(language, 'skillPackTitle'),
    body: fillTemplate(
      pushTemplate(language, notice.count === 1 ? 'skillPackBodyOne' : 'skillPackBodySome'),
      { title: notice.title, count: notice.count },
    ),
  }
}

export function createSkillPackPush(deps?: SkillPackPushDeps) {
  const push = createNoticePush(deps)

  return (userId: string, notice: SkillPackNotice): Promise<void> =>
    push(userId, {
      kind: SKILL_PACK_PUSH_KIND,
      about: 'other',
      teamId: notice.teamId,
      key: `skill-pack:${notice.teamId}:${notice.title}`,
      alert: (language) => skillPackAlert(notice, language),
      data: { pack: notice.title, count: String(notice.count) },
    })
}

let sender: ReturnType<typeof createSkillPackPush> | null = null

export async function pushSkillPackUpdate(userId: string, notice: SkillPackNotice): Promise<void> {
  sender ??= createSkillPackPush()
  try {
    await sender(userId, notice)
  } catch (error) {
    logError('mexerica.skill_packs.push_failed', error)
  }
}
