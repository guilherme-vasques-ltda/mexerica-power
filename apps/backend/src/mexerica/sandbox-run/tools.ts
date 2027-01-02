import { tool } from 'ai'
import { z } from 'zod'

import { config } from '@/config'
import { SHOWN_COMMAND_CHARS } from '@/mexerica/command-guard/guard'

import { run } from './run'
import { choose, describe, targets } from './targets'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const request = z
  .object({
    mode: z.enum(['auto', 'cheapest', 'fastest', 'private']).default('auto'),
    targetId: z.string().min(1).max(256).optional(),
    requires: z
      .array(z.enum(['isolated', 'offline', 'existing']))
      .min(1)
      .max(3)
      .default(['isolated']),
    maxHourlyUsd: z.number().nonnegative().optional(),
    cloudEnabled: z.boolean().default(true),
    preferSandbox: z.boolean().default(true),
  })
  .strict()

const command = request.extend({
  command: z
    .string()
    .min(1)
    .max(SHOWN_COMMAND_CHARS)
    .refine((text) => text.trim().length > 0 && !text.includes('\0')),
  justification: z.string().trim().min(1).max(300),
  timeoutMs: z.number().int().min(1000).max(20000).default(15000),
})

export function sandboxTools(ctx: PreviewToolContext) {
  if (!config.mexericaSandboxRouting) return {}

  return {
    sandbox_targets: tool({
      description:
        'Preview authorized destinations without ordering a computer. Cost and latency are estimates. Private excludes external providers. Existing means a direct shell. Offline means no network.',
      inputSchema: request,
      execute: async (input) => {
        const options = await targets(ctx, input.targetId)

        return { targets: options.map(describe), recommended: choose(options, input)?.id ?? null }
      },
    }),
    sandbox_run: tool({
      description:
        'Run one short command after explicit approval. Default to isolated. Only use existing for a requested direct shell. A new team cloud sandbox may incur charges and is deleted afterwards. Never retry uncertain execution or pending cleanup automatically.',
      inputSchema: command,
      execute: async (input) =>
        run(ctx, input).catch(() => ({
          error: 'Sandbox unavailable. Verify execution and cleanup before retrying.',
        })),
    }),
  }
}
