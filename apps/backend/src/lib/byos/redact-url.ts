// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { Context } from 'hono'

export function withoutUrlSecrets(value: string): string {
  try {
    const url = new URL(value)

    if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''

    return url.origin
  } catch {
    return ''
  }
}

export function urlForReader(c: Context | undefined, url: string): string {
  const actor = c?.var as
    { conversationAgent?: unknown; agentRun?: boolean; cliToken?: { kind: string } } | undefined

  return actor?.conversationAgent || actor?.agentRun || actor?.cliToken?.kind === 'agent'
    ? withoutUrlSecrets(url)
    : url
}
