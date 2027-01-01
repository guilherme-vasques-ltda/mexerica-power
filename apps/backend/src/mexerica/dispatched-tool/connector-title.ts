// OpenCode joins a connector to its tool, `Linear_create_issue`, with no mark between them. Only the
// session knows the connectors it was given, so the card's title is told apart here.
import type {
  AcpHttpMcpServer,
  OpenAbPermissionHandler,
} from '@/lib/claude-code-preview/openab-acp-session'

/** The title in the form that names both, or undefined when no connector of the session begins it. */
export function connectorTitle(
  title: string,
  servers: readonly Pick<AcpHttpMcpServer, 'name'>[],
): string | undefined {
  if (!/^[\w-]+$/u.test(title) || title.startsWith('mcp__')) return undefined
  const [name] = servers
    .map((server) => server.name)
    .filter((each) => title.startsWith(`${each}_`) && title.length > each.length + 1)
    .toSorted((a, b) => b.length - a.length)

  return name && `mcp__${name}__${title.slice(name.length + 1)}`
}

/** The same handler, told how the card should title a connector's call. Every rule reads the request as it came. */
export function namingConnectors(
  handler: OpenAbPermissionHandler | undefined,
  servers: readonly Pick<AcpHttpMcpServer, 'name'>[],
): OpenAbPermissionHandler | undefined {
  return (
    handler &&
    ((request) => {
      const cardTitle = connectorTitle(request.toolCall.title ?? '', servers)

      return handler(cardTitle ? { ...request, cardTitle } : request)
    })
  )
}
