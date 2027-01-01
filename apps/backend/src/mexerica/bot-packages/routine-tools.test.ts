import { afterAll, afterEach, expect, spyOn, test } from 'bun:test'

import { config } from '@/config'
import * as identity from '@/lib/identity/shared'

import { researchDeps } from '../research/test-doubles'
import * as wiring from '../research/wiring'
import * as websearch from '../websearch/tools'

import * as context from './context'
import { packageRoutineTools } from './routine-tools'
import { webModule } from './routine-web'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const ctx = {
  userId: 'ana',
  teamId: '6b36717e6b9fa8fb2b8272ea',
  sessionId: 'bot',
  turnKey: 'turn',
  callerTurnKey: 'turn',
  callerTurnOrigin: 'trigger',
  packageRoutine: true,
} as unknown as PreviewToolContext
const text = 'Simples Nacional: prazo, defesa e carga parada.'
const spies = [
  spyOn(context, 'readPackage').mockResolvedValue({
    installed: {
      packageId: 'x',
      commands: [],
      skills: [{ key: 'a', needs: [], files: [{ text }] }],
    },
  } as never),
  spyOn(identity, 'teams').mockReturnValue({
    findOne: () => Promise.resolve({ name: 'Carga Parada' }),
  } as never),
]

const { enabled } = config.mexericaResearch

afterEach(() => {
  config.mexericaResearch.enabled = enabled
})
afterAll(() => {
  for (const spy of spies) spy.mockRestore()
})

test('the web tools of a routine are given the checked search, with its package and team', async () => {
  config.mexericaResearch.enabled = false
  const web = spyOn(websearch, 'webSearchToolModule')

  await packageRoutineTools(ctx)
  const engine = web.mock.calls[0]?.[1]?.engine

  web.mockRestore()
  const scope = { userId: 'ana', sessionId: 'bot', turnKey: 'turn' }

  for (const query of ['prazo Lumiarte', 'defesa carga parada'])
    await expect(engine!.search({ query }, scope)).rejects.toMatchObject({
      code: 'private_data_refused',
    })
})

const WAYS = {
  'a routine with its connections listed': (turn: PreviewToolContext) => packageRoutineTools(turn),
  'a routine that runs as an ordinary turn': async (turn: PreviewToolContext) => [
    await webModule({ ...turn, packageRoutine: undefined, packageTurn: true }),
  ],
}

for (const [name, modulesOf] of Object.entries(WAYS))
  test(`on the person's own key, ${name} is given the checked search`, async () => {
    config.mexericaResearch.enabled = true
    const turn = { ...ctx, turnOrigin: 'trigger' as const }
    const { teamId, userId, sessionId } = turn
    const research = researchDeps()

    await research.choices.setActive(userId, 'exa')
    await research.choices.allowBot(userId, 'exa', sessionId, true)
    const wired = spyOn(wiring, 'researchRunDeps').mockReturnValue({
      ...research.deps,
      bot: () => Promise.resolve({ teamId, userId, sessionId }),
    })
    const modules = await modulesOf(turn)

    wired.mockRestore()
    const search = modules.map((one) => one.handlers(turn).research_search).find(Boolean)

    for (const query of ['prazo Lumiarte', 'defesa carga parada'])
      expect(JSON.stringify(await search!({ query }))).toContain('private_data_refused')
    expect(research.calls).toEqual([])
    await search!({ query: 'prazo Simples Nacional' })
    expect(research.calls).toHaveLength(1)
  })
