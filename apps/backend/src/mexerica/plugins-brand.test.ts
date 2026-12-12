import { expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'

import { PLUGINS_BRAND_NAME, pluginsBrandText } from './brand'
import { boundedResult } from './composio-action-parts'
import { renderCatalogPrompt } from './composio-catalog-prompt'

const SKILLS = new URL('../lib/agent/builtin-skills/skills/', import.meta.url)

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
  'canva',
  'composio-catalog',
  'figma',
  'google-workspace',
  'microsoft-365',
  'supabase',
  'trello',
  'triggers',
  'vercel',
])('the built-in %s skill uses the same public brand', (skill) => {
  const source = readFileSync(new URL(`${skill}/SKILL.md`, SKILLS), 'utf8')

  expect(source).toContain(PLUGINS_BRAND_NAME)
  expect(source).not.toMatch(/\b(?:Composio|Nuphos)\b/u)
})

test('built-in skill text does not direct the model to the upstream toolkit documentation', () => {
  const links = readdirSync(SKILLS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => new URL(`${entry.name}/SKILL.md`, SKILLS))
    .filter((file) => existsSync(file) && /docs\.composio\.dev/iu.test(readFileSync(file, 'utf8')))

  expect(links).toEqual([])
})

test('Google Workspace keeps executable examples and describes the hosted fallback without internal names', () => {
  const source = readFileSync(new URL('google-workspace/SKILL.md', SKILLS), 'utf8')
  const prose = source.replace(/^```[\s\S]*?^```[^\n]*/gmu, '')

  expect(source).toContain('bash skills/google-workspace/scripts/composio.sh <teamId>')
  expect(source).toContain('GOOGLE_CONNECTION_ID=<id>')
  expect(prose).toContain('no token is available')
  expect(prose).not.toMatch(/composio\.sh|personal_credential_via_composio/iu)
})

test('the email trigger example keeps its wire values', () => {
  const source = readFileSync(new URL('triggers/SKILL.md', SKILLS), 'utf8')

  expect(source).toContain('"triggerType": "composio"')
  expect(source).toContain('"composio": { "event": "gmail.new_message" }')
})
