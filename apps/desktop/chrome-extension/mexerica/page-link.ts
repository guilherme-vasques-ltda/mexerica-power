import {
  exportPagePublicKey,
  importPagePublicKey,
  pageVerifier,
  signPageMessage,
} from '../../shared/mexerica/skyberga-chrome-wire.ts'
import { isRecord, opaque } from '../../shared/mexerica/chrome-wire-values.ts'
import { BridgeResponseError, post } from '../bridge-http.ts'

import type { PageCryptoKey, PageWireScope } from '../../shared/mexerica/skyberga-chrome-wire.ts'

type PageKeys = { publicKey: PageCryptoKey; privateKey: PageCryptoKey }
type Request = Pick<PageWireScope, 'request' | 'tabId' | 'documentId' | 'origin'>
type Command = NonNullable<Awaited<ReturnType<ReturnType<typeof pageVerifier>>>>

export async function pairChromePage(
  invitation: string,
  installation: string,
  keys: PageKeys,
  signal: AbortSignal,
  request = post,
) {
  const pieces = /^([1-9]\d{0,4})\.([\w-]{43})$/u.exec(invitation.trim())
  const port = Number(pieces?.[1])

  if (!pieces || port > 65535 || !opaque(installation)) return null
  const pair = await request(
    port,
    'page/pair',
    { secret: pieces[2], installation, publicKey: await exportPagePublicKey(keys.publicKey) },
    undefined,
    signal,
  )

  if (
    !isRecord(pair) ||
    pair.version !== 1 ||
    typeof pair.token !== 'string' ||
    !/^[\w-]{43}$/u.test(pair.token)
  )
    return null
  const peer = await importPagePublicKey(pair.publicKey)

  if (!peer || signal.aborted) return null
  const credential = pair.token
  const accepted = new WeakSet<Command>()
  const seen = new Map<string, number>()
  let paired = true

  return {
    verifier(scope: Request) {
      const verify = pageVerifier(peer, { ...scope, installation, kind: 'command' })

      return async (wire: unknown) => {
        if (!paired) return undefined
        const checked = await verify(wire)
        const now = Date.now()

        if (!paired || !checked || checked.expires <= now) return undefined
        for (const [id, expires] of seen) if (expires <= now) seen.delete(id)
        if (seen.has(checked.commandId)) return undefined
        seen.set(checked.commandId, checked.expires)
        accepted.add(Object.freeze(checked))

        return checked
      }
    },
    poll(abort: AbortSignal) {
      return paired ? request(port, 'page/poll', {}, credential, abort) : Promise.resolve(undefined)
    },
    async answer(command: Command, data: unknown, abort: AbortSignal) {
      if (!paired || abort.aborted || command.expires <= Date.now() || !accepted.delete(command))
        return false
      const wire = await signPageMessage(keys.privateKey, { ...command, kind: 'result', data })

      if (!paired || abort.aborted) return false
      try {
        await request(port, 'page/answer', wire, credential, abort)
      } catch (error) {
        if (error instanceof BridgeResponseError && error.status === 409) return false
        throw error
      }

      return paired
    },
    async disconnect() {
      if (!paired) return
      paired = false
      seen.clear()
      await request(port, 'page/disconnect', {}, credential)
    },
  }
}
