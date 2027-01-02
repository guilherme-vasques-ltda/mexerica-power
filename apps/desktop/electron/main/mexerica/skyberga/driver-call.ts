import { nativeSummary } from './details.ts'
import type { AxSnapshot } from './ax-snapshot.ts'
import type { ActionIntent } from '../../../../../../packages/skyberga/src/v1.3.ts'

export type DriverCall = {
  tool: 'click' | 'type_text' | 'scroll' | 'expand'
  args: Record<string, unknown>
}

export function atomicDriverCall(
  intent: Exclude<ActionIntent, { action: 'show' } | { browser: object }>,
  token: string,
  expand = false,
  state?: AxSnapshot,
): DriverCall | null {
  if (!token.startsWith(intent.target.snapshotId + ':')) return null
  const base = {
    session: intent.grant.sessionId,
    pid: intent.target.appPid,
    window_id: intent.target.windowId,
    element_token: token,
  }

  if (expand)
    return intent.action === 'click' &&
      nativeSummary(state, token, intent.target.semantic.redactedLabel)
      ? { tool: 'expand', args: base }
      : null
  switch (intent.action) {
    case 'click':
      return { tool: intent.action, args: { ...base, button: intent.args.button } }
    case 'type_text':
      return { tool: intent.action, args: { ...base, text: intent.args.text, literal: true } }
    case 'scroll':
      return {
        tool: intent.action,
        args: { ...base, direction: intent.args.direction, amount: intent.args.amount },
      }
  }
}
