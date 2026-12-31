import { afterEach, expect, spyOn, test } from 'bun:test'

import * as identity from '@/lib/identity/shared'

import * as websearch from '../websearch/tools'

import * as context from './context'
import { packageRoutineTools } from './routine-tools'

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

afterEach(() => {
  for (const spy of spies) spy.mockRestore()
})

test('the web tools of a routine are given the checked search, with its package and team', async () => {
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
