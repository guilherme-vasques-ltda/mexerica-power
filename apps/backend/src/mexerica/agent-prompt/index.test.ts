import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { getSystemPrompt, loadTemplate } from '@/lib/agent/system-prompt'
import { renderInstructionsBlock } from '@/lib/instructions/prompt'

import { BRAND_NAME } from '../brand'
import { brandForModel, brandSystemPrompt } from '../model-brand'

import {
  UPSTREAM_OPENING,
  UPSTREAM_REPORTING_HEADING,
  UPSTREAM_ZEABUR_HEADING,
  agentBasePrompt,
  withMexericaCore,
  withMexericaReporting,
} from '.'

const CORE = readFileSync(new URL('./core.md', import.meta.url), 'utf-8')
const UPSTREAM = readFileSync(
  new URL('../../lib/agent/prompts/atlas-agent-system.md', import.meta.url),
  'utf-8',
)
const ORIGIN_NAME = /\bNuphos\b(?!_)/u

// The origin's top-level sections the Bots keep reading. An upstream sync that adds, renames or
// drops one fails here, so someone reads the change before it reaches every Bot.
const UPSTREAM_HEADINGS = [
  '# Research and reports',
  '# Choosing local command tools',
  '# Link task resources to this session',
  '# Never self-limit',
  '# Judgment and persistence',
  '# Authorized operation, and active testing needs consent',
  '# Memory',
  '# Past conversations',
  '# Reporting Nuphos problems',
  '# Discord context',
  '# Final answer visibility (UI)',
]
const CORE_HEADINGS = [
  '# How Mexerica is organized',
  '# How to answer',
  '# Truth',
  '# What counts as permission',
  '# Saving to Notes and People',
]

