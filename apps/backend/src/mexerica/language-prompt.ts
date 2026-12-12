// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

// What the model is told about the person's language, so the titles it
// generates and the questions it asks (Inbox cards included) come out in the
// language the person uses in the app, not in the English of the prompts.
import { ObjectId } from 'mongodb'

import { normalizeLanguage } from '@/mexerica/error-copy'
import { users } from '@/lib/identity/shared'

import type { SupportedLanguage } from '@/mexerica/error-copy'

const NAMES: Record<SupportedLanguage, string> = {
  en: 'English',
  'pt-BR': 'Brazilian Portuguese',
  es: 'Spanish',
  fr: 'French',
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
