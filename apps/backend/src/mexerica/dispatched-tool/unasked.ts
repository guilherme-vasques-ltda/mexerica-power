// Pi asks the server before every call through the dispatcher, whatever tool it runs. Here the server
// answers for the calls Pi never asked about while each tool was declared on its own, so nobody
// sees a card they did not see before. Every other runtime decides as it did.
import { DISPATCH_TOOL } from '@/lib/claude-code-preview/preview-tools/antigravity-dispatcher'
import { WAKING_CHANNEL_TOOLS } from '@/lib/claude-code-preview/unattended-permission'

/** As in `ALLOWED` of pi-approvals.mjs: the server runs them without asking, or asks by itself. */
export const PI_UNASKED: ReadonlySet<string> = new Set([
  'memory_get',
  'channel_read',
  'channel_post',
  'message_react',
  'local_exec',
  'local_terminal',
  'local_upload',
  'local_download',
  'local_browser',
  'local_cua',
  'vault_get',
])

/**
 * `call` is the tool the rules resolved. Reading about a tool runs nothing. In an automatic turn a
 * channel is read, posted to and reacted in under the rule every runtime has (`allowedUnattended`).
 */
export function runsUnasked(
  call: { name: string | null; input: unknown; dispatched: boolean },
  provider: string | undefined,
  automatic: boolean,
): boolean {
  if (provider !== 'pi' || !call.dispatched || call.name === null) return false
  if (call.name === DISPATCH_TOOL)
    return (call.input as { arguments?: unknown } | undefined)?.arguments === undefined

  if (automatic && WAKING_CHANNEL_TOOLS.has(call.name)) return false

  return PI_UNASKED.has(call.name)
}
