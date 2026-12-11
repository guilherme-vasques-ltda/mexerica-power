// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
//
// The server's side of the WhatsApp bridge on the bot's own computer (MEP-397). The bridge
// program is a separate GPL-3.0 component on that computer; this file only speaks its wire
// over the device tunnel's `whatsapp` stream. There is no token handshake and no session
// vault here: the tunnel is already authenticated by the device credential, the session never
// leaves that computer, and the server keeps only rules, notices and sealed inbox rows it
// cannot open. Events arrive as notices; content is fetched only when asked, over this stream.
import { getConversation } from '@/lib/agent/db'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { DeviceRuntimeSocket } from '@/lib/agent/devices/local-runtime/socket'

import { BridgeClient, BridgeError } from './bridge-client'

import type { BridgeDial, BridgeTransport } from './bridge-wire'
import type { WhatsappNumber } from './numbers'

export type HostRef = { userId: string; deviceId: string; teamId: string }

/** The computer where this bot's WhatsApp lives: the one its conversation is pinned to. */
export async function botHost(
  number: Pick<WhatsappNumber, 'botId' | 'ownerId' | 'teamId'>,
): Promise<HostRef | null> {
  const conversation = await getConversation(number.botId, number.ownerId, number.teamId)
  const runtimeId = conversation?.runtimeId
  const ref = runtimeId ? parseLocalRuntimeId(runtimeId) : undefined

  if (!ref || ref.userId !== number.ownerId) return null

  return { userId: ref.userId, deviceId: ref.deviceId, teamId: number.teamId }
}

/** Whether that computer announced the WhatsApp bridge; an older host never does. */
export async function hostSupportsWhatsapp(ref: HostRef): Promise<boolean> {
  const presence = await runtimePresenceStore().get(ref.userId, ref.deviceId)

  return presence?.status?.whatsappBridge === true
}

/** One bridge stream to the bot's computer, as that computer's owner. */
export function dialHostWhatsapp(ref: HostRef): BridgeDial {
  return async (handlers) => {
    const socket = new DeviceRuntimeSocket(
      {
        userId: ref.userId,
        actorId: ref.userId,
        deviceId: ref.deviceId,
        teamId: ref.teamId,
        purpose: 'whatsapp',
      },
      { bus: tunnelBus(), presence: runtimePresenceStore() },
    )
    let opened = false
    const transport: BridgeTransport = {
      write(data: string) {
        if (!opened) throw new BridgeError('closed', 'host bridge not open yet')
        socket.send(data)
      },
      close() {
        socket.close()
      },
    }

    socket.addEventListener('open', () => {
      opened = true
    })
    socket.addEventListener('message', (event) => {
      if (typeof event.data === 'string') {
        handlers.data(new TextEncoder().encode(event.data))
      }
    })
    socket.addEventListener('close', () => {
      opened = false
      handlers.close()
    })
    void socket.connect()

    // The dial resolves once the stream opens; until then writes are refused as closed.
    await new Promise<void>((resolve, reject) => {
      const onOpen = () => {
        cleanup()
        resolve()
      }
      const onClose = (event: { code?: number }) => {
        cleanup()
        reject(
          new BridgeError(
            event.code === 4400 ? 'capability_missing' : 'host_offline',
            'the bot computer is offline or has no WhatsApp bridge',
          ),
        )
      }
      const cleanup = () => {
        socket.removeEventListener('open', onOpen)
        socket.removeEventListener('close', onClose)
      }

      socket.addEventListener('open', onOpen)
      socket.addEventListener('close', onClose)
      setTimeout(() => {
        cleanup()
        if (!opened) reject(new BridgeError('host_offline', 'the bot computer did not answer'))
      }, 10_000).unref?.()
    })

    return transport
  }
}

/** The host bridge client for one number, starting unauthenticated: the tunnel is the proof. */
export function hostBridgeClient(ref: HostRef, timeoutMs?: number): BridgeClient {
  return new BridgeClient({
    dial: dialHostWhatsapp(ref),
    token: '',
    admit: async () => true,
    timeoutMs,
  })
}
