// Which models may answer what comes from the extension or uses the person's Chrome. Some free models
// use what they receive to improve or train, which the Limited Use rule of the Chrome Web Store does
// not allow. This is the only list: read https://opencode.ai/docs/zen/#privacy again to update it.

/** Free on OpenCode, and said there to neither keep nor train on what they receive. */
const FREE_ALLOWED = new Set(['deepseek-v4.1-flash-free', 'hy4-flash-free'])

/**
 * Free, or paid for with the person's data, under a name that does not say so. Gateways list the
 * models of an unnamed maker under `stealth`, and their terms let it keep or train on the prompts.
 */
const REFUSED = new Set(['big-pickle', 'grok-code', 'hungerg', 'stealth'])

/** The paid models of OpenCode, by the start of their name. Any other one there is refused. */
const OPENCODE_PAID =
  /^(?:amazon-|claude-|deepseek-|gemini-|glm-|gpt-|grok-|hy\d|kimi-|longcat-|mimo-|minimax-|mistral-|muse-|nemotron-|qwen|step-|subq-)/

/** The free endpoints of NVIDIA's own catalog log what they receive to improve its products. */
const REFUSED_PROVIDERS = new Set(['nvidia'])

/** Agents that run only the models of their own maker. The others may run a model of OpenCode. */
const OWN_MODELS = new Set([
  'claude-code',
  'codex',
  'grok',
  'antigravity',
  'cursor',
  'codebuddy',
  'minimax',
])

/** An agent with no name is Claude Code, as on the server. */
export const runsOwnModels = (agent = 'claude-code'): boolean => OWN_MODELS.has(agent)

/** `model` is the value an agent reports, such as `opencode/big-pickle` or `openrouter/x/y:free`. */
export function modelAllowed(model: string): boolean {
  const parts = model.trim().toLowerCase().split(/[/:]/)
  const provider = parts.length > 1 ? parts[0]! : ''
  const openCode = provider.startsWith('opencode')

  if (REFUSED_PROVIDERS.has(provider)) return false
  if ((!provider || openCode) && parts.some((part) => FREE_ALLOWED.has(part))) return true
  if (
    parts.some(
      (part) => REFUSED.has(part) || /(?:^|-)free$/.test(part) || part.includes('contributor'),
    )
  ) {
    return false
  }

  return !openCode || OPENCODE_PAID.test(parts[1]!)
}
