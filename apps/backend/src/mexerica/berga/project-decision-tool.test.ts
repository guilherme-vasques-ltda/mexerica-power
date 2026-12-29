import { expect, spyOn, test } from 'bun:test'

import { DECISION_UI } from '../projects/decision-capability'

import * as turn from './private-turn'
import { offeredProjectDecisions } from './project-decision-tool'

test('a project decision tool opens only a card and refuses external or delegated turns at execution', async () => {
  const audience = spyOn(turn, 'privateTurn').mockResolvedValue(true)
  const ctx = {
    userId: 'owner',
    teamId: 'team',
    sessionId: 'berga',
    locale: 'pt-BR',
    bergaRole: 'leader',
    turnOrigin: 'user',
    turnHuman: true,
    ownerRequestId: 'request',
    turnKey: 'turn',
    uiCatalog: [DECISION_UI],
  } as const
  const privateOwner = { ...ctx, uiCatalog: [...ctx.uiCatalog] }

  try {
    const [module] = await offeredProjectDecisions(privateOwner)
    const name = 'berga_project_decision'

    expect(module?.definitions).toHaveLength(1)
    expect(Object.keys(module?.handlers(privateOwner) ?? {})).toEqual([name])
    const args = { action: 'prepare' }

    expect(
      await module?.handlers({ ...privateOwner, turnOrigin: 'trigger' })[name]?.(args),
    ).toMatchObject({ isError: true })
    expect(
      await module?.handlers({ ...privateOwner, callerTurnKey: 'delegated' })[name]?.(args),
    ).toMatchObject({ isError: true })
    expect(
      await module
        ?.handlers({ ...privateOwner, conversationOwnerUserId: 'someone-else' })
        [name]?.(args),
    ).toMatchObject({ isError: true })
    expect(await module?.handlers(privateOwner)[name]?.({ action: 'confirm' })).toMatchObject({
      isError: true,
    })
    audience.mockResolvedValue(false)
    expect(await module?.handlers(privateOwner)[name]?.(args)).toMatchObject({ isError: true })
    expect(await offeredProjectDecisions(privateOwner)).toEqual([])
  } finally {
    audience.mockRestore()
  }
})
