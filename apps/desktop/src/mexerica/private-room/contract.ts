// Private conversations (MEP-396 pilot) on the renderer side: text only.
// The main process holds the device key and every room key; the renderer
// only asks main to create, send and read, and receives opened text.
export type PrivateRole = 'user' | 'assistant'
export type PrivateMessage = { role: PrivateRole; text: string }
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
    confirmed: boolean,
  ): Promise<PrivateCreated>
  mexericaPrivateSend(room: string, text: string): Promise<{ ok: true }>
  mexericaPrivateRead(room: string, after: number): Promise<PrivateRead>
}
