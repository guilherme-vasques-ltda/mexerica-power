/** A private server, so the owner's own OpenCode background service is neither used nor started. */
export const OPENCODE_AUTH_LIST = ['auth', 'list', '--standalone', '--format', 'json']

type Integration = { id?: unknown; name?: unknown; connections?: unknown[] }

/** What `read` finds in the `auth list` output; undefined for a 1.x CLI, which prints its help. */
function fromAuthList<T>(output: string, read: (list: Integration[]) => T): T | undefined {
  try {
    const integrations: unknown = JSON.parse(output)

    return Array.isArray(integrations) ? read(integrations as Integration[]) : undefined
  } catch {
    return undefined
  }
}

/**
 * OpenCode answers on OpenCode Zen's free models with no provider connected, so it is always
 * signed in. OpenCode 2.x's `auth list` names the first connected integration as the account;
 * 1.x rejects the flags and names none.
 */
export function parseOpenCodeAuthList(output: string): { loggedIn: true; account?: string } {
  const account = fromAuthList(
    output,
    (list) => list.find((integration) => integration.connections?.length)?.name,
  )

  return typeof account === 'string' ? { loggedIn: true, account } : { loggedIn: true }
}

/** Whether `auth list` names a connected provider; undefined when it cannot be read, as from 1.x. */
export function openCodeConnected(output: string): boolean | undefined {
  return fromAuthList(output, (list) =>
    list.some((integration) => Boolean(integration.connections?.length)),
  )
}

/**
 * The credentials `auth list` names, as OpenCode 2.x's `auth logout` takes them: each
 * integration's connections of the credential kind. Anything it cannot read names none.
 */
export function openCodeCredentials(output: string): { integration: string; credential: string }[] {
  return (
    fromAuthList(output, (list) =>
      list.flatMap(({ id, connections }) =>
        typeof id === 'string' && Array.isArray(connections)
          ? (connections as { type?: unknown; id?: unknown }[]).flatMap((connection) =>
              connection.type === 'credential' && typeof connection.id === 'string'
                ? [{ integration: id, credential: connection.id }]
                : [],
            )
          : [],
      ),
    ) ?? []
  )
}

/** Removes one credential through a private server; off a terminal it must be named. */
export const openCodeLogout = (integration: string, credential: string) => [
  'auth',
  'logout',
  integration,
  credential,
  '--standalone',
]
