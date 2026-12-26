import { readdirSync, readFileSync } from 'node:fs'

import { expect, test } from 'bun:test'
import { parse } from 'yaml'

import { BUNDLED_DOCS } from '@/mexerica/berga/docs-tool'

const SKILL_DIR = new URL('./skills/mexerica/', import.meta.url)
const REFS_DIR = new URL('./skills/mexerica/references/', import.meta.url)
const CORE_BERGA = new URL('../../../mexerica/agent-prompt/core-berga.md', import.meta.url)

test('the mexerica product skill stays synchronized across references, SKILL.md, core-berga.md and docs-tool', () => {
  const skillMd = readFileSync(new URL('SKILL.md', SKILL_DIR), 'utf8')
  const frontMatter = skillMd.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? ''
  const { name } = parse(frontMatter) as { name: string }

  expect(name).toBe('mexerica')

  const files = readdirSync(REFS_DIR)
    .filter((file) => file.endsWith('.md'))
    .map((file) => file.replace(/\.md$/u, ''))
    .sort((a, b) => a.localeCompare(b))
  const declared = [...BUNDLED_DOCS].sort((a, b) => a.localeCompare(b))

  expect(files).toEqual(declared)

  const coreBerga = readFileSync(CORE_BERGA, 'utf8')

  expect(coreBerga).toContain('doc="list"')
  expect(coreBerga).toContain('section="list"')
  for (const doc of declared) {
    expect(skillMd).toContain(`references/${doc}.md`)
    expect(coreBerga).not.toContain('`' + doc + '`')
    const body = readFileSync(new URL(`${doc}.md`, REFS_DIR), 'utf8')

    expect(body.trim().length).toBeGreaterThan(200)
  }
})

const INTERNAL_NAMES =
  /composio|mexerica engine|\bengine\b|runtime|harness|MEXERICA_(?!docs\b)|NUPHOS_|nuphos|mcp__/iu

test('the product manual Berga reads never names internal pieces, vendors behind Mexerica Plugins or env vars', () => {
  const texts: [string, string][] = [
    ['SKILL.md', readFileSync(new URL('SKILL.md', SKILL_DIR), 'utf8')],
    ['core-berga.md', readFileSync(CORE_BERGA, 'utf8')],
    ...BUNDLED_DOCS.map((doc): [string, string] => [
      doc,
      readFileSync(new URL(`${doc}.md`, REFS_DIR), 'utf8'),
    ]),
  ]

  for (const [name, text] of texts) {
    const hit = text.match(INTERNAL_NAMES)?.[0]

    expect({ name, hit }).toEqual({ name, hit: undefined })
  }
})

const OWN_PRICE = /\$\s?\d[\d.,]*\s*\/\s*(?:mo|month|min|minute|h|hour)\b|\b(?:US|R)\$/iu

test('the product manual quotes no price for what Mexerica sells', () => {
  for (const doc of BUNDLED_DOCS) {
    const hit = readFileSync(new URL(`${doc}.md`, REFS_DIR), 'utf8').match(OWN_PRICE)?.[0]

    expect({ doc, hit }).toEqual({ doc, hit: undefined })
  }
})

test('capability guidance links to bundled details without loading the card recipe', () => {
  const base = new URL('./skills/mexerica-capacidades/', import.meta.url)
  const skill = readFileSync(new URL('SKILL.md', base), 'utf8')

  expect(skill.trim().split(/\s+/u).length).toBeLessThan(160)
  expect(skill).not.toContain('request_user_decision')
  for (const file of ['recursos', 'conexoes']) {
    const path = `references/${file}.md`

    expect(skill).toContain(`](${path})`)
    const text = readFileSync(new URL(path, base), 'utf8')

    expect(text).toContain(file === 'recursos' ? 'mcp_search' : 'credentials: [{provider:"personal",id:"gmail"}]')
  }
})
