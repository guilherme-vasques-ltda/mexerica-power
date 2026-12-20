import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from 'bun:test'
import { buildSchema, parse, validate } from 'graphql'

import { readTaskDraft, signTaskDraft, taskConfirmInput, taskPreviewInput } from './task-contract'
import * as documents from './task-queries'

const owner = { userId: '1'.repeat(24), teamId: '2'.repeat(24), membership: 0 }
const scope = {
  bindingId: '3'.repeat(24),
  accountId: `key:${'4'.repeat(24)}`,
  orgId: randomUUID(),
  viewerId: randomUUID(),
  issueId: randomUUID(),
  issueTeamId: randomUUID(),
}

test('draft is bound to the verified account, issue, team, person and membership and expires', () => {
  const draft = signTaskDraft(owner, scope, 60_000)

  expect(readTaskDraft(owner, draft, 60_000)).toEqual(scope)
  for (const changed of [
    { ...owner, teamId: '5'.repeat(24) },
    { ...owner, userId: '5'.repeat(24) },
    { ...owner, membership: 1 },
  ])
    expect(() => readTaskDraft(changed, draft, 60_000)).toThrow('Open the Linear task draft again')
  expect(() => readTaskDraft(owner, `${draft}x`, 60_000)).toThrow(
    'Open the Linear task draft again',
  )
  expect(() => readTaskDraft(owner, draft, 960_000)).toThrow('Open the Linear task draft again')
})

test('confirm requires the actual preference and a bounded plain-text request, not issue metadata', () => {
  const { accountId, bindingId } = scope
  const preview = { accountId, bindingId, identifier: 'TST-17' }
  const confirmed = {
    accountId,
    draft: 'draft',
    projectId: randomUUID(),
    botId: 'example-bot',
    request: '  Edited request  ',
    moveIssue: false,
  }

  expect(taskPreviewInput.safeParse(preview).success).toBe(true)
  expect(taskPreviewInput.safeParse({ ...preview, issueId: scope.issueId }).success).toBe(false)
  expect(
    taskPreviewInput.safeParse({ ...preview, accountId: `workspace:${bindingId}` }).success,
  ).toBe(false)
  expect(taskConfirmInput.parse(confirmed)).toMatchObject({
    request: 'Edited request',
    moveIssue: false,
  })
  for (const invalid of [
    { ...confirmed, moveIssue: undefined },
    { ...confirmed, request: '' },
    { ...confirmed, request: ' '.repeat(20) },
    { ...confirmed, request: 'a'.repeat(3801) },
    { ...confirmed, request: { text: 'new', attachments: [] } },
    { ...confirmed, comments: ['not allowed'] },
    { ...confirmed, issueId: scope.issueId },
    { ...confirmed, projectId: 'not-an-id' },
  ])
    expect(taskConfirmInput.safeParse(invalid).success).toBe(false)
})

test('accepts old Linear schema fields and uses no comments or attachments in any operation', () => {
  const schema = buildSchema(
    readFileSync(join(import.meta.dir, 'linear-schema.fixture.graphql'), 'utf8'),
  )

  for (const document of Object.values(documents)) {
    expect(validate(schema, parse(document)).map((error) => error.message)).toEqual([])
    expect(document).not.toMatch(/comment|attachment/u)
  }
})
