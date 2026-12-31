import { ToolSchema } from '@modelcontextprotocol/core'
import { expect, spyOn, test } from 'bun:test'

import { config } from '@/config'
import { nuphosToolsMcp } from '@/lib/claude-code-preview/nuphos-tools-mcp'
import { handleMcpMessage } from '@/lib/mcp/protocol'

import { normalizeDirectChatUiCatalog } from '../chat-ui/ui-catalog-capabilities'
import * as accounts from '../mail/accounts'
import { FOLLOW_UP_TOOL, FOLLOW_UP_UI } from '../mail/follow-up-capability'
import * as mail from '../mail/plugin'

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
      bergaRole: 'leader',
      turnOrigin: 'user',
      turnHuman: true,
      ownerRequestId: 'request',
      turnKey: 'turn',
      uiCatalog: normalizeDirectChatUiCatalog(['info-card@1', FOLLOW_UP_UI]),
    } as const
    const scoped = { ...ctx, uiCatalog: ctx.uiCatalog && [...ctx.uiCatalog] }
    const { surface, tools } = await withBergaFullAccess(false, () => nuphosToolsMcp(scoped))
    const advertised = await handleMcpMessage(
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      tools,
      surface,
    )
    const listed = (advertised as { result: { tools: { name: string }[] } }).result.tools
    const definition = listed.find((tool) => tool.name === FOLLOW_UP_TOOL)

    expect(ToolSchema.safeParse(JSON.parse(JSON.stringify(definition))).success).toBe(true)
    expect(definition).toMatchObject({ _meta: { 'anthropic/alwaysLoad': true } })
    const call = (args: Record<string, unknown>) =>
      handleMcpMessage(
        {
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name: FOLLOW_UP_TOOL, arguments: args },
        },
        tools,
        surface,
      )

    expect(await call({ action: 'prepare', mode: 'approval', reference: '42' })).toMatchObject({
      result: { structuredContent: { status: 'confirmation_required' } },
    })
    expect(await call({ action: 'list' })).toMatchObject({
      result: { structuredContent: { status: 'list_available' } },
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
    expect((await tools[FOLLOW_UP_TOOL]!({ action: 'list', mode: 'reply' })).isError).toBe(true)
    const { tools: delegatedTools, surface: delegatedSurface } = await withBergaFullAccess(
      false,
      () => nuphosToolsMcp({ ...scoped, conversationOwnerUserId: 'someone-else' }),
    )

    expect(delegatedTools[FOLLOW_UP_TOOL]).toBeUndefined()
    const delegatedList = await handleMcpMessage(
      { jsonrpc: '2.0', id: 3, method: 'tools/list' },
      delegatedTools,
      delegatedSurface,
    )

    expect(JSON.stringify(delegatedList)).not.toContain(FOLLOW_UP_TOOL)
    expect(
      await handleMcpMessage(
        {
          jsonrpc: '2.0',
          id: 4,
          method: 'tools/call',
          params: { name: FOLLOW_UP_TOOL, arguments: { action: 'list' } },
        },
        delegatedTools,
        delegatedSurface,
      ),
    ).toMatchObject({ result: { isError: true } })
    audience.mockResolvedValue(false)
    expect((await tools[FOLLOW_UP_TOOL]!({ action: 'list' })).isError).toBe(true)
    expect(await offeredEmailFollowUp(scoped)).toEqual([])
    audience.mockResolvedValue(true)
    active.mockResolvedValue(false)
    expect(await offeredEmailFollowUp(scoped)).toEqual([])
  } finally {
    for (const spy of [active, audience, sealing, enabled]) spy.mockRestore()
    if (previous === undefined) delete process.env[flag]
    else process.env[flag] = previous
  }
})
