// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { autoRule, decide, ruleFits, spendCap, spendUnitsOf } from './auto-policy'

import type { AutoTarget, AutoTurn } from './auto-policy'

const person: AutoTurn = {
  person: true,
  wake: false,
  voice: false,
  external: false,
  audience: 'owner',
  readOverview: false,
  onlyPlanTools: true,
}
const rule = { maxSteps: 2, maxPerDay: 3, spendLimit: 10 }
const capy: AutoTarget = {
  id: 'capy',
  target: { provider: 'capy', project: 'p' },
  grant: 'approve',
  rule,
  canStop: true,
}
const devin: AutoTarget = {
  id: 'devin',
  target: { provider: 'devin', project: 'o/r', acuLimit: 5 },
  grant: 'approve',
  rule: { maxSteps: 1, maxPerDay: 1 },
  canStop: true,
}
const manual: AutoTarget = { ...capy, id: 'manual', rule: undefined }
const steps = (...ids: string[]) => ids.map((destination) => ({ destination }))

describe('auto dispatch policy', () => {
  const cases: [string, Parameters<typeof decide>[0], ReturnType<typeof decide>][] = [
    [
      'inside the caps',
      { turn: person, steps: steps('capy'), targets: [capy], sentToday: {} },
      { auto: true, caps: [10] },
    ],
    [
      'local steps ride along with an auto connection',
      { turn: person, steps: steps('local', 'capy'), targets: [capy], sentToday: {} },
      { auto: true, caps: [null, 10] },
    ],
    [
      'Devin holds its own ACU limit',
      { turn: person, steps: steps('devin'), targets: [devin], sentToday: {} },
      { auto: true, caps: [5] },
    ],
    [
      'Devin without an ACU limit asks',
      {
        turn: person,
        steps: steps('devin'),
        targets: [{ ...devin, target: { provider: 'devin', project: 'o/r' } }],
        sentToday: {},
      },
      { auto: false, reason: 'spend' },
    ],
    [
      'mixing auto and approve asks',
      { turn: person, steps: steps('capy', 'manual'), targets: [capy, manual], sentToday: {} },
      { auto: false, reason: 'no_rule' },
    ],
    [
      'only local steps ask',
      { turn: person, steps: steps('local'), targets: [capy], sentToday: {} },
      { auto: false, reason: 'no_rule' },
    ],
    [
      'more steps than the cap asks',
      { turn: person, steps: steps('capy', 'capy', 'capy'), targets: [capy], sentToday: {} },
      { auto: false, reason: 'steps' },
    ],
    [
      'the daily cap reached asks',
      { turn: person, steps: steps('capy'), targets: [capy], sentToday: { capy: 3 } },
      { auto: false, reason: 'daily' },
    ],
    [
      'a refused key asks',
      { turn: person, steps: steps('capy'), targets: [{ ...capy, refused: true }], sentToday: {} },
      { auto: false, reason: 'refused' },
    ],
    [
      'a status-only grant asks',
      {
        turn: person,
        steps: steps('capy'),
        targets: [{ ...capy, grant: 'status' }],
        sentToday: {},
      },
      { auto: false, reason: 'no_rule' },
    ],
    [
      'a service without a spend reading asks',
      {
        turn: person,
        steps: steps('t3'),
        targets: [{ ...capy, id: 't3', target: { provider: 't3', project: 'p' } }],
        sentToday: {},
      },
      { auto: false, reason: 'spend' },
    ],
    [
      'a service that cannot be interrupted asks',
      { turn: person, steps: steps('capy'), targets: [{ ...capy, canStop: false }], sentToday: {} },
      { auto: false, reason: 'spend' },
    ],
    [
      'stopping is destructive and asks',
      { turn: person, action: 'stop', steps: steps('capy'), targets: [capy], sentToday: {} },
      { auto: false, reason: 'destructive' },
    ],
    [
      'a follow-up inside the caps is sent',
      { turn: person, action: 'followUp', steps: steps('capy'), targets: [capy], sentToday: {} },
      { auto: true, caps: [10] },
    ],
  ]

  for (const [name, input, expected] of cases)
    test(name, () => {
      expect(decide(input)).toEqual(expected)
    })

  test("without the turn's full record of tools, the card stays", () => {
    const turn = { ...person, onlyPlanTools: undefined }

    expect(decide({ turn, steps: steps('capy'), targets: [capy], sentToday: {} })).toEqual({
      auto: false,
      reason: 'unrecorded',
    })
  })

  const unattended: [string, Partial<AutoTurn>][] = [
    ['a trigger or webhook turn', { person: false }],
    ['a wake-up turn', { wake: true }],
    ['a voice turn', { voice: true }],
    ['an external channel turn', { external: true }],
    ['a Bot linked to an external channel', { audience: 'external' }],
    ['a Bot in chats with other people', { audience: 'people' }],
    ['a turn that read another project', { readOverview: true }],
  ]

  for (const [name, turn] of unattended)
    test(`${name} never sends by itself`, () => {
      expect(
        decide({
          turn: { ...person, ...turn },
          steps: steps('capy'),
          targets: [capy],
          sentToday: {},
        }),
      ).toEqual({ auto: false, reason: 'unattended' })
    })

  test('the step cap is on the whole plan, local steps and every connection included', () => {
    const one = { ...rule, maxSteps: 1 }
    const other = { ...capy, id: 'other', rule: one }

    expect(
      decide({
        turn: person,
        steps: steps('local', 'capy'),
        targets: [{ ...capy, rule: one }],
        sentToday: {},
      }),
    ).toEqual({ auto: false, reason: 'steps' })
    expect(
      decide({
        turn: person,
        steps: steps('capy', 'other'),
        targets: [{ ...capy, rule: one }, other],
        sentToday: {},
      }),
    ).toEqual({ auto: false, reason: 'steps' })
  })

  test('the day counts each step sent, not each plan', () => {
    expect(
      decide({
        turn: person,
        steps: steps('capy', 'capy'),
        targets: [{ ...capy, rule: { maxSteps: 6, maxPerDay: 1, spendLimit: 10 } }],
        sentToday: {},
      }),
    ).toEqual({ auto: false, reason: 'daily' })
  })

  test('a turn that read text it cannot trust keeps the card, with its own reason', () => {
    expect(
      decide({
        turn: { ...person, untrustedRead: true },
        steps: steps('capy'),
        targets: [capy],
        sentToday: {},
      }),
    ).toEqual({ auto: false, reason: 'untrusted' })
  })

  test('rule bounds and fit per service', () => {
    expect(autoRule.safeParse({ maxSteps: 7, maxPerDay: 1 }).success).toBe(false)
    expect(autoRule.safeParse({ maxSteps: 1, maxPerDay: 0 }).success).toBe(false)
    expect(autoRule.safeParse({ maxSteps: 1, maxPerDay: 1, spendLimit: -1 }).success).toBe(false)
    expect(autoRule.safeParse({ ...rule, extra: true }).success).toBe(false)
    expect(ruleFits(capy.target, 'approve', rule)).toBe(true)
    expect(ruleFits(capy.target, 'approve', { maxSteps: 1, maxPerDay: 1 })).toBe(false)
    expect(ruleFits(capy.target, 'status', rule)).toBe(false)
    expect(ruleFits({ provider: 'paradev', project: 'p' }, 'approve', rule)).toBe(false)
    expect(ruleFits({ provider: 'cursor', project: 'p' }, 'approve', rule)).toBe(false)
    expect(ruleFits({ provider: 'cloudroom', project: 'p' }, 'approve', rule)).toBe(false)
    expect(spendCap({ provider: 'devin', project: 'o/r', acuLimit: 4 }, rule)).toBe(4)
    expect(spendUnitsOf(['capy', 'devin', 'cursor', 'paradev', 't3', 'cloudroom'])).toEqual({
      capy: 'credits',
      devin: 'acu',
    })
  })
})
