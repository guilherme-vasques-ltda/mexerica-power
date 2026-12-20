import type { DirectImageProvider, ImageOperation, ImagePrice } from './provider-contract.ts'

const date = '2026-12-20'
const tariffs = {
  grok: { create: 40_000, edit: 50_000, reference: 'https://docs.grok.com/developers/pricing' },
  meta: { create: 10_000, edit: 10_000, reference: 'https://dev.meta.ai/docs/pricing-rate-limits' },
} as const

export function directImagePrice(
  provider: DirectImageProvider,
  operation: ImageOperation,
): ImagePrice | undefined {
  if (provider === 'gemini') return
  const { reference, [operation]: usdMicros } = tariffs[provider]

  return { revision: `${reference}@${date}`, usdMicros }
}
