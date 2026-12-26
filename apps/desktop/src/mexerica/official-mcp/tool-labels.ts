import { t } from '../../i18n/index.ts'

export function officialApprovalLabel(tool: string): string | null {
  if (tool === 'googlesheets_confirm') return t('Confirm an action in Google Sheets')

  return tool === 'confluence_confirm' ? t('Confirm an action in Confluence') : null
}
