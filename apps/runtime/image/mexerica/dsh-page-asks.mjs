// Mexerica: a plugin of DeepSeek Harness, which opens pages without asking anyone (search-asks.mjs).
import { pageRefusal } from './search-asks.mjs'

export const name = 'mexerica-page-asks'
export const inject = ['tools']

export function apply(ctx) {
  ctx.on('tools/execute', async (call, next) => {
    const refusal = call.name === 'web_fetch' ? await pageRefusal() : ''
    return refusal
      ? { content: [{ type: 'text', text: refusal }], isError: true, error: { message: refusal } }
      : next()
  })
  // The web tools wait for this (dshPagePatch), so without this plugin there are none.
  ctx.provide('mexericaPageAsks', true)
}
