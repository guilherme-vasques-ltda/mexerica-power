/** An upload that stopped because the connection did; it survives the IPC boundary as text (MEP-725). */
export const UPLOAD_OFFLINE = 'mexerica_upload_offline'

export const isUploadOffline = (error: unknown) =>
  error instanceof Error && error.message.includes(UPLOAD_OFFLINE)
