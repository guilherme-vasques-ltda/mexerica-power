import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

import { PLUGINS_BRAND_NAME, pluginsBrandText } from './brand'
import { boundedResult } from './composio-action-parts'
import { renderCatalogPrompt } from './composio-catalog-prompt'

test('display branding leaves protocol identifiers and provider URLs unchanged', () => {
  const technical = 'composio_api /teams/fixture/composio/execute https://backend.composio.dev'
  const text = `Composio request failed for a Composio-managed connection. ${technical}`

  expect(pluginsBrandText(text)).toBe(
    `${PLUGINS_BRAND_NAME} request failed for a ${PLUGINS_BRAND_NAME}-managed connection. ${technical}`,
  )
  expect(pluginsBrandText(technical)).toBe(technical)
})

test('tool failure text is branded without altering the service data', () => {
  const data = { title: 'Composio meeting' }

  expect(boundedResult({ successful: false, data, error: 'Composio request failed' })).toEqual({
    successful: false,
    data,
    error: `${PLUGINS_BRAND_NAME} request failed`,
    truncated: false,
  })
})

test('the model-facing catalog prompt uses the brand and retains the skill invocation', () => {
  const prompt = renderCatalogPrompt(
    [{ id: 'fixture', name: 'Fixture', service: 'notion', identity: null }],
    'team-fixture',
  )

  expect(prompt).toContain(PLUGINS_BRAND_NAME)
  expect(prompt).toContain('bash skills/composio-catalog/scripts/catalog.sh team-fixture')
  expect(prompt).not.toMatch(/\bComposio\b/u)
})

test.each([
  'composio-catalog',
  'figma',
  'google-workspace',
  'supabase',
  'trello',
  'triggers',
  'vercel',
])('the built-in %s skill uses the same public brand', (skill) => {
  const source = readFileSync(
    new URL(`../lib/agent/builtin-skills/skills/${skill}/SKILL.md`, import.meta.url),
    'utf8',
  )

  expect(source).toContain(PLUGINS_BRAND_NAME)
  expect(source).not.toMatch(/\bComposio\b/u)
})
