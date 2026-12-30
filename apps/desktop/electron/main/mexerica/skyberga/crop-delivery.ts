// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { ChatPlace, CropPart } from './panel-chat.ts'
import type { SessionDependencies } from './session-controller.ts'
import type { CreatedTransfer, TransferGroup, PostTransfer } from '../../../fileTransfer/types.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'

type Options = {
  /** The conversation of this session, while the session may still send to it. */
  host: (grant: SkybergaGrant) => ChatPlace | null
  /** Takes the uploaded crop into that conversation. */
  accept: (place: ChatPlace, part: CropPart, cropOnly?: true) => void
  transport: () => Promise<PostTransfer>
  put?: typeof fetch
}
const name = 'Skyberga.png'
const contentType = 'image/png'
const unavailable = () => new Error('Crop delivery unavailable')

// A preview is never an upload.
export function createCropDelivery({ host, accept, transport, put = fetch }: Options) {
  const send: SessionDependencies['confirmCrop'] = async (recipient, bytes, delivery) => {
    const { grant, expiresAt } = delivery
    const { conversationId } = grant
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
        destination.conversationId !== conversationId ||
        recipient.id !== conversationId ||
        !bytes.length ||
        bytes.length > 24 * 1024 * 1024
      )
        throw unavailable()
      const { teamId } = destination
      const check = () => {
        const current = host(grant)

        if (
          signal.aborted ||
          Date.now() >= expiresAt ||
          current?.teamId !== teamId ||
          current.conversationId !== conversationId
        )
          throw unavailable()
      }
      const size = bytes.byteLength

      check()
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
      accept(
        destination,
        {
          type: 'transfer-upload',
          status: 'ready',
          groupId,
          files: [{ fileName: name, size, status: 'ready' }],
        },
        delivery.cropOnly,
      )
    } finally {
      signal.removeEventListener('abort', wipe)
      wipe()
    }
  }

  return { send }
}
