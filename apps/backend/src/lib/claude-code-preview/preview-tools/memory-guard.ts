// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { memoryQueryFallback } from '@/mexerica/memory-control/model-query'
import { memoryAllowed } from '@/mexerica/memory-control/settings'
import { guardMemoryChange, memoryTurnOf } from '@/mexerica/memory-control/unattended-guard'

import { lookupBudget } from './lookup-budget'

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
  currentAudience: () => Promise<MemoryAudience>,
  flush: () => Promise<void>,
  turnKey?: string,
  /** Who started this turn; anything but a person's own turn may not write memory (MEP-716). */
  turn: { origin?: string; human?: boolean; ownerPost?: () => Promise<boolean> } = {},
): Record<string, MemoryTool> {
  const audience = async () => {
    if (!ctx.teamId || !(await memoryAllowed(ctx.userId, ctx.teamId, ctx.conversationId)))
      return null

    return currentAudience()
  }
  const create = provider.tools!.create.bind(provider.tools)
  const tools = create({ ...ctx, observer: { saved() {}, fetched() {}, searched() {} } })

  return Object.fromEntries(
    Object.entries(tools).map(([name, tool]) => [
      name,
      {
        ...tool,
        execute: async (input, options) => {
          const byOwnerPost = name === 'save_memory' && memoryTurnOf(turn) !== 'attended'

          if (name === 'save_memory') {
            const attended = !byOwnerPost || (await turn.ownerPost?.().catch(() => false))
            const verdict = guardMemoryChange({ turn: attended ? 'attended' : 'unattended' })

            if (!verdict.allow) return { ok: false, error: verdict.reason }
          }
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
            const query = object(input).query
            const limited =
              providerId === 'native' &&
              name === 'memory_get' &&
              typeof query === 'string' &&
              turnKey
            const budget = limited
              ? lookupBudget(
                  JSON.stringify([
                    ctx.userId,
                    ctx.teamId,
                    ctx.conversationId,
                    turnKey,
                    before,
                    object(input).scope,
                  ]),
                  query,
                )
              : undefined

            if (limited && !budget)
              return {
                ok: false,
                error: 'Stop repeating memory lookups. Continue with the available evidence.',
              }
            if (
              byOwnerPost &&
              (!(await allowed()) || !(await turn.ownerPost?.().catch(() => false)))
            )
              return denied()
            let output: unknown = await execute(input, options)
            const result = object(output)

            const args = object(input)

            if (
              limited &&
              budget &&
              !teamOnly &&
              ctx.teamId &&
              args.scope === 'personal' &&
              !args.memoryId &&
              !args.tags &&
              memoryTurnOf(turn) === 'attended' &&
              result.ok === true &&
              result.kind === 'search' &&
              Array.isArray(result.results) &&
              result.results.length === 0
            ) {
              const narrower = await memoryQueryFallback(
                { userId: ctx.userId, teamId: ctx.teamId },
                ctx.conversationId,
                turnKey,
                query,
                allowed,
              ).catch(() => undefined)

              if (narrower && !options?.abortSignal?.aborted && (await allowed())) {
                const retry: unknown = await execute({ ...args, query: narrower }, options)
                const found = object(retry)

                if (found.ok === true && Array.isArray(found.results) && found.results.length)
                  output = retry
              }
            }

            const final = object(output)

            if (final.ok === true && final.kind === 'search' && Array.isArray(final.results))
              budget?.(
                !final.results.length && !(final.teamExperience as unknown[] | undefined)?.length,
              )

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
