// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { MemoryAudience } from './memory-audience'
import type { MemoryProvider, MemoryTool, MemoryToolContext } from '@/lib/agent/memory-slots/types'

const denied = () => ({ ok: false, error: 'Memory unavailable for this turn audience.' })
const object = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {}

/** Only native has an audited tool-scope contract. The SPI does not promise one. */
async function teamInput(
  name: string,
  input: unknown,
  provider: MemoryProvider,
  ctx: MemoryToolContext,
): Promise<unknown> {
  const args = object(input)

  if (name === 'save_memory') return args.scope === 'team' ? input : null
  if (name !== 'memory_get' || args.scope === 'personal') return null
  if (args.memoryId) {
    if (typeof args.memoryId !== 'string' || !provider.records) return null
    const record = await provider.records.get(args.memoryId, {
      userId: ctx.userId,
      teamId: ctx.teamId,
      scope: 'team',
    })

    if (!record || record.disabledAt) return null
  }

  return { ...args, scope: 'team' }
}

function teamOutput(name: string, output: unknown): boolean {
  const result = object(output)

  if (result.ok === false) return true
  if (result.ok !== true) return false
  if (name === 'save_memory') return result.scope === 'team'
  if (result.kind === 'search')
    return (
      Array.isArray(result.results) && result.results.every((hit) => object(hit).scope === 'team')
    )

  return result.scope === 'team' || result.kind === 'gene'
}

/** Each invocation owns its observer buffer, including concurrent MCP calls. */
export function guardedMemoryTools(
  providerId: string,
  provider: MemoryProvider,
  ctx: MemoryToolContext,
  audience: () => Promise<MemoryAudience>,
  flush: () => Promise<void>,
): Record<string, MemoryTool> {
  const create = provider.tools!.create.bind(provider.tools)
  const tools = create({ ...ctx, observer: { saved() {}, fetched() {}, searched() {} } })

  return Object.fromEntries(
    Object.entries(tools).map(([name, tool]) => [
      name,
      {
        ...tool,
        execute: async (input, options) => {
          const before = await audience()

          if (!before || (name === 'save_memory' && before === 'team')) return denied()
          const teamOnly = before !== 'private'
          const events: (() => void)[] = []
          let unsafeEvent = false

          try {
            if (teamOnly) {
              if (providerId !== 'native') return denied()
              input = await teamInput(name, input, provider, ctx)
              if (input === null) return denied()
            }
            // A team-id verification can itself await storage. Recheck before any write/read.
            const allowed = async () => {
              const current = await audience()

              return (
                current !== null &&
                (name !== 'save_memory' || current !== 'team') &&
                (teamOnly || current === 'private')
              )
            }

            if (teamOnly && !(await allowed())) return denied()
            const scoped = create({
              ...ctx,
              observer: {
                saved: (event) => {
                  if (teamOnly && event.scope !== 'team') unsafeEvent = true
                  events.push(() => {
                    ctx.observer.saved(event)
                  })
                },
                fetched: (event) => {
                  if (teamOnly && event.scope !== 'team') unsafeEvent = true
                  events.push(() => {
                    ctx.observer.fetched(event)
                  })
                },
                searched: (event) =>
                  events.push(() => {
                    ctx.observer.searched(event)
                  }),
              },
            })
            const execute = scoped[name]?.execute

            if (!execute) return denied()
            const output: unknown = await execute(input, options)

            // Revalidate at each disclosure, including the first event and the
            // final result. There is no await between validation and publish.
            if (unsafeEvent || (teamOnly && !teamOutput(name, output))) return denied()
            for (const publish of events) {
              if (!(await allowed())) return denied()
              publish()
            }
            await flush()

            return (await allowed()) ? output : denied()
          } catch (error) {
            // Provider errors can contain private payloads too.
            if (!teamOnly && (await audience()) === 'private') throw error

            return denied()
          }
        },
      } satisfies MemoryTool,
    ]),
  )
}
