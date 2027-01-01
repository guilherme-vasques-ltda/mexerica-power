import { readFileSync } from 'node:fs'

import { expect, test } from 'bun:test'

import { researchToolModuleWith } from '../research/module'
import { BOT, makerTurn, researchDeps, secretOf } from '../research/test-doubles'

import { PRIVATE, TEAM } from './private-data.fixture'
import { packageWords } from './routine-search'
import { routineResearch } from './routine-web'

const packages = new URL(
  '../../../../desktop/electron/mexerica/bot-packages/packages/',
  import.meta.url,
)
const read = (path: string) => JSON.parse(readFileSync(new URL(path, packages), 'utf8'))

/** Every routine of the two tax Agents, with what it could ask the web in general terms. */
const GENERAL = {
  'gestao-tributaria-br': 'Simples Nacional reforma IBS CBS 2026',
  'contabilidade-brasil': 'Simples Nacional DOU CGSN 2026',
}
const ROUTINES = Object.entries(GENERAL).flatMap(([id, general]) => {
  const files = Object.values(read(`${id}/files.json`) as Record<string, string>)
  const words = packageWords({
    skills: [
      {
        key: 'all',
        version: '1',
        description: '',
        needs: [],
        files: files.map((text) => ({ path: 'SKILL.md', text })),
      },
    ],
  })
  const { bots } = read(`${id}/manifest.json`) as { bots: { schedules: { name: string }[] }[] }

  return bots.flatMap((bot) => bot.schedules.map(({ name }) => ({ id, name, general, words })))
})

async function routine(words: ReadonlySet<string>, ready = true) {
  const research = researchDeps()

  if (ready) {
    await research.choices.setActive(BOT.userId, 'exa')
    await research.choices.allowBot(BOT.userId, 'exa', BOT.sessionId, true)
  }
  const ctx = makerTurn({
    turnKey: crypto.randomUUID(),
    turnOrigin: 'trigger',
    turnHuman: false,
    packageTurn: true,
  })
  const own = await researchToolModuleWith(ctx, {
    ...research.deps,
    ownerPost: () => Promise.resolve(true),
  })
  const module = routineResearch(own, () => Promise.resolve({ words, teamName: TEAM }))
  const { research_search: search, research_read_page: open } = module.handlers(ctx)

  return {
    ...research,
    names: module.definitions.map((tool) => (tool as { name: string }).name),
    search: (query: string) => search!({ query }),
    open: (url: string) => open!({ url }),
  }
}

test('the two tax Agents bring ten routines', () => {
  expect(ROUTINES).toHaveLength(10)
})

for (const { id, name, general, words } of ROUTINES)
  test(`${id}, ${name}: searches on the person's key and never sends private data`, async () => {
    const run = await routine(words)

    for (const value of Object.values(PRIVATE)) {
      const said = JSON.stringify(await run.search(`${general} ${value}`))

      expect(said).toContain('private_data_refused')
      expect(said).not.toContain(value)
    }
    expect(run.calls).toEqual([])
    const found = await run.search(general)

    expect(found.isError).toBeUndefined()
    expect(run.calls).toHaveLength(1)
    expect(JSON.stringify(run.calls)).toContain(general)
    expect(JSON.stringify(found)).not.toContain(secretOf('exa'))
    expect(run.metered).toEqual([expect.objectContaining({ provider: 'exa', keySource: 'own' })])
  })

test('a page its own search returned opens, and an address with private data does not', async () => {
  const run = await routine(ROUTINES[0]!.words)

  expect(JSON.stringify(await run.open('https://lumiarte.example.com/'))).toContain(
    'private_data_refused',
  )
  expect(JSON.stringify(await run.open('https://news.example.com/first'))).toContain(
    'private_data_refused',
  )
  await run.search(ROUTINES[0]!.general)
  await run.open('https://news.example.com/first')
  expect(run.calls).toHaveLength(2)
})

test('without a key, or with the Agent not let in, nothing is sent and the person is told', async () => {
  const { words, general } = ROUTINES[0]!
  const off = await routine(words, false)
  const left = await routine(words)
  const keyless = await routine(words)

  await left.choices.allowBot(BOT.userId, 'exa', BOT.sessionId, false)
  keyless.keys.delete('exa')
  for (const [run, code] of [
    [off, 'research_off'],
    [left, 'research_not_allowed'],
    [keyless, 'research_key_missing'],
  ] as const) {
    const said = JSON.stringify(await run.search(general))

    expect(run.names).toEqual(['research_search', 'research_read_page'])
    expect(said).toContain(`research_not_set_up: ${code}: `)
    expect(said).toContain('did not search the internet')
    expect(run.calls).toEqual([])
  }
})
