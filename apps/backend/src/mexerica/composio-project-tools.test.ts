import { expect, test } from 'bun:test'

import { composioProject, projectAction } from './composio-project-tools'

const sentry = composioProject.parse({ toolkit: 'sentry', organization: 'fixture', projectId: '1' })
const posthog = composioProject.parse({ toolkit: 'posthog', region: 'eu', projectId: '2' })

test('the Sentry operation uses the server binding instead of a user-supplied project', () => {
  const action = 'SENTRY_ACCESS_PROJECT_INFORMATION'

  expect(projectAction(sentry, action, {})).toEqual({
    slug: action,
    version: '20261116_00',
    arguments: { organization_id_or_slug: 'fixture', project_id_or_slug: '1' },
  })
  expect(() => projectAction(sentry, action, { project_id_or_slug: '2' })).toThrow()
  expect(() => projectAction(sentry, action, { organization_id_or_slug: 'elsewhere' })).toThrow()
  expect(() => projectAction(sentry, 'SENTRY_DELETE_PROJECT_BY_ID', {})).toThrow()
})

test('PostHog accepts only bounded pagination for the configured project', () => {
  const action = 'POSTHOG_RETRIEVE_PROJECT_INSIGHTS_WITH_PAGINATION'

  expect(projectAction(posthog, action, { limit: 10 })).toEqual({
    slug: action,
    version: '20261124_00',
    arguments: { project_id: '2', limit: 10, offset: 0, format: 'json' },
  })
  expect(() => projectAction(posthog, action, { limit: 26 })).toThrow()
  expect(() => projectAction(posthog, action, { project_id: '1' })).toThrow()
  expect(() => projectAction(posthog, action, { arguments: { project_id: '1' } })).toThrow()
  expect(() => projectAction(posthog, action, { format: 'csv' })).toThrow()
  expect(() => projectAction(posthog, 'POSTHOG_CREATE_AI_INSIGHT', {})).toThrow()
})
