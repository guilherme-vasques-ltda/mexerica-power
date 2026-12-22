import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, test } from 'bun:test'

import { attributionHeader, parseMessageMetadata } from '@/lib/agent/message-metadata'
import { systemSender } from '@/lib/agent/message-system-sender'
import { triggerMetadata } from '@/lib/agent/trigger-executor'
import { promptMeta } from '@/lib/claude-code-preview/openab-acp-session'
import { mexericaBotCapabilities } from '@/mexerica/default-model/apply'
import { mexericaPromptContext } from '@/mexerica/turn-undo/prompt-context'

import { withAskedBy } from './mark'
import { isOwnMessage, OWN_REQUEST_META, ownRequestMeta, ownRequestOf } from './own-request'

const OWNER = 'user-1'
const MATE = 'user-2'
const at = new Date().toISOString()
const typed = (id: string, more: Record<string, unknown> = {}) => ({
  metadata: {
    version: 1,
    source: 'nuphos',
    sentAt: at,
    sender: { type: 'user', id, displayName: id },
    ...more,
  },
})
const notice = (askedBy?: string) => ({
  metadata: withAskedBy(systemSender('nuphos:decision', 'Nuphos'), askedBy),
})
const local = { userId: OWNER, endpoint: { local: { deviceId: 'd1' } } }
// The shape the Desktop reads (apps/desktop/shared/mexerica/terminal-key.ts).
const fixture = JSON.parse(
  readFileSync(
    join(import.meta.dir, '../../../../desktop/shared/mexerica/own-request.fixture.json'),
    'utf8',
  ),
) as Record<string, unknown>

describe('whose request a message is', () => {
  test('the owner typing, and what their automation or answer sends, is theirs', () => {
    expect(isOwnMessage(typed(OWNER), OWNER)).toBe(true)
    expect(isOwnMessage(notice(OWNER), OWNER)).toBe(true)
    const trigger = { _id: { toHexString: () => 'a'.repeat(24) }, name: 'Daily', teamId: 't' }

    expect(
      isOwnMessage({ metadata: triggerMetadata({ ...trigger, userId: OWNER } as never) }, OWNER),
    ).toBe(true)
    expect(
      isOwnMessage({ metadata: triggerMetadata({ ...trigger, userId: MATE } as never) }, OWNER),
    ).toBe(false)
  })

  test('a teammate, a Bot, an unproven or unknown author is not the owner', () => {
    expect(isOwnMessage(typed(MATE), OWNER)).toBe(false)
    expect(isOwnMessage({ ...typed(OWNER), actorUserId: MATE }, OWNER)).toBe(false)
    expect(isOwnMessage(notice(MATE), OWNER)).toBe(false)
    expect(isOwnMessage(notice(), OWNER)).toBe(false)
    expect(isOwnMessage({}, OWNER)).toBe(false)
    expect(isOwnMessage(typed(OWNER, { source: 'agent.thread' }), OWNER)).toBe(false)
    expect(isOwnMessage(typed(OWNER, { source: 'discord' }), OWNER)).toBe(false)
    expect(isOwnMessage(typed(OWNER, { source: 'slack', unattested: true }), OWNER)).toBe(false)
  })

  test('only a server notice keeps who is behind it', () => {
    const kept = parseMessageMetadata(typed(MATE, { askedBy: OWNER }).metadata)

    expect(kept).not.toHaveProperty('askedBy')
    expect(isOwnMessage(typed(MATE, { askedBy: OWNER }), OWNER)).toBe(false)
    expect(parseMessageMetadata(notice(OWNER).metadata)).toMatchObject({ askedBy: OWNER })
  })

  test('the model never reads it', () => {
    expect(attributionHeader('m1', notice(OWNER).metadata)).not.toContain('askedBy')
  })
})

describe('ownRequestOf', () => {
  test('marks a turn of the owner on their own computer', () => {
    expect(ownRequestOf(local, [typed(OWNER)])).toBe(OWNER)
    expect(ownRequestOf(local, [typed(OWNER), notice(OWNER)])).toBe(OWNER)
  })

  test('one message of someone else, or none at all, leaves it unmarked', () => {
    expect(ownRequestOf(local, [typed(OWNER), typed(MATE)])).toBeUndefined()
    expect(ownRequestOf(local, [typed(OWNER), notice()])).toBeUndefined()
    expect(ownRequestOf(local, [])).toBeUndefined()
  })

  test('a teammate acting in the conversation, or a cloud computer, is never marked', () => {
    expect(ownRequestOf({ ...local, actorUserId: MATE }, [typed(OWNER)])).toBeUndefined()
    expect(ownRequestOf({ userId: OWNER, endpoint: {} }, [typed(OWNER)])).toBeUndefined()
  })
})

describe('what the computer is told', () => {
  test('the shape the Desktop reads, on the prompt itself', () => {
    expect(ownRequestMeta(OWNER)).toEqual(fixture)
    const context = mexericaPromptContext(
      { userId: OWNER, teamId: 't', sessionId: 's', ownRequest: OWNER } as never,
      {} as never,
    )
    const { _meta } = promptMeta(false, { mcpServers: [], ownRequest: context.ownRequest }) as {
      _meta: Record<string, unknown>
    }

    expect(_meta[OWN_REQUEST_META]).toEqual(fixture[OWN_REQUEST_META])
  })

  test('nothing without a known owner', () => {
    expect(ownRequestMeta(undefined)).toEqual({})
    expect(promptMeta(false, { mcpServers: [] })).not.toHaveProperty(['_meta', OWN_REQUEST_META])
  })

  test('the server announces it', () => {
    expect(mexericaBotCapabilities()).toMatchObject({ ownRequest: 1 })
  })
})
