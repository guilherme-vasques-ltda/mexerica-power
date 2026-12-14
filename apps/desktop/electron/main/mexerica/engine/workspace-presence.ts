import { createPublicKey, randomBytes, verify } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

import { editPath, specialTarget } from './workspace-edit-policy-path.ts'

type Effect = { ownerTurn: boolean; ownDevice: boolean } & (
  | { kind: 'vault' | 'account' | 'connection' }
  | { kind: 'command'; externalNetwork: boolean }
  | { kind: 'file'; path: string; executable: boolean }
)
type Request = { owner: string; hash: string; summary: string }
type Signer = {
  publicKey: () => Buffer
  sign: (message: Buffer, summary: string) => Promise<Buffer>
  cancel: () => void
}

export function needsSystem(effect: Effect, driver: boolean) {
  if (driver || !effect.ownerTurn || !effect.ownDevice) return true
  if (effect.kind === 'command') return effect.externalNetwork
  if (effect.kind !== 'file' || effect.executable) return true
  const parts = editPath(effect.path)

  return !parts || specialTarget(parts)
}

export function workspacePresence(signer: Signer) {
  const point = signer.publicKey()

  if (point.length !== 65 || point[0] !== 4) throw new Error('System approval unavailable.')
  const key = createPublicKey({
    key: {
      kty: 'EC',
      crv: 'P-256',
      x: point.subarray(1, 33).toString('base64url'),
      y: point.subarray(33).toString('base64url'),
    },
    format: 'jwk',
  })
  const pending = new WeakMap<
    object,
    {
      request: Request
      message: Buffer
      signature: Buffer
      stop: AbortSignal
    }
  >()
  let busy = false

  async function ask(request: Request, signal: AbortSignal) {
    signal.throwIfAborted()
    const { owner, hash, summary } = request

    if (busy || !owner || !summary || !/^[a-f0-9]{64}$/u.test(hash))
      throw new Error('System approval unavailable.')
    busy = true
    const stop = AbortSignal.any([signal, AbortSignal.timeout(45000)])
    const message = Buffer.from(
      JSON.stringify([
        'workspace-confirm-v1',
        owner,
        hash,
        summary,
        randomBytes(32).toString('hex'),
      ]),
    )
    const cancel = () => signer.cancel()

    stop.addEventListener('abort', cancel, { once: true })
    try {
      const signature = await signer.sign(Buffer.from(message), summary)

      stop.throwIfAborted()
      const proof = Object.freeze({})

      pending.set(proof, {
        request: { owner, hash, summary },
        message,
        signature: Buffer.from(signature),
        stop,
      })

      return proof
    } finally {
      stop.removeEventListener('abort', cancel)
      busy = false
    }
  }

  function consume(proof: object, request: Request) {
    const record = pending.get(proof)

    pending.delete(proof)
    if (!record || record.stop.aborted || !isDeepStrictEqual(request, record.request)) return false

    return verify('sha256', record.message, key, record.signature)
  }

  return { ask, consume }
}
