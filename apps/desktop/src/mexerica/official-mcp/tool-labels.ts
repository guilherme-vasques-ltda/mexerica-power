import { t } from '../../i18n/index.ts'

/** The card the server opens before a Bot changes who sees Confluence content or spends credits. */
export function confluenceToolLabel(tool: string): string | null {
  return tool === 'confluence_confirm' ? t('Confirm an action in Confluence') : null
}
