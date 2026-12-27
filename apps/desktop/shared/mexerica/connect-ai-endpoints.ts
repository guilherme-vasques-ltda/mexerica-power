export const CONNECT_AI_BASE_URLS = {
  openrouter: 'https://openrouter.ai/api/v1',
  openai: 'https://api.openai.com/v1',
  google: 'https://generativelanguage.googleapis.com/v1beta/openai',
  vercel: 'https://ai-gateway.vercel.sh/v1',
} as const

export const WORKERS_AI_ENDPOINT =
  /^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/[a-f0-9]{32}\/ai\/v1$/u

export function normalizeConnectAiEndpoint(baseUrl: string) {
  const trimmed = baseUrl.trim()
  let end = trimmed.length

  while (end > 0 && trimmed[end - 1] === '/') end--

  return trimmed.slice(0, end)
}
