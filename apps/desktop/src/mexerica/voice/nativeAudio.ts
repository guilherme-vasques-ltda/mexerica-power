// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { api } from '../../api'

import type { SessionConfigState } from '../../api/session-config-types'

type ModelOptionMetadata = {
  value: string
  name: string
  description?: string
  supportsAudio?: unknown
  inputModalities?: unknown
}

export type NativeAudioRecording = {
  filename: string
  bytes: Uint8Array
  contentType: string
}

/**
 * Returns true ONLY when the currently selected model explicitly advertises
 * native audio input support in its metadata (`supportsAudio === true` or
 * `inputModalities` containing `'audio'`). Never guesses from model names.
 */
export function modelSupportsNativeAudio(config: SessionConfigState | null | undefined): boolean {
  if (!config?.options?.length) return false
  const modelOption = config.options.find((opt) => opt.kind === 'model')

  if (!modelOption) return false
  const active = modelOption.options.find((opt) => opt.value === modelOption.currentValue) as
    ModelOptionMetadata | undefined

  if (!active) return false
  if (active.supportsAudio === true) return true
  if (
    Array.isArray(active.inputModalities) &&
    active.inputModalities.some(
      (modality) => typeof modality === 'string' && modality.toLowerCase() === 'audio',
    )
  )
    return true

  return false
}

/**
 * Persists a recorded audio buffer as a composer attachment using the existing
 * pasted-attachment IPC helper. Returns the saved file path, or null on failure
 * so callers can fall back transparently to transcription.
 */
export async function saveNativeAudioRecording(
  recording: NativeAudioRecording,
  save: typeof api.savePastedAttachments = api.savePastedAttachments,
): Promise<string | null> {
  if (recording.bytes.byteLength === 0) return null
  try {
    const buffer = recording.bytes.buffer.slice(
      recording.bytes.byteOffset,
      recording.bytes.byteOffset + recording.bytes.byteLength,
    ) as ArrayBuffer
    const saved = await save({
      paths: [],
      files: [
        {
          name: recording.filename,
          type: recording.contentType,
          bytes: buffer,
        },
      ],
    })
    const first = saved[0]

    return typeof first === 'string' && first.length > 0 ? first : null
  } catch {
    return null
  }
}
