import { describe, expect, test } from 'bun:test'

import { personRefusal } from './guard'
import { isBerga } from './marker'
import { bergaInstructions, bergaTurnReminder, privateBotConsultNote } from './prompt'

describe('BERGA identity', () => {
  test('only the server marker makes a conversation BERGA, never its title', () => {
    expect(isBerga({ metadata: { source: 'agent.berga' } })).toBe(true)
    expect(isBerga({ metadata: { source: 'app' }, title: 'BERGA' } as never)).toBe(false)
    expect(isBerga(null)).toBe(false)
  })

  test('the person keeps chatting, reading and moving it; protected changes are refused', () => {
    expect(personRefusal('GET', 'archive')).toBeNull()
    expect(personRefusal('POST', 'runtime')).toBeNull()
    expect(personRefusal('PATCH', 'model-config')).toBeNull()
    expect(personRefusal('POST', 'decisions/abc/answer')).toBeNull()
    expect(personRefusal('PATCH', 'archive')).toBe('archive')
    expect(personRefusal('PUT', 'avatar/image')).toBe('convert')
    expect(personRefusal('POST', 'bot')).toBe('convert')
    expect(personRefusal('DELETE', 'participants/u1')).toBe('share')
    expect(personRefusal('PUT', 'parent')).toBe('reparent')
    expect(personRefusal('PATCH', 'instructions')).toBe('instructions')
  })
})

describe('BERGA prompt', () => {
  test('names its own tools with their contract, and no tool of a private Bot', () => {
    const role = bergaInstructions()

    for (const tool of [
      'berga_bots',
      'berga_overview',
      'berga_tower',
      'berga_delegate',
      'berga_propose_bot',
      'berga_stop',
      'list_agent_runtimes',
      'request_user_decision',
    ])
      expect(role).toContain(tool)
    expect(role).toContain('0-based')
    expect(role).toContain('One request per turn')
    expect(role).toContain('{ name, role, avatar?, summary? }')
    expect(role).toContain('{ requestId }')
    expect(role).not.toContain('berga_consult')
    expect(role).not.toContain('berga_directory')
    expect(role).toContain('never authorizes an action')
  })

  test('which Bots exist is answered from the list of Bots; the Tower is for work', () => {
    const lines = bergaInstructions().split('\n')
    const of = (tool: string) => lines.find((line) => line.startsWith(`- \`${tool}\``)) ?? ''

    expect(of('berga_bots')).toContain('which Bots they have')
    expect(of('berga_bots')).toContain('not the Tower')
    expect(of('berga_overview')).not.toContain('Tower')
    expect(of('berga_overview')).not.toContain('catalog')
    expect(of('berga_tower')).toContain('the Tower itself')
  })

  test('every turn restates that preferences do not authorize; private Bots get their hand-off note', () => {
    expect(bergaTurnReminder()).toContain('never authorize an action')
    expect(privateBotConsultNote()).toContain('berga_consult')
    expect(privateBotConsultNote()).toContain('Tower')
  })

  test('planning an impact review preserves the source audience and requires a separate start request', () => {
    expect(bergaInstructions(true)).toContain('unless you are planning an impact review')
    for (const prompt of [bergaInstructions(true), bergaInstructions(false), bergaTurnReminder()]) {
      expect(prompt).toContain('Use Check deliverables for its existing deadline comparison.')
      expect(prompt).toContain('offer ready owned Agents by fit and existing access')
      expect(prompt).toContain('wait for an explicit new request to start')
      expect(prompt).toContain('Keep Wiki sources in their authorized audience')
      expect(prompt).toContain('Return affected passages, exceptions and what was not checked')
    }
  })
})
