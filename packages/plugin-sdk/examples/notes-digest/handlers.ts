import { PluginDenied } from '@mexerica/plugin-sdk'

import { ADD_TOOL, DIGEST_TOOL } from './manifest'

import type { JsonObject, JsonValue, PluginContext } from '@mexerica/plugin-sdk'

const MAX_TITLE = 120
const MAX_TAG = 32

export type ToolHandler = (input: JsonObject) => Promise<JsonValue>

const text = (value: unknown, max: number): string | undefined =>
  typeof value === 'string' && value.trim() && value.length <= max ? value.trim() : undefined

/** One handler per declared tool, keyed by its qualified name. All state goes through `ctx`. */
export function createHandlers(ctx: PluginContext): Record<string, ToolHandler> {
  const notes = ctx.storage.collection('notes')

  return {
    [DIGEST_TOOL]: async (input) => {
      const tag = input.tag === undefined ? undefined : text(input.tag, MAX_TAG)

      if (input.tag !== undefined && !tag) throw new PluginDenied('invalid_input')
      const size = (await ctx.settings.get())['digest-size']
      const limit = typeof size === 'number' ? size : 5
      const rows = await notes.find(tag ? { tag } : {}, { limit })

      ctx.logger.info('digest.read', { count: rows.length })

      return {
        count: rows.length,
        notes: rows.map(({ title, tag: rowTag }) => ({
          title: title ?? null,
          tag: rowTag ?? null,
        })),
      }
    },
    [ADD_TOOL]: async (input) => {
      const title = text(input.title, MAX_TITLE)
      const tag = input.tag === undefined ? undefined : text(input.tag, MAX_TAG)

      if (!title || (input.tag !== undefined && !tag)) throw new PluginDenied('invalid_input')
      const id = `note-${crypto.randomUUID().slice(0, 8)}`

      await notes.put(id, tag ? { title, tag } : { title })
      ctx.logger.info('note.added', { count: 1 })

      return { id }
    },
  }
}
