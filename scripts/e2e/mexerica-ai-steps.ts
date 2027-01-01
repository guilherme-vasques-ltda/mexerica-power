// Mexerica: what a message tells the model in mexerica-ai-stub.ts to do.
export const GATEWAY_URL = 'https://gateway.ai.cloudflare.com/v1/e2e/e2e/compat'

export type Step = { text?: string; tool?: string; args?: unknown }

export const steps = (say: string, list: Step[]) =>
  `${say}\nE2E_STEPS${JSON.stringify(list)}E2E_END`
