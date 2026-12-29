import { expect, spyOn, test } from 'bun:test'

import { config } from '@/config'
import { nuphosToolsMcp } from '@/lib/claude-code-preview/nuphos-tools-mcp'

import { normalizeDirectChatUiCatalog } from '../chat-ui/ui-catalog-capabilities'
import * as accounts from '../mail/accounts'
import * as mail from '../mail/plugin'

import { FOLLOW_UP_TOOL, FOLLOW_UP_UI } from '../mail/follow-up-capability'
import { offeredEmailFollowUp } from './email-follow-up-tool'
import { withBergaFullAccess } from './full-access-test-support'
import * as turn from './private-turn'

test('only a capable private human Berga turn can offer the confirmation form', async () => {
  const active = spyOn(mail, 'mailActive').mockResolvedValue(true)
  const audience = spyOn(turn, 'privateTurn').mockResolvedValue(true)
  const sealing = spyOn(accounts, 'mailSealingReady').mockReturnValue(true)
  const enabled = spyOn(mail, 'mailEnabled').mockReturnValue(true)
  const flag = 'MEXERICA_MAIL_FOLLOW_UPS'
  const previous = process.env[flag]

  try {
    process.env[flag] = 'true'
    expect(config.mexericaMail.followUps).toBe(true)
    const ctx = {
      userId: 'owner',
      teamId: 'team',
      sessionId: 'berga',
      locale: 'pt-BR',
      conversationOwnerUserId: 'owner',
      bergaRole: 'leader',
      turnOrigin: 'user',
      turnHuman: true,
      ownerRequestId: 'request',
      turnKey: 'turn',
      uiCatalog: normalizeDirectChatUiCatalog(['info-card@1', FOLLOW_UP_UI]),
    } as const
    const scoped = { ...ctx, uiCatalog: ctx.uiCatalog && [...ctx.uiCatalog] }
    const { surface, tools } = await withBergaFullAccess(false, () => nuphosToolsMcp(scoped))
    const definition = surface.toolDefinitions.find(
      (tool) => (tool as { name: string }).name === FOLLOW_UP_TOOL,
    )

    expect(definition).toMatchObject({ _meta: { 'anthropic/alwaysLoad': true } })
    expect(
      (await tools[FOLLOW_UP_TOOL]!({ action: 'prepare', mode: 'approval', reference: '42' }))
        .structuredContent,
    ).toEqual({ status: 'confirmation_required' })
    expect((await tools[FOLLOW_UP_TOOL]!({ action: 'list' })).structuredContent).toEqual({
      status: 'list_available',
    })
    expect(
      (await tools[FOLLOW_UP_TOOL]!({ action: 'prepare', accountId: 'a', send: true })).isError,
    ).toBe(true)
    expect(
      (await tools[FOLLOW_UP_TOOL]!({ action: 'prepare', localTime: '2030-01-10' })).isError,
    ).toBe(true)

    expect(await offeredEmailFollowUp({ ...scoped, uiCatalog: undefined })).toEqual([])
    expect(await offeredEmailFollowUp({ ...scoped, bergaRole: 'specialist' })).toEqual([])
    expect(await offeredEmailFollowUp({ ...scoped, turnOrigin: 'trigger' })).toEqual([])
    expect(await offeredEmailFollowUp({ ...scoped, turnHuman: false })).toEqual([])
    expect(await offeredEmailFollowUp({ ...scoped, callerTurnKey: 'stale' })).toEqual([])
    expect(
      await offeredEmailFollowUp({ ...scoped, conversationOwnerUserId: 'someone-else' }),
    ).toEqual([])
    expect(await offeredEmailFollowUp({ ...scoped, ownerRequestId: undefined })).toEqual([])
    audience.mockResolvedValue(false)
    expect((await tools[FOLLOW_UP_TOOL]!({ action: 'list' })).isError).toBe(true)
    expect(await offeredEmailFollowUp(scoped)).toEqual([])
    audience.mockResolvedValue(true)
    active.mockResolvedValue(false)
    expect(await offeredEmailFollowUp(scoped)).toEqual([])
  } finally {
    for (const mock of [active, audience, sealing, enabled]) mock.mockRestore()
    if (previous === undefined) delete process.env[flag]
    else process.env[flag] = previous
  }
})
