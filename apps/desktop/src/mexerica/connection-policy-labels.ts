import { t } from '../i18n'
import { nameOf } from '../views/settings/personalCredentials'

import { useCatalogServices } from './composio/use-catalog'

import type { PersonalCredentialProvider } from '../types'
import type { ConnectionEffect, ConnectionPolicyEntry } from './connection-policy-contract'
import type { PolicyLevel, ServiceGroup } from './connection-policy-view'

export const effectLabel = (effect: ConnectionEffect) =>
  ({
    read: t('Read|connectionPermission'),
    create: t('Create|connectionPermission'),
    edit: t('Edit|connectionPermission'),
    delete: t('Delete|connectionPermission'),
  })[effect]

export const levelLabel = (level: PolicyLevel) =>
  ({
    none: t('Nothing|connectionPermission'),
    read: t('Read|connectionPermission'),
    custom: t('Custom|connectionPermission'),
    all: t('Everything|connectionPermission'),
  })[level]

/** The app's own name for a personal account's provider; the slug when it has none. */
const personalName = (service: string) =>
  (nameOf(service as PersonalCredentialProvider) as string | undefined) ?? service

/** The name a search matches before a catalog service's name has loaded: its slug. */
export function searchName(entry: ConnectionPolicyEntry): string {
  if (entry.source === 'personal') return personalName(entry.service)
  if (entry.source === 'mcp') return t('MCP servers')

  return entry.service
}

/** What a group's header calls its service: the catalog's name, the app's own, or the servers. */
export function useServiceName(teamId: string, group: ServiceGroup): string {
  const found = useCatalogServices(
    teamId,
    group.service,
    undefined,
    group.source === 'composio',
  ).data?.items.find((service) => service.slug === group.service)

  if (group.source !== 'composio') return searchName(group.entries[0])

  return found?.name ?? group.service
}
