const LIMITED_TOKEN_ENDPOINTS = new Set(['/mcp', '/selected-credentials'])
const PROVIDER_ROUTE =
  /^\/[a-z0-9-]+-(?:accounts|projects|integrations|instances|workspaces|sites|clients|providers)\/[^/]+\/./u

export function limitedTokenPathAllowed(path: string): boolean {
  const suffix = /^(?:\/agent-sessions)?\/[^/]+\/teams\/[^/]+(\/.*)$/u.exec(path)?.[1]

  return (
    suffix !== undefined && (LIMITED_TOKEN_ENDPOINTS.has(suffix) || PROVIDER_ROUTE.test(suffix))
  )
}

export function validRoutineConnections(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= 16 &&
    new Set(value).size === value.length &&
    value.every(
      (provider) => typeof provider === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(provider),
    )
  )
}

export function packageRoutinePath(
  {
    sid,
    tid,
    routineConnections,
  }: { sid: string; tid: string; routineConnections?: readonly string[] },
  path: string | undefined,
) {
  if (!path) return false
  const tools = `/${sid}/teams/${tid}/mcp-tools`

  if (path === tools || path === `/agent-sessions${tools}`) return true
  const base = `/teams/${tid}/composio-catalog-actions/`

  return (
    Boolean(routineConnections?.length) &&
    path.startsWith(base) &&
    /^(?:connections|search|execute|actions\/[^/]+)$/u.test(path.slice(base.length))
  )
}

export function validPackageRoutine(
  claims: Parameters<typeof packageRoutinePath>[0] & { tky?: string; tor?: string },
  path: string | undefined,
) {
  return (
    validRoutineConnections(claims.routineConnections) &&
    Boolean(claims.tky) &&
    claims.tor === 'trigger' &&
    packageRoutinePath(claims, path)
  )
}
