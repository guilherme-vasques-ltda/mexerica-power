import { t } from '../../i18n/index.ts'

import type { MintlifySearchState } from '../../types/mcp-servers'

/** The one address this connector reads: Mintlify's own public documentation. */
export const MINTLIFY_SEARCH_ENDPOINT = 'https://www.mintlify.com/docs/mcp'

export const mintlifySearchDescription = () =>
  t('Search the public Mintlify documentation. Read only.')

/** What a person does about a server Bots cannot search with; empty when there is nothing to do. */
export const mintlifyProblem = (state: MintlifySearchState | undefined) =>
  state === 'header'
    ? t(
        'This address was added with a header, so Bots cannot use it. Remove the header from the server.',
      )
    : state === 'address'
      ? t('Bots cannot use this address. Edit the server and use {address}.', {
          address: MINTLIFY_SEARCH_ENDPOINT,
        })
      : state === 'off'
        ? t('The Mintlify search is off on this server. Ask whoever manages it to turn it on.')
        : ''
