export type WindowCaptureSource = {
  id: string
  name: string
  thumbnail: string
  appIcon: string | null
}

export type WindowCaptureListResult =
  { ok: true; sources: WindowCaptureSource[] } | { ok: false; reason: 'permission' | 'failed' }

export type WindowCaptureCaptureResult =
  | { ok: true; bytes: Uint8Array; name: string }
  | { ok: false; reason: 'permission' | 'stale' | 'empty' | 'failed' }

export type WindowCapturePayload =
  { ok: true; bytes?: Uint8Array; text?: string; count?: number } | { ok: false; reason?: string }
