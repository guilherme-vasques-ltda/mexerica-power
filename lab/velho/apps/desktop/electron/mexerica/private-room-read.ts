// Reading a private room (MEP-396): the packets after a position, each opened
// with the room key here in main; one that does not open is counted, never shown.
import { HOST_NOT_WIRED, openMessage } from './private-room.ts'

import type { PrivateMessage, PrivateRead, PrivateRequest, PrivateRole } from './private-room.ts'

const record = (raw: unknown): Record<string, unknown> =>
  typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}

function listOf(raw: unknown, field: string): unknown[] {
  if (Array.isArray(raw)) return raw
  const body = record(raw)[field]

  return Array.isArray(body) ? body : []
}

type PacketItem = { packet: string; seq?: number; senderDeviceId?: string; kind?: string }

function parsePackets(raw: unknown): PacketItem[] {
  const items: PacketItem[] = []

  for (const item of listOf(raw, 'packets')) {
    if (typeof item === 'string') items.push({ packet: item })
    else {
      const entry = record(item)

      if (typeof entry.packet === 'string')
        items.push({
          packet: entry.packet,
          ...(typeof entry.seq === 'number' ? { seq: entry.seq } : {}),
          ...(typeof entry.senderDeviceId === 'string'
            ? { senderDeviceId: entry.senderDeviceId }
            : {}),
          ...(typeof entry.kind === 'string' ? { kind: entry.kind } : {}),
        })
    }
  }

  return items
}

/**
 * Whose packet it is: the kind the server checked (a host packet comes only
 * from the host vault device), or the sender for an old server. With the Bot
 * on this computer both sides share this device, so the kind decides.
 */
function roleOf(item: PacketItem, myDeviceId: string): PrivateRole {
  if (item.kind === 'host') return 'assistant'
  if (item.kind === 'user') return 'user'

  return item.senderDeviceId === myDeviceId ? 'user' : 'assistant'
}

const opened = (role: PrivateRole, text: string): PrivateMessage =>
  role === 'assistant' && text === HOST_NOT_WIRED
    ? { role, text: '', unavailable: true }
    : { role, text }

/** Packets after `after`, opened; one that does not open is counted, never shown. */
export async function readRoom(
  request: PrivateRequest,
  room: string,
  key: Buffer,
  after: number,
  myDeviceId: string,
): Promise<PrivateRead> {
  const items = parsePackets(
    await request(
      'GET',
      `/mexerica-private/rooms/${encodeURIComponent(room)}/packets?after=${String(after)}`,
    ),
  )
  const messages: PrivateMessage[] = []
  let bad = 0

  for (const item of items) {
    try {
      const text = openMessage(key, room, item.packet)

      messages.push(opened(roleOf(item, myDeviceId), text))
    } catch {
      bad += 1
    }
  }
  const seqs = items.flatMap((item) => (item.seq === undefined ? [] : [item.seq]))

  return {
    messages,
    // The server returns seq > after, so the next read resumes AT the last seq.
    nextAfter: seqs.length ? Math.max(...seqs) : after,
    bad,
  }
}
