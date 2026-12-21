// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { capySpend } from './rest-spend'

import type { ApiRequest } from './rest-shared'

const answer =
  (body: unknown, paths: string[] = []): ApiRequest =>
  async (_, __, path) => {
    paths.push(path)

    return body
  }
const capy = { provider: 'capy' as const, project: 'project_1' }
const remote = { id: 'thread_1', status: 'running' as const }

describe('spend readers', () => {
  test('Capy reads the conversation’s credit total', async () => {
    const paths: string[] = []
    const read = capySpend(
      answer({ id: 'thread_1', projectId: 'project_1', usage: { totalCredits: 3.5 } }, paths),
    )

    expect(await read(capy, 't', remote)).toBe(3.5)
    expect(paths).toEqual(['/threads/thread_1'])
  })
  test('Capy: another project, no usage or a non-number is unknown', async () => {
    const other = { id: 'thread_1', projectId: 'project_2', usage: { totalCredits: 1 } }

    expect(await capySpend(answer(other))(capy, 't', remote)).toBeUndefined()
    expect(
      await capySpend(answer({ id: 'thread_1', projectId: 'project_1' }))(capy, 't', remote),
    ).toBeUndefined()
    expect(
      await capySpend(
        answer({ id: 'thread_1', projectId: 'project_1', usage: { totalCredits: 'NaN' } }),
      )(capy, 't', remote),
    ).toBeUndefined()
  })
})
