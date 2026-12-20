import { locale } from '../../i18n'

import { ja, ko, th, zhCN, zhTW } from './copy-locales-east'
import { bn, de, esAR, gn, hi, it, pl, ptPT, ru, uk, ur } from './copy-locales-more'
import { es, fr, id, ptBR } from './copy-locales-west'

import type { Locale } from '../../i18n'

export type McpExtrasCopy = {
  elicitationTitle: string
  externalServerHint: string
  externalUrlNotice: string
  openHttpsLink: string
  submitForm: string
  decline: string
  moreWaiting: string
  requiredFieldError: string
  invalidNumberError: string
  invalidOptionError: string
  invalidDateTimeError: string
  selectOption: string
  promptBadge: string
  promptDialogTitle: string
  promptNotice: string
  previewButton: string
  insertButton: string
  cancelButton: string
  loadingPreview: string
  omittedBlocks: string
  truncatedOutput: string
  missingRequiredArgs: string
  argTooLong: string
  previewEmpty: string
}

const en: McpExtrasCopy = {
  elicitationTitle: 'Input requested by MCP server',
  externalServerHint: 'This request comes from an external MCP server. Review before responding.',
  externalUrlNotice: 'External HTTPS link. It will only open in your browser if you click below.',
  openHttpsLink: 'Open HTTPS link & continue',
  submitForm: 'Submit',
  decline: 'Decline',
  moreWaiting: 'more requests waiting',
  requiredFieldError: 'Please fill in all required fields.',
  invalidNumberError: 'Enter a valid number.',
  invalidOptionError: 'Select a valid option.',
  invalidDateTimeError: 'Enter a valid date and time.',
  selectOption: 'Select…',
  promptBadge: 'MCP',
  promptDialogTitle: 'MCP Prompt',
  promptNotice: 'Content comes from an external MCP server. Review before sending.',
  previewButton: 'Preview',
  insertButton: 'Insert into message',
  cancelButton: 'Cancel',
  loadingPreview: 'Loading preview…',
  omittedBlocks: 'Non-text blocks omitted:',
  truncatedOutput: 'Prompt output truncated to 20,000 characters.',
  missingRequiredArgs: 'Fill in all required arguments.',
  argTooLong: 'Argument exceeds 2,000 characters.',
  previewEmpty: 'Click Preview to expand this prompt.',
}

const copyByLocale: Record<Locale, McpExtrasCopy> = {
  en,
  'pt-BR': ptBR,
  es,
  fr,
  id,
  ja,
  ko,
  th,
  'zh-CN': zhCN,
  'zh-TW': zhTW,
  'es-AR': esAR,
  'pt-PT': ptPT,
  de,
  it,
  pl,
  ru,
  uk,
  hi,
  bn,
  ur,
  gn,
}

export const mcpExtrasCopy = (): McpExtrasCopy => copyByLocale[locale]
