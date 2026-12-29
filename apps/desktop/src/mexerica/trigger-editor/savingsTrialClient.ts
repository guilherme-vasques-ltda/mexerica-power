import { queryOptions } from '@tanstack/react-query'
import { z } from 'zod'

import { queryKeys } from '../../lib/query/keys'
import { askHome, HomeError } from '../home/client'
import { request, taskScope } from '../personal-tasks/client'

const runSchema = z.object({
  at: z.iso.datetime(),
  check: z.enum(['baseline', 'wake', 'skip', 'unavailable']),
  outcome: z.enum(['news', 'quiet', 'inconclusive']).optional(),
})
const pausedSchema = z.object({ id: z.guid(), state: z.literal('stopped') })
const reportSchema = z.object({
  id: z.guid(),
  state: z.enum(['running', 'finished']),
  taskId: z.guid(),
  maxRuns: z.number(),
  comparable: z.number(),
  avoidable: z.number(),
  missed: z.number(),
  unnecessaryWakes: z.number(),
  excluded: z.number(),
  readyToReview: z.boolean(),
  runs: z.array(runSchema),
})
const responseSchema = z.object({
  eligible: z.boolean(),
  trial: z.union([pausedSchema, reportSchema]).nullable(),
})

export type SavingsTrialReport = z.infer<typeof reportSchema>

export const savingsTrialQuery = (teamId: string, triggerId: string) =>
  queryOptions({
    queryKey: [...queryKeys.team(teamId), 'savings-trial', triggerId],
    queryFn: async () => {
      try {
        return responseSchema.parse(await askHome(teamId, { kind: 'savingsTrial', triggerId }))
      } catch (error) {
        if (error instanceof HomeError && error.status === 404) return null
        throw error
      }
    },
    refetchInterval: 30_000,
  })

const taskChoices = z.object({
  items: z.array(
    z.object({
      id: z.guid(),
      title: z.string(),
      listId: z.string(),
      archivedAt: z.string().nullable().optional(),
    }),
  ),
  lists: z.array(z.object({ id: z.string(), name: z.string() })),
})

export const trialTasksQuery = (teamId: string, userId: string, enabled: boolean) =>
  queryOptions({
    queryKey: [...queryKeys.team(teamId), 'savings-trial', 'tasks', userId],
    queryFn: async () => {
      const answer = await request(taskScope(teamId, userId), { kind: 'snapshot' })

      if (!answer.ok) throw new HomeError('Could not load personal tasks', answer.status)
      const { items, lists } = taskChoices.parse(answer.value)
      const names = new Map(lists.map(({ id, name }) => [id, name]))

      return items
        .filter((item) => !item.archivedAt)
        .map(({ id, title, listId }) => ({
          value: id,
          label: names.has(listId) ? `${title} · ${names.get(listId)}` : title,
        }))
    },
    enabled,
  })