const headings = (text: string): string[] => [...(text.match(/^# .+$/gmu) ?? [])]
const dirs: string[] = []
const corePromptFlag = config.mexericaAgentCorePrompt
const botIdentity =
  renderInstructionsBlock([], [], { name: 'Nuphos fan', instructions: 'Compare with Nuphos.' }) ??
  ''

beforeEach(() => {
  config.mexericaAgentCorePrompt = true
})

afterEach(() => {
  config.mexericaAgentCorePrompt = corePromptFlag
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
  dirs.length = 0
})

describe('the upstream anchors', () => {
  test('the origin file still has every anchor and heading the core relies on', () => {
    expect(UPSTREAM.startsWith(UPSTREAM_OPENING)).toBe(true)
    expect(headings(UPSTREAM)).toEqual([
      ...UPSTREAM_HEADINGS.slice(0, 3),
      UPSTREAM_ZEABUR_HEADING,
      ...UPSTREAM_HEADINGS.slice(3),
    ])
  })

  test.each([
    [
      'the opening',
      (text: string) => text.replace(UPSTREAM_OPENING, 'You are an agent.'),
      UPSTREAM_OPENING,
    ],
    [
      'the Zeabur section',
      (text: string) => text.replace(UPSTREAM_ZEABUR_HEADING, '# Zeabur'),
      UPSTREAM_ZEABUR_HEADING,
    ],
  ])('fails loudly when %s is gone from the origin file', (_, edit, anchor) => {
    const path = mkdtempSync(join(tmpdir(), 'mexerica-prompt-'))

    dirs.push(path)
    const file = `upstream-without-${String(anchor.length)}.md`

    writeFileSync(join(path, file), edit(UPSTREAM))
    const upstream = loadTemplate(file, pathToFileURL(`${path}/`))

    expect(() => withMexericaCore(upstream, CORE)).toThrow(anchor)
  })
})

describe('agentBasePrompt', () => {
  test('opens with the core, then every origin section once, without Zeabur', async () => {
    const { prompt, slug } = await agentBasePrompt('en-US')

    expect(slug).toBe('atlas-agent-system.md')
    expect(prompt).toStartWith(CORE.trim())
    expect(headings(prompt)).toEqual([...CORE_HEADINGS, ...UPSTREAM_HEADINGS])
    expect(prompt).not.toContain('Zeabur')
    expect(prompt).not.toContain(UPSTREAM_OPENING)
    expect(prompt).toContain('You work on whatever the team hands you.')
  })

  test('exact record requests stop on a miss before broadening to a nearby ID', async () => {
    const { prompt } = await agentBasePrompt('pt-BR')

    expect(prompt).toContain('Search it intact, alone. On a miss, stop and say so.')
    expect(prompt).toContain('Never shorten or suggest similar IDs')
  })

  test('branded with a Bot identity behind it, no origin name and every identifier kept', async () => {
    const { prompt } = await agentBasePrompt('en-US')
    const branded = brandSystemPrompt(`${prompt}\n\n${botIdentity}`)

    expect(branded).toStartWith(CORE.trim())
    expect(branded).toEndWith(botIdentity)
    expect(branded.slice(0, -botIdentity.length)).not.toMatch(ORIGIN_NAME)
    expect(branded).toContain('# Reporting Mexerica problems')
    expect(branded).toContain('(`<nuphos_bot_identity>`)')
    expect(branded).toContain('starting with `nuphos`')
    expect(brandForModel('`nuphos-agent-skills-prod`')).toBe('`nuphos-agent-skills-prod`')
    expect(branded).toContain('`mexerica-capacidades`')
    expect(branded).toContain('`project_wiki_search`')
    expect(branded).toContain('`wiki_search`')
    expect(branded).toContain('do not reuse earlier results or ask for a pasted copy')
    expect(branded).toContain('No `project_wiki_search`? Never hunt or delegate')
    expect(branded).toContain('references/conexoes.md')
    expect(branded).toContain('For external research, search allowed sources first')
    expect(branded).not.toContain('Before you answer, search:')
    expect(branded).toContain('Stop per answered fact')
    expect(branded).not.toContain('credentials:[{provider:"personal",id:"gmail"}]')
    expect(branded).toContain('honor the requested path')
    expect(branded).not.toContain('Save it the moment')
    expect(branded).toContain(`You are the ${BRAND_NAME} Agent.`)
  })

  test('reports through the card, never the public route', async () => {
    const { prompt } = await agentBasePrompt('en-US')
    const section = prompt.slice(prompt.indexOf(UPSTREAM_REPORTING_HEADING))

    expect(section).toContain('mexerica_report_problem')
    expect(section).toContain('`@dev`')
    expect(prompt).not.toContain('POST /feedback')
    expect(section.indexOf('\n# ')).toBeGreaterThan(0)
  })

  test('the reporting section is required: without it the splice fails loudly', () => {
    expect(() =>
      withMexericaReporting(UPSTREAM.replace(UPSTREAM_REPORTING_HEADING, '# Reports'), 'x'),
    ).toThrow(UPSTREAM_REPORTING_HEADING)
  })

  test('falls back to the origin prompt when an anchor is gone', async () => {
    const path = mkdtempSync(join(tmpdir(), 'mexerica-prompt-'))
    const file = join(path, 'atlas-agent-system.md')

    dirs.push(path)
    writeFileSync(file, UPSTREAM.replace(UPSTREAM_ZEABUR_HEADING, '# Zeabur'))
    utimesSync(file, new Date(0), new Date(0))

    const prompt = await agentBasePrompt('pt-BR', pathToFileURL(`${path}/`))

    expect(prompt).toEqual(await getSystemPrompt('pt-BR'))
    expect(prompt.prompt).toStartWith(UPSTREAM_OPENING)
  })

  test('with the flag off, serves the origin prompt byte for byte', async () => {
    config.mexericaAgentCorePrompt = false

    expect(await agentBasePrompt('pt-BR')).toEqual(await getSystemPrompt('pt-BR'))
  })

  test('with the flag off, the branded base and Bot identity keep the origin name only in the Bot’s own text', async () => {
    config.mexericaAgentCorePrompt = false
    const { prompt } = await agentBasePrompt('en-US')
    const branded = brandSystemPrompt(`${prompt}\n\n${botIdentity}`)

    expect(branded).toStartWith(`You are the ${BRAND_NAME} Agent. ${BRAND_NAME} is an open source`)
    expect(branded).not.toContain('# How Mexerica is organized')
    expect(branded).not.toContain('Zeabur')
    expect(branded).toEndWith(botIdentity)
    expect(branded.slice(0, -botIdentity.length)).not.toMatch(ORIGIN_NAME)
  })

  test('branded, the agent knows it can reach a teammate or their Bot', async () => {
    const { prompt } = await agentBasePrompt('en-US')
    const branded = brandSystemPrompt(prompt)

    expect(branded).toContain('`team_directory`')
    expect(branded).toContain('`channel_post`')
    expect(branded).toContain('`channel_create`')
    expect(branded).toContain(`a normal ${BRAND_NAME} feature`)
    expect(branded).not.toMatch(ORIGIN_NAME)
    expect(branded).toContain('Never say a message was delivered unless a tool call sent it')
  })
})

describe('core.md', () => {
  test('stays within its size budget and has no placeholder left', () => {
    expect(CORE.length).toBeLessThanOrEqual(3600)
    expect(CORE).not.toContain('{{')
    expect(CORE).not.toMatch(ORIGIN_NAME)
  })

  // It opens every conversation and is what providers cache: growing it is a choice, made here.
  test('the whole fixed block stays within its size budget', async () => {
    const { prompt } = await agentBasePrompt('en-US')

    expect(prompt.length).toBeLessThanOrEqual(19_500)
  })
})
