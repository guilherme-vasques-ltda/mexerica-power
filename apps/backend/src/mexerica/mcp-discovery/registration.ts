import { createHash } from 'node:crypto'

import type { McpToolDeclaration } from '@/lib/mcp/declaration-budget'
import type { TeamMcpServer } from '@/lib/mcp/team-servers'

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (!value || typeof value !== 'object') return value

  return Object.fromEntries(
    Object.entries(value)
      .sort(
        ([left], [right]) =>
          left.localeCompare(right, 'en-US') || Number(left > right) - Number(left < right),
      )
      .map(([key, field]) => [key, canonical(field)]),
  )
}

function digest(value: unknown) {
  return createHash('sha256')
    .update(JSON.stringify(canonical(value)))
    .digest('hex')
}

export const registrationRevision = (server: TeamMcpServer) =>
  digest([
    server._id.toHexString(),
    server.teamId,
    server.name,
    server.url,
    server.headers.map(({ name, value }) => [name.toLowerCase(), value]),
    server.mexericaQueryRevision,
  ])

export const toolRevision = ({
  name,
  description,
  inputSchema,
  outputSchema,
}: McpToolDeclaration) => digest([name, description, inputSchema, outputSchema])
