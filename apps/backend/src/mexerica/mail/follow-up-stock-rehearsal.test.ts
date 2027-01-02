import { expect, test } from 'bun:test'

import { eligibleStock, observeStock } from './follow-up-stock-policy'

import type { StockCondition } from './follow-up-stock-policy'

type Reading = readonly [minute: number, available: number]
type Case = readonly [
  reason: string,
  minimum: number,
  readings: Reading[],
  checked: number,
  expiry?: number,
]

const valid: Case[] = [
  [
    'first restock',
    1,
    [
      [1, 0],
      [2, 1],
    ],
    2,
  ],
  [
    'exact minimum',
    3,
    [
      [1, 0],
      [3, 3],
    ],
    4,
  ],
  [
    'more than needed',
    2,
    [
      [0, 0],
      [20, 10],
    ],
    30,
  ],
  [
    'partial then complete',
    3,
    [
      [1, 0],
      [2, 2],
      [3, 3],
    ],
    4,
  ],
  [
    'two partial observations',
    4,
    [
      [1, 0],
      [2, 1],
      [3, 2],
      [4, 4],
    ],
    5,
  ],
  [
    'correction to sufficient balance',
    10,
    [
      [1, 0],
      [2, 8],
      [3, 12],
    ],
    4,
  ],
  [
    'long zero baseline',
    1,
    [
      [1, 0],
      [45, 1],
    ],
    46,
  ],
  [
    'latest zero supersedes earlier zero',
    2,
    [
      [1, 0],
      [2, 0],
      [3, 2],
    ],
    5,
  ],
  [
    'multiple observations at zero',
    3,
    [
      [1, 0],
      [4, 0],
      [8, 0],
      [12, 3],
    ],
    14,
  ],
  [
    'initial stock sells through',
    1,
    [
      [1, 4],
      [2, 0],
      [3, 1],
    ],
    4,
  ],
  [
    'initial partial stock sells through',
    4,
    [
      [1, 2],
      [8, 0],
      [9, 4],
    ],
    10,
  ],
  [
    'new episode after depletion',
    1,
    [
      [1, 0],
      [2, 1],
      [3, 0],
      [4, 1],
    ],
    5,
  ],
  [
    'new episode after partial stock was depleted',
    4,
    [
      [1, 0],
      [2, 1],
      [3, 0],
      [4, 5],
    ],
    6,
  ],
  [
    'more stock in an existing episode',
    4,
    [
      [1, 0],
      [2, 4],
      [3, 7],
    ],
    7,
  ],
  [
    'smaller balance still sufficient',
    4,
    [
      [1, 0],
      [2, 10],
      [3, 4],
    ],
    8,
  ],
  [
    'temporarily below minimum within an episode',
    4,
    [
      [1, 0],
      [2, 6],
      [3, 2],
      [4, 4],
    ],
    10,
  ],
  [
    'refreshed balance still sufficient',
    2,
    [
      [1, 0],
      [2, 2],
      [3, 2],
    ],
    15,
  ],
  [
    'just before expiry',
    1,
    [
      [1, 0],
      [49, 1],
    ],
    49,
  ],
  [
    'one minute before evidence ages out',
    1,
    [
      [1, 0],
      [2, 1],
    ],
    1_441,
    2_000,
  ],
  [
    'recent explicit balance after stale evidence',
    1,
    [
      [1, 0],
      [2, 1],
      [1_450, 1],
    ],
    1_451,
    2_000,
  ],
]

const negative: Case[] = [
  ['no observation', 1, [], 3],
  ['only zero baseline', 1, [[1, 0]], 3],
  ['only positive baseline', 1, [[1, 8]], 3],
  ['only partial baseline', 3, [[1, 1]], 3],
  [
    'initial positive baseline rises',
    2,
    [
      [1, 3],
      [2, 4],
    ],
    4,
  ],
  [
    'initial partial baseline rises past threshold',
    2,
    [
      [1, 1],
      [2, 4],
    ],
    4,
  ],
  [
    'initial positive baseline remains steady',
    2,
    [
      [1, 2],
      [2, 2],
    ],
    5,
  ],
  [
    'zero stays zero',
    2,
    [
      [1, 0],
      [3, 0],
    ],
    5,
  ],
  [
    'part of the requested quantity',
    2,
    [
      [1, 0],
      [2, 1],
    ],
    5,
  ],
  [
    'multiple incomplete arrivals',
    3,
    [
      [1, 0],
      [2, 1],
      [3, 2],
    ],
    5,
  ],
  [
    'consumed after eligibility',
    2,
    [
      [1, 0],
      [2, 2],
      [3, 0],
    ],
    5,
  ],
  [
    'reservations leave a smaller balance',
    2,
    [
      [1, 0],
      [2, 4],
      [3, 1],
    ],
    5,
  ],
  [
    'second episode only partially fulfilled',
    3,
    [
      [1, 0],
      [2, 3],
      [3, 0],
      [4, 1],
    ],
    5,
  ],
  [
    'multiple previously eligible episodes now depleted',
    1,
    [
      [1, 0],
      [2, 1],
      [3, 0],
      [4, 1],
      [5, 0],
    ],
    6,
  ],
  [
    'proof before tracking began',
    1,
    [
      [-3, 0],
      [-1, 1],
    ],
    2,
  ],
  [
    'proof at the start of tracking',
    1,
    [
      [-1, 0],
      [0, 2],
    ],
    1,
  ],
  [
    'future proof',
    1,
    [
      [1, 0],
      [5, 1],
    ],
    4,
  ],
  [
    'at exact tracking expiry',
    1,
    [
      [1, 0],
      [5, 1],
    ],
    10,
    10,
  ],
  [
    'measurement arrives after expiry',
    1,
    [
      [1, 0],
      [5, 1],
    ],
    6,
    3,
  ],
  [
    'proof aged out while tracking remains active',
    1,
    [
      [1, 0],
      [2, 1],
    ],
    1_442,
    2_000,
  ],
]

const time = (minute: number) => new Date(Date.UTC(2027, 0, 3, 12, minute))

function exercise([, minimum, readings, checked, expiry = 50]: Case) {
  let condition: StockCondition = {
    sourceId: 'synthetic',
    peer: 'customer@example.test',
    item: 'SHOE',
    variant: 'azul 38',
    minimum,
    startedAt: time(0).toISOString(),
    expiresAt: time(expiry).toISOString(),
  }

  for (const [minute, available] of readings)
    condition = { ...condition, record: observeStock(condition, available, time(minute)) }

  return Boolean(eligibleStock(condition, time(checked)))
}

test('40 labeled stock observations measure misses and false alarms without a model', () => {
  const start = performance.now()
  const misses = valid.filter((entry) => !exercise(entry)).map(([reason]) => reason)
  const falseAlarms = negative.filter(exercise).map(([reason]) => reason)

  process.stdout.write(
    JSON.stringify({
      stock_rehearsal: {
        valid: valid.length,
        negative: negative.length,
        misses: misses.length,
        false_alarms: falseAlarms.length,
        duration_ms: Math.round((performance.now() - start) * 100) / 100,
        model_calls: 0,
      },
    }) + '\n',
  )
  expect(valid).toHaveLength(20)
  expect(negative).toHaveLength(20)
  expect(misses).toEqual([])
  expect(falseAlarms).toEqual([])
})
