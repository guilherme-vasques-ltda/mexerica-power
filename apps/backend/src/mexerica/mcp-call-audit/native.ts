import { failureClass } from './capture'
import { deferAudit, measuredArgs, measuredResult } from './measure'
import { mcpCallAuditActive } from './capabilities'
import { recordMcpCall } from './store'

import type { McpCallDeps, McpCallSubject, Outcome } from './capture'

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
  if (!(deps.enabled ?? mcpCallAuditActive())) return tools
  const record = deps.record ?? ((input: unknown) => recordMcpCall(input))
  const wrapped: Record<string, ToolHandler> = {}

  for (const [name, handler] of Object.entries(tools)) {
    wrapped[name] = async (args) => {
      const startedAt = new Date()
      const save = (result: unknown, outcome: Outcome, measure: boolean) =>
        deferAudit(() =>
          record({
            ...subject,
            toolName: name,
            startedAt,
            ...measuredArgs(args),
            ...outcome,
            ...(measure ? measuredResult(result) : {}),
          }),
        )

      try {
        const result = await handler(args)

        save(
          result,
          isRecord(result) && result.isError === true
            ? { status: 'tool-error', errorClass: 'tool-reported' }
            : { status: 'ok' },
          true,
        )

        return result
      } catch (error) {
        save(undefined, { status: 'failed', errorClass: failureClass(error) }, false)
        throw error
      }
    }
  }

  return wrapped as T
}
