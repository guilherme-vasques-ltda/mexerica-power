import { bool, optional } from './env'

export function mexericaOpenAIAsyncConfig() {
  return {
    enabled: bool('MEXERICA_OPENAI_ASYNC', true),
    webhookSecret: optional('MEXERICA_OPENAI_ASYNC_WEBHOOK_SECRET'),
  }
}
