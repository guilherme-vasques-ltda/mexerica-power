import { indexedImageResult } from './provider-response.ts'

import type { ImageWire } from './provider-contract.ts'

export const metaImageSpec = { model: 'muse-image-2.0', credential: 'meta-image-key' } as const

export const META_IMAGE_BASE = 'https://api.meta.ai/v1'

export const metaImageWire: ImageWire = {
  request: ({ key, model, prompt }, source) => ({
    url: `${META_IMAGE_BASE}/images/${source ? 'edits' : 'generations'}`,
    headers: { authorization: `Bearer ${key}` },
    body: {
      model,
      prompt,
      n: 1,
      response_format: 'b64_json',
      size: '1024x1024',
      output_format: 'png',
      ...(source
        ? {
            images: [
              { image_url: `data:${source.mime};base64,${source.bytes.toString('base64')}` },
            ],
          }
        : {}),
    },
  }),
  result: indexedImageResult,
}
