import { PluginDenied } from '@mexerica/plugin-sdk'

import { HELLO_TOOL } from './manifest'

import type { JsonObject, JsonValue, PluginContext } from '@mexerica/plugin-sdk'

export type ToolHandler = (input: JsonObject) => Promise<JsonValue>

/** One handler per declared tool, keyed by its qualified name. Reach the host only through `ctx`. */
export function createHandlers(ctx: PluginContext): Record<string, ToolHandler> {
  return {
    [HELLO_TOOL]: async (input) => {
      if (typeof input.name !== 'string' || !input.name.trim())
        throw new PluginDenied('invalid_input')
      ctx.logger.info('hello.said', { length: input.name.length })

      return { greeting: `Hello, ${input.name.trim()}!` }
    },
  }
}
