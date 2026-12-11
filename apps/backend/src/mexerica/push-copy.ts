// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

// Push templates in the person's language (MEP-402). The copy lives in
// push-copy.json so the wording stays reviewable without growing code files;
// `{n}`/`{tool}` are filled here. A null approvalTool means "the plain ask"
// — a raw tool name never rides along in a language it was not written for.

import { normalizeLanguage } from '@/mexerica/error-copy'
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

const TEMPLATES = pushCopyJson as Record<SupportedLanguage, Templates>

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
  const templates = TEMPLATES[normalizeLanguage(language) ?? 'en']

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
