// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'
import { HOST_IPC } from './host-wire.ts'
import type { CropOffer, HostEvent } from './host-wire.ts'
import type { SessionDependencies } from './session-controller.ts'
import type { CreatedTransfer, TransferGroup, PostTransfer } from '../../../fileTransfer/types.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'

type Host = { teamId: string; frame: { send: (channel: string, event: HostEvent) => void } }
type Options = {
  host: (grant: SkybergaGrant) => Host | null
  transport: () => Promise<PostTransfer>
  put?: typeof fetch
}
const name = 'Skyberga.png'
const contentType = 'image/png'
const unavailable = () => new Error('Crop delivery unavailable')

// Only the conversation attachment ID crosses IPC. A preview is never an upload.
export function createCropDelivery({ host, transport, put = fetch }: Options) {
  const pending = new Map<string, { type: CropOffer['type']; finish: (ok: boolean) => void }>()

  function ask(
    frame: Host['frame'],
    event: HostEvent & { request: CropOffer },
    signal: AbortSignal,
  ) {
    signal.throwIfAborted()

    return new Promise<void>((resolve, reject) => {
      const { id, type } = event.request
      const finish = (ok: boolean) => {
        pending.delete(id)
        signal.removeEventListener('abort', cancel)
        if (ok) resolve()
        else reject(unavailable())
      }
      const cancel = () => finish(false)

      pending.set(id, { type, finish })
      signal.addEventListener('abort', cancel, { once: true })
      try {
        frame.send(HOST_IPC, event)
      } catch {
        cancel()
      }
    })
  }

  const send: SessionDependencies['confirmCrop'] = async (recipient, bytes, delivery) => {
    const { grant, selectionId, expiresAt } = delivery
    const { sessionId, conversationId, generation } = grant
    const wipe = () => bytes.fill(0)
    const signal = AbortSignal.any([
      delivery.signal,
      AbortSignal.timeout(Math.max(0, Math.min(30000, expiresAt - Date.now()))),
    ])

    signal.addEventListener('abort', wipe, { once: true })
    try {
      const destination = host(grant)

      if (
        !destination ||
        recipient.id !== conversationId ||
        !bytes.length ||
        bytes.length > 24 * 1024 * 1024
      )
        throw unavailable()
      const { teamId, frame } = destination
      const scope = { teamId, sessionId, conversationId }
      const check = () => {
        const current = host(grant)

        if (
          signal.aborted ||
          Date.now() >= expiresAt ||
          current?.teamId !== teamId ||
          current.frame !== frame
        )
          throw unavailable()
      }
      const size = bytes.byteLength

      check()
      await ask(
        frame,
        { ...scope, request: { type: 'cropCheck', id: randomUUID(), generation, selectionId } },
        AbortSignal.any([signal, AbortSignal.timeout(2000)]),
      )
      const post = await transport()

      check()
      const created = await post<CreatedTransfer>(teamId, conversationId, '', {
        direction: 'upload',
        files: [{ fileName: name, relPath: name, size, contentType }],
      })

      check()
      const { groupId, files } = created
      const item = files[0]

      if (
        !/^[a-f0-9]{24}$/.test(groupId) ||
        files.length !== 1 ||
        item?.relPath !== name ||
        item.fileName !== name ||
        new URL(item.uploadUrl).protocol !== 'https:'
      )
        throw unavailable()
      const response = await put(item.uploadUrl, {
        method: 'PUT',
        body: bytes as Uint8Array<ArrayBuffer>,
        headers: { 'Content-Type': contentType },
        redirect: 'error',
        signal,
      })

      wipe()
      check()
      if (!response.ok) throw unavailable()
      const group = await post<TransferGroup>(teamId, conversationId, '/' + groupId + '/finalize')
      const file = group.files[0]

      check()
      if (
        group.groupId !== groupId ||
        group.status !== 'ready' ||
        group.files.length !== 1 ||
        file?.id !== item.id ||
        file.fileName !== name ||
        file.size !== size ||
        file.status !== 'ready'
      )
        throw unavailable()
      await ask(
        frame,
        {
          ...scope,
          request: { type: 'cropReady', id: randomUUID(), generation, selectionId, groupId, size },
        },
        signal,
      )
      check()
    } finally {
      signal.removeEventListener('abort', wipe)
      wipe()
    }
  }

  /** True when the conversation has just taken the crop itself, and not only agreed to receive it. */
  function ack(id: string, accepted: boolean) {
    const offer = pending.get(id)

    offer?.finish(accepted)

    return accepted && offer?.type === 'cropReady'
  }

  return { send, ack }
}
