import type { VisionMime } from '../../../shared/mexerica/vision-image.ts'

export { MAX_VISION_BYTES } from '../../../shared/mexerica/vision-image.ts'

export const MAX_VISION_INSTRUCTION = 2000

export type VisionProvider = {
  id: string
  name: string
  host: string
  models: string[]
}

export type VisionRequest = {
  requestId: string
  providerId: string
  model: string
  instruction: string
  image: Uint8Array
  mime: VisionMime
  confirmed: true
}

export type VisionFile = File & { type: VisionRequest['mime'] }

export type VisionResult =
  | { ok: true; text: string }
  | { ok: false; reason: 'invalid' | 'unavailable' | 'failed' | 'cancelled' | 'timeout' | 'busy' }

export type VisionApi = {
  visionProviders(): Promise<VisionProvider[]>
  visionAnalyze(input: VisionRequest): Promise<VisionResult>
  visionCancel(requestId: string): Promise<void>
}
