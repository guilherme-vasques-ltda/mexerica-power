import { t } from '../../i18n/index.ts'

/** What the chat shows while a Bot researches, in the app's language. */
export function researchToolLabel(tool: string): string | null {
  switch (tool) {
    case 'research_search':
      return t('Search the web')
    case 'research_read_page':
      return t('Read a web page')
    default:
      return null
  }
}
