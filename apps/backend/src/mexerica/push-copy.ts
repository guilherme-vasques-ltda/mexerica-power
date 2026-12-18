// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

// Push templates in the person's language (MEP-402). The copy lives in
// push-copy.json so the wording stays reviewable without growing code files;
// `{name}` placeholders are filled here. A null approvalTool means "the plain
// ask" — a raw tool name never rides along in a language it was not written
// for. `turn` holds the end-of-turn templates; `templates` holds the other
// server-built pushes (presence, triggers, replies, skill packs).

import { ObjectId } from 'mongodb'

import { normalizeLanguage } from '@/mexerica/error-copy'
import { users } from '@/lib/identity/shared'
import pushCopyJson from '@/mexerica/push-copy.json'

import type { SupportedLanguage } from '@/mexerica/error-copy'

type Templates = {
  plan: string
  approval: string
  approvalTool: string | null
  finishedNoText: string
  outputBudget: string
  contentFilter: string
  failedDefault: string
}

const catalog = pushCopyJson as {
  turn: Record<SupportedLanguage, Templates>
  templates: Record<SupportedLanguage, Record<string, string>>
}

export type PushCopy = {
  plan: (number: number) => string
  approval: string
  approvalTool: (toolName: string) => string
  finishedNoText: string
  outputBudget: string
  contentFilter: string
  failedDefault: string
}

export function pushCopy(language: string | null): PushCopy {
  const templates = catalog.turn[normalizeLanguage(language) ?? 'en']

  return {
    plan: (number) => templates.plan.replace('{n}', String(number)),
    approval: templates.approval,
    approvalTool: (toolName) =>
      templates.approvalTool
        ? templates.approvalTool.replace('{tool}', toolName)
        : templates.approval,
    finishedNoText: templates.finishedNoText,
    outputBudget: templates.outputBudget,
    contentFilter: templates.contentFilter,
    failedDefault: templates.failedDefault,
  }
}

/** One named template in [language], `{placeholder}`s not yet filled. */
export function pushTemplate(language: string | null, name: string): string {
  const templates = catalog.templates[normalizeLanguage(language) ?? 'en']

  return templates[name] ?? catalog.templates.en[name] ?? name
}

export function fillTemplate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/gu, (whole, key: string) =>
    Object.hasOwn(vars, key) ? String(vars[key]) : whole,
  )
}

/**
 * The account's saved language for push wording, English when the account
 * has none or cannot be read: a push that cannot resolve its language still
 * goes out, in English, rather than not going out.
 */
export async function accountLanguage(userId: string): Promise<SupportedLanguage> {
  return (await savedLanguage(userId)) ?? 'en'
}

/** The account's saved language, or null when it has none or cannot be read. */
export async function savedLanguage(userId: string): Promise<SupportedLanguage | null> {
  try {
    if (!ObjectId.isValid(userId)) return null
    const user = await users().findOne(
      { _id: new ObjectId(userId) },
      { projection: { language: 1 } },
    )

    return normalizeLanguage(user?.language)
  } catch {
    return null
  }
}
