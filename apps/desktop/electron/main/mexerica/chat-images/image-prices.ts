import type { ChatImageDirectQuality } from '../../../../shared/mexerica/chat-images.ts'
import type { DirectImageProvider, ImageOperation, ImagePrice } from './provider-contract.ts'

const date = '2026-12-20'
const tariffs = {
  grok: { create: 40_000, edit: 50_000, reference: 'https://docs.grok.com/developers/pricing' },
  meta: { create: 10_000, edit: 10_000, reference: 'https://dev.meta.ai/docs/pricing-rate-limits' },
} as const

export function directImagePrice(
  provider: DirectImageProvider,
  operation: ImageOperation,
  quality: ChatImageDirectQuality = 'low',
): ImagePrice | undefined {
  if (provider === 'gemini' || (provider !== 'grok' && quality !== 'low')) return
  const { reference, [operation]: usdMicros } = tariffs[provider]

  return {
    revision: `${reference}@${date}`,
    usdMicros: usdMicros + (quality === 'medium' ? 20_000 : 0),
  }
}

export function geminiImageEstimate(input: unknown, output: unknown): ImagePrice | undefined {
  if (
    typeof input !== 'number' ||
    !Number.isSafeInteger(input) ||
    input <= 0 ||
    input > 131_072 ||
    typeof output !== 'number' ||
    !Number.isSafeInteger(output) ||
    output < 1_120 ||
    output > 65_536
  )
    return

  return {
    revision: `https://aistudio.google.com/docs/models/gemini-nano-banana-3#pricing@${date}`,
    usdMicros: Math.ceil(input * 1.5 + output * 30),
    basis: 'conservative',
  }
}
