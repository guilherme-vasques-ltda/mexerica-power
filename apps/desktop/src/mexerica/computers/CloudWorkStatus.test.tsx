import { expect, mock, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import type { useCloudWorkStatus } from './cloud-work'

type Status = Pick<
  ReturnType<typeof useCloudWorkStatus>,
  'data' | 'isLoading' | 'isError' | 'isSuccess'
>
let status: Status

mock.module('./cloud-work', () => ({
  cloudWorkKey: (teamId: string) => ['team', teamId, 'cloud-work-status'],
  useCloudWorkStatus: () => status,
}))

const { CloudWorkStatus } = await import('./CloudWorkStatus')

test('shows an unsuccessful check instead of an earlier successful result', () => {
  status = {
    data: { availability: { available: true, hoursLeft: 1 }, work: [] },
    isError: true,
    isLoading: false,
    isSuccess: false,
  }
  const markup = renderToStaticMarkup(<CloudWorkStatus teamId="team" />)

  expect(markup).toContain('Could not check Mexerica Cloud.')
  expect(markup).toContain('Try again')
  expect(markup).not.toContain('available for new work')
})

test('tells the person when cloud computers are unavailable and keeps older servers quiet', () => {
  status = {
    data: { availability: { available: false, reason: 'off', hoursLeft: 0 }, work: [] },
    isError: false,
    isLoading: false,
    isSuccess: true,
  }
  expect(renderToStaticMarkup(<CloudWorkStatus teamId="team" />)).toBe('')
  expect(
    renderToStaticMarkup(<CloudWorkStatus teamId="team" projectId="project" onOpen={() => {}} />),
  ).toContain('Mexerica Cloud is unavailable here.')

  status.data = null
  expect(renderToStaticMarkup(<CloudWorkStatus teamId="team" />)).toBe('')
})

test('shows a project work item and its cloud computer connection state', () => {
  status = {
    data: {
      availability: { available: false, reason: 'busy', hoursLeft: 1.28 },
      work: [{ sessionId: 'work', title: 'Review notes', online: false }],
    },
    isError: false,
    isLoading: false,
    isSuccess: true,
  }
  const markup = renderToStaticMarkup(
    <CloudWorkStatus teamId="team" projectId="project" onOpen={() => {}} />,
  )

  expect(markup).toContain('busy')
  expect(markup).toContain('Review notes')
  expect(markup).toContain('Offline')
  expect(markup).toContain('1.2 hr left this month')
})
