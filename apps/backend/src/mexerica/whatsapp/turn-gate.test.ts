import { describe, expect, test } from 'bun:test'

import { turnsOn, turnsOnFor } from './turn-gate'

import type { MexericaWhatsappSettings } from '@/config/mexerica-whatsapp'

const ready: MexericaWhatsappSettings = {
  enabled: true,
  bridgeUrl: 'unix:/run/mexerica-whatsapp/bridge.sock',
  bridgeToken: 'b'.repeat(32),
  sessionKey: 'a'.repeat(64),
  sessionKeyPrevious: undefined,
  turnMcpUrl: 'https://api.example/mexerica-whatsapp-turn/mcp',
}

describe('turn gate', () => {
  test('a pilot list runs turns only for its teams', () => {
    const pilot = { ...ready, turnTeams: ['team-test'] }

    expect(turnsOn(pilot)).toBe(true)
    expect(turnsOnFor(pilot, 'team-test')).toBe(true)
    expect(turnsOnFor(pilot, 'team-other')).toBe(false)
  })

  test('turns for every team only with the switch on', () => {
    expect(turnsOn(ready)).toBe(false)
    expect(turnsOnFor(ready, 'team-test')).toBe(false)
    expect(turnsOnFor({ ...ready, turnTeams: [] }, 'team-test')).toBe(false)
    expect(turnsOnFor({ ...ready, runTurns: true }, 'team-other')).toBe(true)
  })

  test('nothing runs with the area off or without the https:// turn MCP', () => {
    for (const settings of [
      { ...ready, enabled: false },
      { ...ready, turnMcpUrl: undefined },
      { ...ready, turnMcpUrl: 'http://backend.mexerica.svc:3000/mexerica-whatsapp-turn/mcp' },
    ]) {
      expect(turnsOn({ ...settings, runTurns: true })).toBe(false)
      expect(turnsOnFor({ ...settings, turnTeams: ['team-test'] }, 'team-test')).toBe(false)
    }
  })
})
