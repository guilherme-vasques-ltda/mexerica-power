// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

// What the model is told about the person's language, so the titles it
// generates and the questions it asks (Inbox cards included) come out in the
// language the person uses in the app, not in the English of the prompts.
import { ObjectId } from 'mongodb'

import { users } from '@/lib/identity/shared'
import { localDay, validTimeZone } from '@/mexerica/berga/brief-policy'
import { briefPreferences } from '@/mexerica/berga/brief-store'
import { normalizeLanguage } from '@/mexerica/error-copy'

import type { SupportedLanguage } from '@/mexerica/error-copy'

const NAMES: Record<SupportedLanguage, string> = {
  en: 'English',
  'pt-BR': 'Brazilian Portuguese',
  'pt-PT': 'European Portuguese',
  es: 'Spanish',
  'es-AR': 'Argentine Spanish',
  fr: 'French',
  it: 'Italian',
  de: 'German',
  pl: 'Polish',
  ru: 'Russian',
  uk: 'Ukrainian',
  hi: 'Hindi',
  bn: 'Bengali',
  ur: 'Urdu',
  gn: 'Guarani',
  ja: 'Japanese',
  ko: 'Korean',
  th: 'Thai',
  id: 'Indonesian',
  'zh-Hans': 'Simplified Chinese',
  'zh-Hant': 'Traditional Chinese',
}

export function languageBlock(language: string | null | undefined): string {
  const tag = normalizeLanguage(language)

  if (!tag) return ''
  const name = NAMES[tag] ?? tag

  return [
    '<mexerica_language>',
    `The person you work for uses the app in ${name} (${tag}). Write every conversation and Task title you set, every question or option you put in their Inbox (request_user_decision), and every status line meant for them in ${name}, even when your instructions and tool descriptions are in English. Keep code, file paths, commands and proper names as they are. If they write to you in another language, answer in that one.`,
    '</mexerica_language>',
  ].join('\n')
}

/** The account's saved language block; empty when it has none or cannot be read. */
export async function languageBlockFor(userId: string | null | undefined): Promise<string> {
  try {
    if (!userId || !ObjectId.isValid(userId)) return ''
    const user = await users().findOne(
      { _id: new ObjectId(userId) },
      { projection: { language: 1 } },
    )

    return languageBlock(user?.language)
  } catch {
    return ''
  }
}

/**
 * The person's timezone and local calendar date, so dates, reminders, and schedules use
 * the user's clock rather than the container/host timezone (often UTC).
 */
export function clientTimeBlock(timeZone: string | null | undefined, now = new Date()): string {
  const zone = typeof timeZone === 'string' ? timeZone.trim() : ''

  if (!zone || !validTimeZone(zone)) return ''
  const currentDate = localDay(now, zone)

  return [
    '<mexerica_client_time>',
    `<timezone>${zone}</timezone>`,
    `<current_date>${currentDate}</current_date>`,
    "Use this client time context for user-facing dates, times, reminders, and schedules instead of the execution host's timezone and current date.",
    '</mexerica_client_time>',
  ].join('\n')
}

/** The member's saved timezone block for this team, or '' when none is configured or readable. */
export async function clientTimeBlockFor(
  teamId: string | null | undefined,
  userId: string | null | undefined,
  now = new Date(),
): Promise<string> {
  try {
    if (!teamId || !userId || !ObjectId.isValid(teamId) || !ObjectId.isValid(userId)) return ''
    const doc = await briefPreferences().findOne(
      { teamId, userId },
      { projection: { timeZone: 1 } },
    )

    return clientTimeBlock(doc?.timeZone, now)
  } catch {
    return ''
  }
}
