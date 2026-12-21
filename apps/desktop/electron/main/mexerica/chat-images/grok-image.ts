import { indexedImageResult } from './provider-response.ts'

import type { ImageWire } from './provider-contract.ts'

export const grokImageSpec = {
  model: 'grok-imagine-image-2.0',
  credential: 'grok-api-key',
} as const

export const GROK_IMAGE_BASE = 'https://api.grok.com/v1'

export const grokImageWire: ImageWire = {
  request: ({ key, model, prompt, evidence }, source) => ({
    url: `${GROK_IMAGE_BASE}/images/${source ? 'edits' : 'generations'}`,
    headers: { authorization: `Bearer ${key}` },
    body: {
      model,
      prompt,
      n: 1,
      response_format: 'b64_json',
      resolution: '1k',
      aspect_ratio: '1:1',
      quality: evidence.access.quality ?? 'low',
      ...(source
        ? {
            images: [
              {
                type: 'image_url',
                url: `data:${source.mime};base64,${source.bytes.toString('base64')}`,
              },
            ],
          }
        : {}),
    },
  }),
  result: indexedImageResult,
}
