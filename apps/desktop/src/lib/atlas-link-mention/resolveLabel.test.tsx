// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, mock, test } from 'bun:test'

// What each conversation read asked for.
const reads: { sessionId: string; options?: Record<string, unknown> }[] = []

mock.module('../../api', () => ({
  api: {
    agentGetConversation: async (
      sessionId: string,
      _team?: string,
      options?: Record<string, unknown>,
    ) => {
      reads.push({ sessionId, options })

      return { sessionId, title: 'Nuphos SRE', kind: 'bot', avatar: 'owl', messages: [] }
    },
  },
}))
mock.module('../../grafana/client', () => ({
  listAlertRules: async () => [],
  listDashboards: async () => [],
}))

// Who may read each deliverable, as the server answers the person viewing the chip.
let deliverableReader = true
const deliverableReads: string[] = []

mock.module('../../mexerica/projects-area/deliverables/client', () => ({
  readDeliverable: async (_team: string, _project: string, id: string) => {
    deliverableReads.push(id)
    if (!deliverableReader) throw new Error('Project not found')

    return { id, title: 'Plano aprovado', content: 'Siga isto' }
  },
}))

const { resolveMentionLabel } = await import('./resolveLabel')

test("an agent session's chip reads its name without any of its messages", async () => {
  const label = await resolveMentionLabel(
    { type: 'agent-session', teamId: 'team-1', sessionId: 'long-session' } as never,
    'https://web.mexerica.app/teams/team-1/agent/long-session',
  )

  expect(label).toBe('Nuphos SRE')
  expect(reads).toEqual([
    {
      sessionId: 'long-session',
      // A long session holds tens of thousands of messages; a chip shows none.
      options: { tail: 1, messages: 'omit', runtimeState: 'omit' },
    },
  ])
})

test('a cited deliverable shows its title only to someone who can read it, asked each time', async () => {
  const target = {
    type: 'deliverable',
    teamId: 'team-1',
    projectId: '11111111-1111-4111-8111-111111111111',
    deliverableId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  } as never
  const url = 'https://web.mexerica.app/teams/team-1/projects/p/deliverables/d'

  deliverableReader = true
  expect(await resolveMentionLabel(target, url)).toBe('Plano aprovado')
  deliverableReader = false
  expect(await resolveMentionLabel(target, url)).toBeNull()
  expect(deliverableReads).toHaveLength(2)
})
