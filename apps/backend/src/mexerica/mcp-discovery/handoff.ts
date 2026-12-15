import { declarationBytes } from '@/lib/mcp/declaration-budget'

import { DISCOVERY_ROUTE } from './bridge'
import { DISCOVERY_SURFACE, planDeclarationBudget } from './budget'
import { registrationRevision, toolRevision } from './registration'
import { catalogTool } from './tool-search'

import type { CatalogTool } from './tool-search'
import type { AcpHttpMcpServer } from '@/lib/claude-code-preview/openab-acp-session'
import type { McpToolDeclaration } from '@/lib/mcp/declaration-budget'
import type { TeamMcpServer } from '@/lib/mcp/team-servers'

export const DECLARATION_SCAN_BYTES = 512 * 1024

export type CatalogTarget = CatalogTool & {
  serverId: string
  connectionRevision: string
  toolVersion: string
}

export type HandoffCandidate = {
  id: string
  revision: string
  tools: CatalogTarget[]
  eager: AcpHttpMcpServer
  bytes: number
  catalogable: boolean
}

type Declaration = {
  tools: readonly McpToolDeclaration[]
  instructions: string
  truncated?: true
}

export function handoffCandidate(
  server: TeamMcpServer,
  eager: AcpHttpMcpServer,
  declared: Declaration,
  decrypted: readonly string[],
): HandoffCandidate {
  const id = server._id.toHexString()
  const revision = registrationRevision(server)
  const protectedValues = decrypted.flatMap((value) => [value, value.replace(/^Bearer\s+/iu, '')])
  const tools = declared.truncated
    ? []
    : declared.tools.flatMap((entry): CatalogTarget[] => {
        const tool = catalogTool(server.name, entry, protectedValues)

        return tool
          ? [
              {
                ...tool,
                serverId: id,
                connectionRevision: revision,
                toolVersion: toolRevision(entry),
              },
            ]
          : []
      })

  return {
    id,
    revision,
    tools,
    eager,
    bytes: declarationBytes(declared.tools, declared.instructions),
    catalogable: tools.length > 0,
  }
}

export type CatalogHandoff = { register(servers: readonly HandoffCandidate[]): boolean }

export function planCatalogHandoff(
  coreBytes: number,
  candidates: readonly HandoffCandidate[],
  proxy: { baseUrl: string; authorization: string },
  discovery: CatalogHandoff,
) {
  const name = DISCOVERY_SURFACE.serverName
  const collision = candidates.some(({ eager }) => {
    const candidateName = eager.name.toLowerCase()

    return candidateName === name || candidateName.startsWith(`${name}_`)
  })
  const { eager, overflow, bridge } = planDeclarationBudget(coreBytes, candidates)
  const discovered = overflow.filter(({ catalogable }) => catalogable)

  if (collision || !bridge || !discovery.register(discovered)) {
    const legacy = planDeclarationBudget(
      coreBytes,
      candidates.map((server) => ({ ...server, catalogable: false })),
    )

    return { servers: legacy.eager.map((item) => item.eager), omitted: legacy.overflow }
  }
  const catalog: AcpHttpMcpServer = {
    name,
    url: `${proxy.baseUrl.replace(/\/$/u, '')}/${DISCOVERY_ROUTE}`,
    type: 'http',
    headers: [{ name: 'Authorization', value: proxy.authorization }],
  }

  return {
    servers: [...eager.map((item) => item.eager), catalog],
    omitted: overflow.filter(({ catalogable }) => !catalogable),
    notice: `Use \`mcp_search\` to find tools from selected servers that did not fit: ${discovered
      .map((item) => item.eager.name)
      .join(', ')}.`,
  }
}
