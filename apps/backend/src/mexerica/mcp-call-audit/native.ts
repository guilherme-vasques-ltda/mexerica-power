import { config } from '@/config'

import { failureClass } from './capture'
import { recordMcpCall } from './store'

import type { McpCallDeps, McpCallSubject, Outcome } from './capture'

const encoder = new TextEncoder()

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

type ToolHandler = (args: Record<string, unknown>) => Promise<unknown>

/**
 * Wraps the native tools of one MCP endpoint so each call is recorded. The duration is left out:
 * a native tool may wait for a person's approval inside the handler, which is not measurable here.
 */
export function auditNativeTools<T extends Record<string, ToolHandler>>(
  tools: T,
  subject: McpCallSubject,
  deps: McpCallDeps = {},
): T {
  if (!(deps.enabled ?? config.mexericaMcpCallAudit.enabled)) return tools
  const record = deps.record ?? ((input: unknown) => recordMcpCall(input))
  const wrapped: Record<string, ToolHandler> = {}

  for (const [name, handler] of Object.entries(tools)) {
    wrapped[name] = async (args) => {
      const startedAt = new Date()
      const measuredArgs = isRecord(args)
        ? {
            argCount: Object.keys(args).length,
            argBytes: encoder.encode(JSON.stringify(args)).length,
          }
        : {}
      const save = (outcome: Outcome) =>
        void Promise.resolve(
          record({ ...subject, toolName: name, startedAt, ...measuredArgs, ...outcome }),
        ).catch(() => undefined)

      try {
        const result = await handler(args)
        const tool = isRecord(result)
          ? {
              resultBytes: encoder.encode(JSON.stringify(result)).length,
              ...(Array.isArray(result.content) ? { resultCount: result.content.length } : {}),
            }
          : {}

        save(
          isRecord(result) && result.isError === true
            ? { status: 'tool-error', errorClass: 'tool-reported', ...tool }
            : { status: 'ok', ...tool },
        )

        return result
      } catch (error) {
        save({ status: 'failed', errorClass: failureClass(error) })
        throw error
      }
    }
  }

  return wrapped as T
}
