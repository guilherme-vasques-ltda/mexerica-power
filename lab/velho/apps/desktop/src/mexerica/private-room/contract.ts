// Private conversations (MEP-396 pilot) on the renderer side: text only.
// The main process holds the device key and every room key; the renderer
// only asks main to create, send and read, and receives opened text.
export type PrivateRole = 'user' | 'assistant'
/** `unavailable`: the Bot's computer had no agent to ask; the app says so in the person's language. */
export type PrivateMessage = { role: PrivateRole; text: string; unavailable?: true }
export type PrivateCapabilities = { privateRooms: boolean }
export type PrivateRead = { messages: PrivateMessage[]; nextAfter: number; bad: number }
export type PrivateHost = {
  deviceId: string
  name: string
  fingerprint: string
  needsConfirmation: boolean
}
export type PrivateCreated = { room: string }

/** The private-room part of window.api (electron/mexerica/private-room-preload.ts). */
export type PrivateRoomWindowApi = {
  mexericaPrivateCapabilities(): Promise<PrivateCapabilities>
  mexericaPrivateHost(botRuntimeId?: string): Promise<PrivateHost>
  mexericaPrivateCreate(
    botSessionId: string,
    botRuntimeId: string | undefined,
    /** The host device and fingerprint shown to the person, when they confirmed a first host. */
    confirmed?: { deviceId: string; fingerprint: string },
  ): Promise<PrivateCreated>
  mexericaPrivateSend(room: string, text: string): Promise<{ ok: true }>
  mexericaPrivateRead(room: string, after: number): Promise<PrivateRead>
}
