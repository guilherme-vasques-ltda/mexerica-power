import assert from 'node:assert/strict'
import { test } from 'node:test'

import { holdsDraft, saveProject, withNewRepos } from './save.ts'

import type { ProjectDraft, ProjectResponse, ServerProject } from './contract.ts'

const saved: ServerProject = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Loja',
  folder: 'Mexerica/loja',
  category: 'sales',
  repos: [{ fullName: 'acme/loja', branch: 'main', useWithBots: true }],
  instructions: 'Use pnpm.',
  visibility: 'members',
  memberIds: ['bia', 'ana'],
  createdBy: 'ana',
  canEdit: true,
  revision: 5,
}
const sent: ProjectDraft = {
  name: ' Loja ',
  repos: [{ fullName: 'acme/loja', branch: 'main' }],
  instructions: 'Use pnpm.',
  visibility: 'members',
  memberIds: ['ana', 'bia'],
}
const repo = (fullName: string, branch = 'main') => ({ fullName, branch })

test('a project holds a draft when every field sent is there, whatever was not sent', () => {
  assert.equal(holdsDraft(saved, sent), true)
  assert.equal(holdsDraft(saved, { ...sent, category: 'sales', driveFolder: null }), true)
})

test('any field someone else changed is a refusal, never a save', () => {
  const others: Partial<ServerProject>[] = [
    { name: 'Loja 2' },
    { instructions: 'Use bun.' },
    { visibility: 'team', memberIds: [] },
    { memberIds: ['ana'] },
    { repos: [] },
    { repos: [{ fullName: 'acme/loja', branch: 'dev' }] },
    { repos: [{ fullName: 'acme/loja', branch: 'main', useWithBots: false }] },
    { category: 'support' },
    { driveFolder: 'Clientes' },
  ]

  for (const other of others)
    assert.equal(
      holdsDraft({ ...saved, ...other }, { ...sent, category: 'sales', driveFolder: null }),
      false,
      JSON.stringify(other),
    )
})

test('only the repository linked meanwhile joins the draft, never one the person took out or edited', () => {
  assert.deepEqual(
    withNewRepos(
      [repo('acme/site', 'dev')],
      [repo('acme/loja'), repo('acme/site')],
      [repo('acme/loja'), repo('acme/site'), repo('acme/new')],
    ),
    [repo('acme/site', 'dev'), repo('acme/new')],
  )
  assert.deepEqual(withNewRepos([repo('Acme/New', 'dev')], [], [repo('acme/new')]), [
    repo('Acme/New', 'dev'),
  ])
})

/** One save over revision 4, against a server that refuses it with `status` and lists `list`. */
async function refused(status: number, list: ProjectResponse) {
  const asked: string[] = []
  const api = {
    mexericaProjects: (_teamId: string, op: { kind: string }) => {
      asked.push(op.kind)

      return Promise.resolve(op.kind === 'list' ? list : { ok: false, status, message: 'no' })
    },
  }

  Object.assign(globalThis, { window: { api } })
  const outcome = await saveProject('team-a', saved.id, 4, sent).catch((error: unknown) => error)

  return { asked, outcome: outcome as { status?: number; revision?: number } }
}

test('a refusal stays a refusal: only a 409 reads the list, and only the project in it counts', async () => {
  const here: ProjectResponse = { ok: true, value: { projects: [saved] } }

  for (const status of [0, 400, 403, 404, 500]) {
    const { asked, outcome } = await refused(status, here)

    assert.deepEqual(asked, ['update'])
    assert.equal(outcome.status, status)
  }
  const other = { ...saved, id: '00000000-0000-4000-8000-000000000002' }

  for (const list of [
    { ok: true, value: { projects: [] } },
    { ok: true, value: { projects: [other] } },
    { ok: true, value: { projects: [{ ...saved, instructions: 'Theirs.' }] } },
    { ok: false, status: 403, message: 'no' },
    { ok: false, status: 404, message: 'no' },
    { ok: false, status: 0, message: 'no' },
  ] satisfies ProjectResponse[]) {
    const { asked, outcome } = await refused(409, list)

    assert.deepEqual(asked, ['update', 'list'])
    assert.equal(outcome.status, 409, JSON.stringify(list))
  }
  assert.equal((await refused(409, here)).outcome.revision, 5)
})
