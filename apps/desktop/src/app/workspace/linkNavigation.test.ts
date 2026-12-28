// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { createServer } from 'vite'

import type * as Mention from '../../lib/atlasLinkMention.ts'
import type * as MentionNavigation from '../mentionNavigation.ts'
import type * as LinkNavigation from './linkNavigation.ts'

// The link parser pulls in browser-only modules, so this goes through Vite's
// SSR pipeline, as atlasLinkMention.test.ts does.
const server = await createServer({
  appType: 'custom',
  server: { middlewareMode: true },
  optimizeDeps: { noDiscovery: true },
})

test.after(async () => {
  await server.close()
})

const load = async <T>(path: string) =>
  (await server.ssrLoadModule(path).catch(async (err: unknown) => {
    await server.close()
    throw err
  })) as T

const { navigationForLink } = await load<typeof LinkNavigation>(
  '/src/app/workspace/linkNavigation.ts',
)
const { parseAtlasLink } = await load<typeof Mention>('/src/lib/atlasLinkMention.ts')
const { navigationFromMentionTarget } = await load<typeof MentionNavigation>(
  '/src/app/mentionNavigation.ts',
)

const CHAT = 'https://web.mexerica.app/teams/team-1/agent/56c88cb7-1906-4bcf-bd66-13e68de21b45'

test('a conversation link keeps the artifact it names', () => {
  const navigation = navigationForLink(new URL(`${CHAT}?artifact=usage-report&version=2`))

  assert.equal(navigation?.active, 'team.agent')
  assert.equal(navigation?.agentSessionId, '56c88cb7-1906-4bcf-bd66-13e68de21b45')
  assert.deepEqual(navigation?.agentArtifact, { artifactId: 'usage-report', version: 2 })
})

test('a plain conversation link leads where its mention did', () => {
  const target = parseAtlasLink(CHAT)

  assert.equal(target?.type, 'agent-session')
  assert.deepEqual(navigationForLink(new URL(CHAT)), target && navigationFromMentionTarget(target))
})

for (const [type, section] of [
  ['map', 'architecture'],
  ['design', 'designs'],
] as const) {
  test(`a ${type} mention opens the same team document as its link`, () => {
    const teamId = 'a'.repeat(24)
    const id = 'b'.repeat(24)
    const url = new URL(`https://web.mexerica.app/teams/${teamId}/${section}/${id}`)
    const target = parseAtlasLink(url.href)

    assert.ok(target)
    assert.equal(target.type, type)
    const navigation = navigationFromMentionTarget(target)

    assert.deepEqual(navigation?.scope, { kind: 'team', teamId })
    assert.equal(navigation?.active, `team.${section}`)
    assert.equal(
      type === 'map'
        ? navigation?.architectureDetail?.diagramId
        : navigation?.designDetail?.designId,
      id,
    )
    assert.deepEqual(navigationForLink(url), navigation)
  })
}

test('implementation links and mentions keep the approval or map step when reopened', async () => {
  const { pageLocationForNavigation } =
    await load<typeof import('../../lib/appRoutes.ts')>('/src/lib/appRoutes.ts')
  const base = `https://web.mexerica.app/teams/${'a'.repeat(24)}`
  const id = 'b'.repeat(24)

  for (const path of [
    `designs/${id}?approval=${'c'.repeat(24)}`,
    `architecture/${id}?view=team&step=a%26b`,
  ]) {
    const url = new URL(`${base}/${path}`)
    const target = parseAtlasLink(url.href)

    assert.ok(target)
    const nav = navigationFromMentionTarget(target)

    assert.ok(nav)
    assert.deepEqual(navigationForLink(url), nav)
    assert.equal(pageLocationForNavigation(nav).href, url.pathname + url.search)
  }
})

test('a cited deliverable link opens that deliverable in its project (MEP-1308)', () => {
  const project = '11111111-1111-4111-8111-111111111111'
  const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const url = `https://web.mexerica.app/teams/team-1/projects/${project}/deliverables/${id}`

  assert.deepEqual(parseAtlasLink(url), {
    type: 'deliverable',
    teamId: 'team-1',
    projectId: project,
    deliverableId: id,
  })
  const navigation = navigationForLink(new URL(url))

  assert.equal(navigation?.active, 'team.projects')
  assert.equal(navigation?.filter, `${project}/deliverables/${id}`)
})
