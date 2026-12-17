import { DISPATCH_TOOL } from '@/lib/claude-code-preview/preview-tools/antigravity-dispatcher'
import { runtimeProvider } from '@/lib/claude-code-preview/runtime-provider'
import { AppError } from '@/lib/errors'
import { toolError } from '@/lib/mcp/protocol'
import { logError } from '@/lib/observability'

import {
  fingerprintToolInput,
  isIndeterminateConnectorOutput,
  isReadOnlyTool,
  sanitizeDisplayName,
  summarizeRedactedArgs,
} from './write-doubt-classify'
import { NON_VERIFICATION_TOOLS } from './write-doubt-scope'
import {
  closeWriteStep,
  findMatchingDoubt,
  isDatabaseDisconnectedError,
  markReadCheckObserved,
  markToolInFlight,
  unmarkToolInFlight,
} from './write-doubt-store'

import type { WriteDoubtSummary } from './write-doubt-types'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolHandler } from '@/lib/mcp/protocol'

const RUNTIMES_THAT_ASK = new Set(['claude-code', 'codex', 'antigravity'])
const SECONDARY_GATED_TOOLS = new Set([
  'local_exec',
  'local_terminal',
  'local_upload',
  'local_download',
  'vault_get',
  'local_cua',
  'local_browser',
  'meeting_join',
])

export type McpGuardDeps = {
  findDoubt?: (
    teamId: string,
    sessionId: string,
    canonicalTool: string,
  ) => Promise<WriteDoubtSummary | null>
  markRead?: (teamId: string, sessionId: string, turnKey: string, tool: string) => Promise<void>
  recordOutcomeUnknown?: (
    teamId: string,
    sessionId: string,
    turnKey: string,
    tool: string,
    args: unknown,
  ) => Promise<void>
}

function syntheticDoubt(tool: string): WriteDoubtSummary {
  const now = new Date()

  return {
    id: '',
    canonicalTool: tool,
    displayName: tool,
    inputHash: 'fail-closed',
    argSummary: '',
    startedAt: now,
    doubtReason: 'error',
    doubtedAt: now,
  }
}

export function guardMcpWriteDoubts(
  modules: PreviewToolModule[],
  ctx: PreviewToolContext,
  deps: McpGuardDeps = {},
): PreviewToolModule[] {
  if (!ctx.teamId || !ctx.sessionId) return modules
  const findDoubt = deps.findDoubt ?? ((t, s, tool) => findMatchingDoubt(t, s, tool))
  const markRead = deps.markRead ?? ((t, s, k, tool) => markReadCheckObserved(t, s, k, tool))
  const recordOutcomeUnknown =
    deps.recordOutcomeUnknown ??
    ((t, s, k, tool, args) => {
      const id = `mcp:${k}:${tool}:${fingerprintToolInput(args)}`

      return closeWriteStep(t, s, id, {
        outcomeUnknown: true,
        fallback: {
          teamId: t,
          sessionId: s,
          toolCallId: id,
          turnKey: k,
          canonicalTool: tool,
          displayName: sanitizeDisplayName(tool),
          inputHash: fingerprintToolInput(args),
          argSummary: summarizeRedactedArgs(args),
        },
      })
    })
  const secondaryOwns =
    !RUNTIMES_THAT_ASK.has(runtimeProvider(ctx.agentRuntime)) && SECONDARY_GATED_TOOLS

  return modules.map((module) => ({
    definitions: module.definitions,
    handlers(current) {
      const handlers = module.handlers(current)

      return Object.fromEntries(
        Object.entries(handlers).map(([name, handler]): [string, ToolHandler] => [
          name,
          async (args) => {
            if (isReadOnlyTool({ canonicalTool: name, rawInput: args })) {
              const result = await handler(args)
              const isVerificationRead =
                !NON_VERIFICATION_TOOLS.has(name) &&
                !name.startsWith('select:') &&
                name !== DISPATCH_TOOL

              if (
                isVerificationRead &&
                ctx.turnKey &&
                !result.isError &&
                !isIndeterminateConnectorOutput(result)
              ) {
                await markRead(ctx.teamId, ctx.sessionId, ctx.turnKey, name).catch(
                  (err: unknown) => {
                    if (!isDatabaseDisconnectedError(err))
                      logError('mexerica.write_doubt.mcp_read_mark_failed', err, {
                        session_id: ctx.sessionId,
                      })
                  },
                )
              }

              return result
            }
            if (!(secondaryOwns && secondaryOwns.has(name))) {
              let doubt: WriteDoubtSummary | null = null

              try {
                doubt = await findDoubt(ctx.teamId, ctx.sessionId, name)
              } catch (err) {
                if (!isDatabaseDisconnectedError(err)) {
                  logError('mexerica.write_doubt.mcp_lookup_failed', err, {
                    session_id: ctx.sessionId,
                    tool: name,
                  })
                  doubt = syntheticDoubt(name)
                }
              }
              if (doubt) {
                if (!ctx.turnKey || doubt.readVerifiedInTurnKey !== ctx.turnKey) {
                  return toolError(
                    `Blocked: an earlier call to "${name}" was interrupted with an uncertain outcome. Run a read-only check first to verify whether it already took effect, and do not blindly repeat it.`,
                  )
                }

                return toolError(
                  `Blocked: "${name}" still has an unresolved interrupted write doubt and requires explicit single-use user confirmation before re-running.`,
                )
              }
            }
            const callId = `mcp:${ctx.turnKey ?? 'mcp'}:${name}:${fingerprintToolInput(args)}`

            markToolInFlight(ctx.sessionId, callId)
            try {
              const result = await handler(args)

              if (isIndeterminateConnectorOutput(result)) {
                await recordOutcomeUnknown(
                  ctx.teamId,
                  ctx.sessionId,
                  ctx.turnKey ?? 'mcp',
                  name,
                  args,
                ).catch((err: unknown) => {
                  if (!isDatabaseDisconnectedError(err))
                    logError('mexerica.write_doubt.mcp_outcome_unknown_failed', err, {
                      session_id: ctx.sessionId,
                    })
                })
              }

              return result
            } catch (err) {
              const indeterminate =
                (err instanceof AppError && err.code === 'composio_outcome_unknown') ||
                isIndeterminateConnectorOutput(err instanceof AppError ? err.details : undefined)

              if (indeterminate) {
                await recordOutcomeUnknown(
                  ctx.teamId,
                  ctx.sessionId,
                  ctx.turnKey ?? 'mcp',
                  name,
                  args,
                ).catch((storeErr: unknown) => {
                  if (!isDatabaseDisconnectedError(storeErr))
                    logError('mexerica.write_doubt.mcp_outcome_unknown_failed', storeErr, {
                      session_id: ctx.sessionId,
                    })
                })
              }
              throw err
            } finally {
              unmarkToolInFlight(ctx.sessionId, callId)
            }
          },
        ]),
      )
    },
  }))
}
