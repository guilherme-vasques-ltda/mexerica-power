import { OpenAbAcpClient } from '@/lib/claude-code-preview/openab-acp-client'
import { AppError } from '@/lib/errors'

import { GUEST_TURN_ENV, GUEST_TURN_MARK, GUEST_TURN_SERVER } from '../guest-turn/names'
import { onlyTools, runRestrictedTurn, turnTransportOk } from '../whatsapp/wake-turn'

import { ROUTINE_CATALOG_TOOL } from './routine-catalog'
import { finalText, tellOwner } from './routine-result'

import type { PromptTurnArgs } from '@/lib/claude-code-preview/prompt-turn-args'
import type { TeamRuntimeEndpoint } from '@/lib/claude-code-preview/team-openab-runtime'
import type { PreviewPromptResult } from '@/mexerica/auto-compaction/runtime'
import type { RestrictedTurn } from '../whatsapp/wake-turn'

const tools = new Set(
  ['read_bot_package', 'web_search', 'web_fetch', ROUTINE_CATALOG_TOOL].map(
    (tool) => `mcp__${GUEST_TURN_SERVER}__${tool}`,
  ),
)

export const unsupportedRoutineRuntime = (locale: string) =>
  new AppError(
    409,
    'routine_connection_scope_unsupported',
    locale.startsWith('pt')
      ? 'Esta rotina funciona com Claude Code atualizado em um servidor compatível.'
      : 'This routine works with an updated Claude Code runtime on a compatible server.',
  )

/** A person's own computer leaves the provider of its Claude Code out. */
export const runsPackageRoutines = ({ provider = 'claude-code' }: TeamRuntimeEndpoint) =>
  provider === 'claude-code'

export async function runPackageRoutinePrompt(
  args: PromptTurnArgs,
  connect?: RestrictedTurn['connect'],
  tell = tellOwner,
): Promise<PreviewPromptResult> {
  const { endpoint, locale, signal } = args
  const server = args.mcpServers?.[0]
  const header = server?.headers[0]

  if (
    !runsPackageRoutines(endpoint) ||
    args.mcpServers?.length !== 1 ||
    server?.name !== 'nuphos-tools' ||
    server.headers.length !== 1 ||
    header?.name !== 'Authorization' ||
    !header.value.startsWith('Bearer ') ||
    !turnTransportOk(endpoint.url, server.url)
  )
    throw unsupportedRoutineRuntime(locale)

  let delivered = false
  const said = finalText()
  const result = await runRestrictedTurn({
    event: 'bot_packages.routine',
    mark: GUEST_TURN_MARK,
    env: GUEST_TURN_ENV,
    server: GUEST_TURN_SERVER,
    mcpUrl: server.url,
    runtime: async () => ({
      url: endpoint.url,
      authKey: endpoint.authKey,
      runtimeId: endpoint.runtimeId ?? '',
    }),
    connect:
      connect ??
      ((url, authKey) => OpenAbAcpClient.connect({ url, authKey, tunnelUrl: endpoint.tunnelUrl })),
    hold: async () => !signal.aborted,
    credential: () => header.value.slice('Bearer '.length),
    prompt: async () => {
      if (args.beforePrompt && !(await args.beforePrompt())) throw new Error('Routine was not sent')
      delivered = true

      return [args.systemPrompt, args.text].filter(Boolean).join('\n\n')
    },
    signal,
    onText: (delta) => {
      said.add(delta)
      args.onTextDelta(delta)
    },
    onUpdate: (update) => said.observe(update),
    permission: onlyTools(tools),
  })

  if (result === 'refused') throw unsupportedRoutineRuntime(locale)
  if (result === 'done') {
    if (said.read()) await tell(args, said.read())

    return { stopReason: 'end_turn' }
  }
  if (!delivered) return { stopReason: 'cancelled', unsent: true }
  if (result === 'lost') return { stopReason: 'cancelled' }
  throw new AppError(502, 'package_routine_failed', 'This routine could not finish.')
}
