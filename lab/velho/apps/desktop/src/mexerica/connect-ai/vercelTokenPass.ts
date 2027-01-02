// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The models highlighted by Vercel's Token Pass. A key restricted to the pass answers 403 on any
// other model or route, so keep this list in one place when Vercel updates it.

export const VERCEL_TOKEN_PASS_MODELS = [
  'zai/glm-5.3',
  'zai/glm-5.3-flash',
  'moonshotai/kimi-k3',
  'moonshotai/kimi-k3.1-pro',
  'deepseek/deepseek-v4.1-flash',
  'deepseek/deepseek-v4.1-flash-1017',
  'deepseek/deepseek-v4.1-flash-1214',
  'amazon/ergo-1.0',
] as const

const VERCEL_GATEWAY_PREFIX = 'vercel-ai-gateway/'

/** Whether a model choice value names a Token Pass model, with or without the card prefix. */
export function isTokenPassModel(value: string): boolean {
  const id = value.startsWith(VERCEL_GATEWAY_PREFIX)
    ? value.slice(VERCEL_GATEWAY_PREFIX.length)
    : value

  return (VERCEL_TOKEN_PASS_MODELS as readonly string[]).includes(id)
}

export const VERCEL_TOKEN_PASS_DOCS_URL =
  'https://vercel.com/docs/ai-gateway/token-pass/getting-started'
