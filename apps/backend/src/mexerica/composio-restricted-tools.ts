import { config } from '@/config'

import { activeComposioAccount } from './composio-connections'
import { canDispatchGenericKey, verifyGenericKeyAccount } from './composio-generic-keys'
import { googleToolkitOpen, migratedCatalogToolkits } from './composio-google-toolkits'
import {
  canDispatchCatalogConnection,
  projectAction,
  projectToolSlug,
  trustedProject,
  verifyProjectAccount,
} from './composio-project-tools'
import {
  braveInputSchema,
  braveQueryAction,
  braveToolSlug,
  canDispatchBrave,
  isMcpOnlyCatalogToolkit,
  verifyBraveAccount,
} from './connector-query-tools'

import type { ComposioConnection, Request } from './composio-connections'

export const reachableCatalogConnection = (
  connection: ComposioConnection,
  projectConnectors = config.byos.mexericaComposioProjectConnectors,
  braveQuery = config.byos.mexericaComposioBraveQuery,
  genericKeys = config.byos.mexericaComposioGenericKeys,
  migrated: readonly string[] = migratedCatalogToolkits(),
) =>
  googleToolkitOpen(connection.toolkit, migrated) &&
  (connection.genericKey
    ? canDispatchGenericKey(connection, genericKeys)
    : connection.toolkit === 'brave_search'
      ? canDispatchBrave(connection, braveQuery)
      : !isMcpOnlyCatalogToolkit(connection.toolkit) &&
        canDispatchCatalogConnection(connection, projectConnectors))

export function restrictedCatalogTool(connection: ComposioConnection) {
  const project = trustedProject(connection)

  if (project)
    return {
      slug: projectToolSlug(project),
      description: 'Read only from this connection’s project',
    }
  if (connection.toolkit === 'brave_search') {
    return {
      slug: braveToolSlug,
      description: 'Search the public web index',
      inputSchema: braveInputSchema,
    }
  }
}

export function restrictedCatalogAction(
  connection: ComposioConnection,
  slug: string,
  args: Record<string, unknown>,
) {
  const project = trustedProject(connection)

  if (project) return projectAction(project, slug, args)
  if (connection.toolkit === 'brave_search') return braveQueryAction(slug, args)
}

export function verifyCatalogAccount(request: Request, connection: ComposioConnection) {
  if (connection.genericKey) return verifyGenericKeyAccount(request, connection)
  const project = trustedProject(connection)

  if (project) return verifyProjectAccount(request, connection, project)
  if (connection.toolkit === 'brave_search') return verifyBraveAccount(request, connection)

  return activeComposioAccount(request, connection)
}
