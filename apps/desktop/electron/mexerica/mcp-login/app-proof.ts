import { publicKeyFromPrivate, unwrapWithInfo } from '../../vault/crypto.ts'

const purpose = Buffer.from('mexerica-mcp-device-possession/v1')

type Scope = {
  productOrigin: string
  userId: string
  teamId: string
  appSessionId: string
  installationId: string
  deviceId: string
  botId: string
  sessionId: string
  requestId: string
  executionId: string
  grantId: string
  serverId: string
  revision: string
  resource: string
  issuer: string
  scopes: string[]
  profile: string
  fingerprint: string
  actionHash: string
  replicaId: string
}
type Packet = { id: string; deadline: number; sealed: string }

function aad(c: Scope, id: string, deadline: number) {
  return Buffer.from(
    JSON.stringify([
      id,
      deadline,
      c.productOrigin,
      c.userId,
      c.teamId,
      c.appSessionId,
      c.installationId,
      c.deviceId,
      c.botId,
      c.sessionId,
      c.requestId,
      c.executionId,
      c.grantId,
      c.serverId,
      c.revision,
      c.resource,
      c.issuer,
      c.scopes,
      c.profile,
      c.fingerprint,
      c.actionHash,
      c.replicaId,
    ]),
  )
}

export function appProofResponder() {
  const seen = new Map<string, number>()

  async function answer(
    packet: Packet,
    local: {
      current: () => Scope | null
      confirmedKey: Buffer
      unlock: () => Promise<Buffer>
      confirmInMain: (context: Scope) => Promise<boolean>
      signal: AbortSignal
      send: (id: string, proof: string) => Promise<void>
    },
  ) {
    const { id, deadline, sealed } = packet
    const now = Date.now()

    for (const [key, expiry] of seen) if (expiry <= now) seen.delete(key)
    if (
      local.signal.aborted ||
      !Number.isSafeInteger(deadline) ||
      deadline <= now ||
      deadline > now + 30_000 ||
      !/^[a-f0-9-]{36}$/u.test(id) ||
      seen.has(id) ||
      seen.size >= 128 ||
      !/^[A-Za-z0-9+/]{107}=$/u.test(sealed)
    )
      return false
    seen.set(id, deadline)
    const scope = local.current()

    if (!scope) return false
    const bound = aad(scope, id, deadline)
    const current = () => {
      const context = local.current()

      return (
        !local.signal.aborted &&
        deadline > Date.now() &&
        context &&
        aad(context, id, deadline).equals(bound)
      )
    }

    try {
      if (!(await local.confirmInMain(structuredClone(scope))) || !current()) return false
      const privateKey = await local.unlock()

      if (!current() || !publicKeyFromPrivate(privateKey).equals(local.confirmedKey)) return false
      const proof = unwrapWithInfo(sealed, purpose, bound, privateKey)

      try {
        if (proof.length !== 32 || !current()) return false
        await local.send(id, proof.toString('base64url'))

        return true
      } finally {
        proof.fill(0)
      }
    } catch {
      return false
    }
  }

  return { answer }
}
