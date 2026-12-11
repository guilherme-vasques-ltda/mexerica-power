// The chat approval card for standing computer access (MEP-393): the owner
// answers in the conversation, never on the Mac. No answer means no call.
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

export type AccessKind = 'screen' | 'apps' | 'terminal'

/** What the owner is asked, in the chat: the access, on this computer. */
export function accessCardTitle(kind: AccessKind, label: string, toolLabel: string): string {
  const what =
    kind === 'terminal'
      ? 'use the terminal on'
      : kind === 'screen'
        ? 'see the screen of'
        : 'operate apps on'

  return `Can I ${what} ${label}? (${toolLabel})`
}

export function notGrantedText(kind: string, toolLabel: string): string {
  return kind === 'terminal'
    ? `${toolLabel} was not approved for this computer, so nothing ran.`
    : `Computer access was not approved for ${toolLabel} on this computer, so nothing ran.`
}

export type AccessCardDeps = {
  approve: (
    ctx: PreviewToolContext,
    request: { message: string; meta: Record<string, unknown> },
  ) => Promise<boolean>
  publish: (ctx: PreviewToolContext, frame: Record<string, unknown>) => Promise<void>
}

/**
 * The standing-access question, asked before any call. The card is the
 * existing authorization-rule wait the clients already draw.
 */
export async function askAccessCard(
  ctx: PreviewToolContext,
  deviceId: string,
  kind: AccessKind,
  toolLabel: string,
  deps: AccessCardDeps,
  label = deviceId,
): Promise<boolean> {
  const line = accessCardTitle(kind, label, toolLabel)

  await deps
    .publish(ctx, {
      type: 'tool-input-available',
      toolCallId: `computer-access-${deviceId}-${kind}`,
      toolName: kind === 'terminal' ? 'local_terminal' : 'local_cua',
      input: { title: line, deviceId, access: kind },
    })
    .catch(() => {})

  return deps.approve(ctx, {
    message: line,
    meta: { deviceId, access: kind, tool_params: { device: label, access: kind } },
  })
}
