// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AVAILABLE_CATALOG } from '../addIntegrationCatalog.ts'

import type { AddIntegrationKey, CatalogCategory, CatalogItem } from '../addIntegrationCatalog'
import type { PersonalConnector } from '../settings/personalCredentials'

// The connectors most teams add first. An empty search suggests these ahead of
// the rest of the catalog.
const POPULAR: readonly AddIntegrationKey[] = [
  'github',
  'aws',
  'gcp',
  'linear',
  'slack',
  'grafana',
  'sentry',
  'notion',
  'cloudflare',
  'jira',
]

const SUGGESTION_LIMIT = 8

/** The words of a search, folded the way catalog haystacks are. */
export function searchTerms(filter: string): string[] {
  return filter.trim().toLowerCase().split(/\s+/).filter(Boolean)
}

export function withVisibleConnectors(
  catalog: readonly CatalogCategory[],
  terms: readonly string[],
  personal: readonly PersonalConnector[],
) {
  return matchingConnectorCategories(terms, catalog)
    .map((category) => ({
      ...category,
      personalItems: personal.filter(
        ({ provider }) =>
          (category.id === 'messaging' && provider === 'gmail') ||
          (category.id === 'document' && provider === 'google-drive') ||
          (category.id === 'project-management' && provider === 'google-calendar'),
      ),
    }))
    .filter((category) => category.items.length > 0 || category.personalItems.length > 0)
}

export function matchingConnectorCategories(
  terms: readonly string[],
  catalog: readonly CatalogCategory[] = AVAILABLE_CATALOG,
): CatalogCategory[] {
  return catalog.map((category) => ({
    ...category,
    items: category.items.filter((item) => terms.every((term) => item.haystack.includes(term))),
  }))
}

/**
 * What the search field's dropdown lists. With nothing typed: connectors the
 * team has not added yet, popular first. While typing: every match, installed
 * or not, in catalog order.
 */
export function connectorSuggestions(
  filter: string,
  installed: ReadonlySet<string>,
  catalog: readonly CatalogCategory[] = AVAILABLE_CATALOG,
): CatalogItem[] {
  const terms = searchTerms(filter)
  const items = matchingConnectorCategories(terms, catalog).flatMap((category) => category.items)

  if (terms.length > 0) return items.slice(0, SUGGESTION_LIMIT)
  const rank = (item: CatalogItem) => {
    const index = POPULAR.indexOf(item.key)

    return index === -1 ? POPULAR.length : index
  }

  return items
    .filter((item) => !installed.has(item.key))
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, SUGGESTION_LIMIT)
}
