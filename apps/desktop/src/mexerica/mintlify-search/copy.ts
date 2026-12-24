import { t } from '../../i18n/index.ts'

/** The one address this connector reads: Mintlify's own public documentation. */
export const MINTLIFY_SEARCH_ENDPOINT = 'https://www.mintlify.com/docs/mcp'

export const mintlifySearchDescription = () =>
  t('Search the public Mintlify documentation. Read only.')
