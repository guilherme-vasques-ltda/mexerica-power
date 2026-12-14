import { randomBytes, timingSafeEqual } from 'node:crypto'

import { publicKeyFromPrivate, unwrapWithInfo, wrapWithInfo } from '../../vault/crypto.ts'

const purpose = Buffer.from('mexerica-mcp-device-possession/v1')

type Scope = {
  userId: string
  teamId: string
  deviceId: string
  botId: string
  sessionId: string
  requestId: string
  grantId: string
  serverId: string
  revision: string
  resource: string
  profile: string
  executionId: string
  actionHash: string
}

type LocalDevice = {
  app: symbol
  scope: Scope
  privateKey: Buffer
  confirmedKey: Buffer
}

function context(scope: Scope, deadline: number) {
  const fields = [
    scope.userId,
    scope.teamId,
    scope.deviceId,
    scope.botId,
    scope.sessionId,
    scope.requestId,
    scope.grantId,
    scope.serverId,
    scope.revision,
    scope.resource,
    scope.profile,
    scope.executionId,
    scope.actionHash,
  ]

  if (
    !fields.every(
      (field) => typeof field === 'string' && field.length > 0 && field.length <= 2048,
    ) ||
    !/^[a-f0-9]{64}$/u.test(scope.actionHash)
  )
    throw new Error('Invalid device request')

  return Buffer.from(JSON.stringify([...fields, deadline]))
}

export function possessionTrial(
  scope: Scope,
  confirmedKey: Buffer,
  app: symbol,
  signal: AbortSignal,
  now: () => number = Date.now,
) {
  const key = Buffer.from(confirmedKey)
  const deadline = now() + 30_000
  const expected = context(scope, deadline)
  const nonce = randomBytes(32)
  const sealed = wrapWithInfo(nonce, purpose, expected, key)
  let claimed = false
  let closed = false
  const timer = setTimeout(close, 30_000)

  timer.unref()
  function close() {
    closed = true
    clearTimeout(timer)
    nonce.fill(0)
    signal.removeEventListener('abort', close)
  }
  if (signal.aborted) close()
  else signal.addEventListener('abort', close, { once: true })

  function current(device: LocalDevice) {
    return (
      !closed &&
      now() < deadline &&
      device.app === app &&
      device.confirmedKey.equals(key) &&
      publicKeyFromPrivate(device.privateKey).equals(key) &&
      context(device.scope, deadline).equals(expected)
    )
  }

  async function answer(
    device: LocalDevice,
    confirmInApp: (bound: Readonly<Scope>) => Promise<boolean>,
  ) {
    if (claimed || closed) return false
    claimed = true
    let proof: Buffer | undefined

    try {
      if (
        !current(device) ||
        !(await confirmInApp(Object.freeze({ ...device.scope }))) ||
        !current(device)
      )
        return false
      proof = unwrapWithInfo(sealed, purpose, context(device.scope, deadline), device.privateKey)

      return current(device) && timingSafeEqual(proof, nonce)
    } catch {
      return false
    } finally {
      proof?.fill(0)
      close()
    }
  }

  return { answer, close }
}
