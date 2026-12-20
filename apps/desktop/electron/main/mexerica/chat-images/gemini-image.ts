import { inlineDirectImage, readImageJson } from './provider-response.ts'

import type { ImageWire } from './provider-contract.ts'

export const geminiImageSpec = {
  model: 'gemini-nano-banana-3',
  credential: 'google-paid-project',
} as const
const root = 'https://generativelanguage.googleapis.com/v1beta'

export const GEMINI_IMAGE_MODEL_URL = `${root}/models/${geminiImageSpec.model}`
export const GEMINI_SAVED_BASE = `${root}/openai`
const refusalCodes = new Set([
  'SAFETY',
  'IMAGE_SAFETY',
  'IMAGE_PROHIBITED_CONTENT',
  'PROHIBITED_CONTENT',
])

type GeminiImagePart = { inlineData?: { mimeType?: unknown; data?: unknown }; thought?: boolean }
type GeminiImageReply = {
  promptFeedback?: { blockReason?: unknown }
  candidates?: { finishReason?: string; content?: { parts?: (GeminiImagePart | null)[] } }[]
}

function renderedImage(parts: unknown) {
  if (!Array.isArray(parts)) return null
  const images = (parts as (GeminiImagePart | null)[]).filter(
    (part) => part?.inlineData && !part.thought,
  )
  const image = images.length === 1 ? images[0]?.inlineData : null

  return image?.mimeType ? inlineDirectImage(image.data, image.mimeType) : null
}

export const geminiImageWire: ImageWire = {
  request: ({ key, prompt }, source) => ({
    url: `${GEMINI_IMAGE_MODEL_URL}:generateContent`,
    headers: { 'x-goog-api-key': key },
    body: {
      contents: [
        {
          role: 'user',
          parts: [
            { text: prompt },
            ...(source
              ? [{ inlineData: { mimeType: source.mime, data: source.bytes.toString('base64') } }]
              : []),
          ],
        },
      ],
      generationConfig: {
        candidateCount: 1,
        responseModalities: ['IMAGE'],
        imageConfig: { imageSize: '1K', aspectRatio: '1:1' },
        thinkingConfig: { thinkingLevel: 'MINIMAL' },
      },
    },
  }),
  async result(response) {
    const reply = await readImageJson<GeminiImageReply>(response)
    const candidates = reply?.candidates
    const candidate =
      Array.isArray(candidates) && candidates.length === 1 ? candidates[0] : undefined
    const finish = candidate?.finishReason

    if (reply?.promptFeedback?.blockReason || (finish && refusalCodes.has(finish)))
      return { refused: true }

    return { bytes: finish === 'STOP' ? renderedImage(candidate?.content?.parts) : null }
  },
}
