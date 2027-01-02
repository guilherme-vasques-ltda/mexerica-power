import type { TeamMcpServer } from '../../types/mcp-servers'

export const ownerLoginEnabled = false

export type Origin = {
  userId: string
  teamId: string
  deviceId: string
  sessionId: string
  requestId: string
  botId: string
}
type Server = Pick<TeamMcpServer, 'url' | 'name' | 'id' | 'updatedAt' | 'headers'>
type Provider = { resource: string; issuer: string; scopes: string[] }
type Plan = Provider & { name: string; existing: boolean }
type Binding = Origin & Provider & { serverId: string; revision: string }
type Grant = Binding & { id: string; fingerprint: string }
type Verification = 'available' | 'authorization_required' | 'denied' | 'unavailable'
type Outcome = Exclude<Verification, 'available'> | 'closed' | 'applied'

export type OwnerChannel = {
  current(origin: Origin): Promise<boolean>
  discover(input: string, signal: AbortSignal): Promise<Provider>
  list(teamId: string): Promise<Server[]>
  register(origin: Origin, plan: Plan): Promise<Server>
  authorize(
    binding: Binding,
    signal: AbortSignal,
  ): Promise<{ id: string; scopes: string[]; fingerprint: string }>
  verify(grant: Grant, signal: AbortSignal): Promise<Verification>
  commit(grant: Grant): Promise<boolean>
  discard(grant: Grant): Promise<void>
}

function clean(raw: string) {
  const url = URL.parse(raw)

  if (
    url?.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    /[?#\\\s]/u.test(raw) ||
    raw.length > 2048
  )
    throw new Error('Invalid MCP URL')

  return url
}

function match(servers: Server[], resource: string): Server | undefined {
  const found = servers.filter((s) => URL.parse(s.url)?.href === resource)

  if (found.length > 1 || found[0]?.headers.length)
    throw new Error('Choose an unambiguous server without shared headers')

  return found[0]
}

function suggested(url: URL, servers: Server[]) {
  const used = new Set(servers.map((s) => s.name.toLowerCase()))
  const stem = url.hostname
    .replace(/[^A-Za-z0-9]+/gu, '-')
    .replace(/^-|-$/gu, '')
    .slice(0, 56)
  const base = !stem || /^nuphos-(tools|credentials)$/iu.test(stem) ? 'my-mcp' : stem
  let name = base
  let suffix = 2

  while (used.has(name)) name = `${base}-${String(suffix++)}`

  return name
}

export function ownerCard(source: Origin, channel: OwnerChannel) {
  const origin = Object.freeze({ ...source })
  const controller = new AbortController()
  const { signal } = controller
  let ready: { plan: Plan; server?: Server } | undefined
  let started = false
  const live = async () =>
    !signal.aborted &&
    origin.botId === origin.sessionId &&
    (await channel.current(origin)) &&
    !signal.aborted

  async function prepare(input: string): Promise<Plan> {
    if (started) throw new Error('MCP card unavailable')
    started = true
    if (!(await live())) throw new Error('MCP card unavailable')
    const chosen = clean(input.trim())
    const metadata = await channel.discover(chosen.origin, signal)
    const target = clean(metadata.resource)
    const scopes = metadata.scopes.filter((scope) => /^(?:[\w.-]+:)*read$/u.test(scope))

    if (
      chosen.origin !== metadata.issuer ||
      target.origin !== chosen.origin ||
      scopes.length === 0 ||
      new Set(scopes).size !== scopes.length ||
      !(await live())
    )
      throw new Error('Unsupported MCP provider')
    const servers = await channel.list(origin.teamId)
    const server = match(servers, target.href)
    const plan = {
      issuer: chosen.origin,
      resource: target.href,
      scopes,
      name: server?.name ?? suggested(target, servers),
      existing: Boolean(server),
    }

    if (!(await live())) throw new Error('MCP card closed')
    ready = structuredClone({ plan, server })

    return plan
  }

  async function confirm(): Promise<Outcome> {
    const pending = ready

    ready = undefined
    if (!pending) return 'closed'
    let grant: Grant | undefined

    try {
      if (!(await live())) return 'closed'
      const { plan } = pending
      const existing = match(await channel.list(origin.teamId), plan.resource)

      if (
        existing?.id !== pending.server?.id ||
        existing?.updatedAt !== pending.server?.updatedAt ||
        !(await live())
      )
        return 'closed'
      const server = existing ?? (await channel.register(origin, structuredClone(plan)))

      if (
        server.url !== plan.resource ||
        server.name !== plan.name ||
        server.headers.length ||
        !(await live())
      )
        return 'closed'
      const binding = {
        ...origin,
        resource: plan.resource,
        issuer: plan.issuer,
        scopes: plan.scopes,
        serverId: server.id,
        revision: server.updatedAt,
      }
      const accepted = await channel.authorize(structuredClone(binding), signal)

      grant = { ...binding, id: accepted.id, fingerprint: accepted.fingerprint }
      if (
        !accepted.id ||
        !/^[a-f0-9]{64}$/u.test(accepted.fingerprint) ||
        accepted.scopes.length !== plan.scopes.length ||
        !plan.scopes.every((s) => accepted.scopes.includes(s))
      )
        return 'denied'
      if (!(await live())) return 'closed'
      const status = await channel.verify(grant, signal)

      if (status !== 'available') return status
      if (!(await live()) || !(await channel.commit(grant))) return 'closed'
      grant = undefined

      return 'applied'
    } catch {
      return 'unavailable'
    } finally {
      if (grant) await channel.discard(grant).catch(() => {})
    }
  }

  return { prepare, confirm, cancel: () => controller.abort() }
}
