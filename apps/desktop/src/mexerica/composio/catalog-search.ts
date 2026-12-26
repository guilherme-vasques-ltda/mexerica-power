import { credentialsFor, PERSONAL_CATEGORY } from '../../views/settings/personalAccounts'
import { PERSONAL_CONNECTORS, nameOf } from '../../views/settings/personalCredentials'

import type { PersonalCredential, PersonalCredentialProvider } from '../../types'
import type { CatalogCategory } from '../../views/addIntegrationCatalog'
import type { IntegrationPlatformRow } from '../../views/cloud/team-home-bind'

/** Search the accounts already visible to this member, scoped to the selected team. */
export function catalogSearch(
  catalog: readonly CatalogCategory[],
  terms: string[],
  rows: readonly IntegrationPlatformRow[],
  accountNames: (key: string) => string,
  credentials: PersonalCredential[] | null,
  teamId: string,
) {
  const logins = (provider: PersonalCredentialProvider) =>
    credentialsFor(credentials, provider, teamId)
      .map((c) => c.login)
      .join(' ')
  const personal = PERSONAL_CONNECTORS.filter(({ provider, keywords, summary }) => {
    const category = catalog.find((c) => c.id === PERSONAL_CATEGORY[provider])
    const words =
      `${nameOf(provider)} ${provider} personal ${keywords} ${summary} ${category?.title ?? ''} ${logins(provider)} ${accountNames(provider)}`.toLowerCase()

    return terms.every((term) => words.includes(term))
  })
  const searchable = terms.length
    ? catalog.map((category) => ({
        ...category,
        items: category.items.map((item) => {
          const accounts = rows
            .filter((row) => row.provider === item.key)
            .map((row) => row.account)
            .join(' ')
          const own = item.key === 'github' || item.key === 'linear' ? logins(item.key) : ''

          return {
            ...item,
            haystack: `${item.haystack} ${accounts} ${own} ${accountNames(item.key)}`.toLowerCase(),
          }
        }),
      }))
    : catalog

  return { personal, searchable }
}
