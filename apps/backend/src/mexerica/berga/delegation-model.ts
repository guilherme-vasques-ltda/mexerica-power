import { readPolicy } from './routing-policy'
import { refuse, routeLocale, routeText } from './routing-text'

import type { BergaScope } from './dispatch-store'

/** Checks every delegated step's explicit model against its Bot's allowed model list. */
export async function assertDelegatedModels(
  scope: BergaScope,
  locale: string | undefined,
  steps: readonly { botId: string; model?: string }[],
  botName: (botId: string) => string | undefined,
): Promise<void> {
  for (const step of steps) {
    if (!step.model) continue
    const policy = await readPolicy(scope, step.botId)

    assertModelAllowed(locale, botName(step.botId) ?? step.botId, policy?.models, step.model)
  }
}

/** Refuses a delegated step's explicit model outside the Bot's allowed model list. */
export function assertModelAllowed(
  locale: string | undefined,
  botName: string,
  allowed: readonly string[] | undefined,
  model: string | undefined,
): void {
  if (!model || !allowed?.length || allowed.includes(model)) return
  const t = routeText(routeLocale(locale))

  throw refuse('model_not_allowed', t.model_not_allowed(botName, model, allowed.join(', ')))
}
