import type { Context } from './protocol'

type Quote = Readonly<{ maximum: number; model: string; reason: Context['reason'] }>

export type Receipt = Readonly<{
  call: symbol
  role: 'advice' | 'execution'
  cost: number
  source: 'separate' | 'executor-quota'
}>

type Reservation =
  { kind: 'reserved'; call: symbol } | { kind: 'budget-limit' | 'already-consulted' }

export type AdviceBudget = {
  reserve(quote: Quote): Reservation
  reconcile(receipt: Receipt): number | undefined
}

export function validCost(cost: number | undefined): cost is number {
  return cost !== undefined && Number.isSafeInteger(cost) && cost >= 0
}

/** In-process, single-owner ledger for the synthetic turn. Amounts are integer test units. */
export class TurnBudget implements AdviceBudget {
  private entry?: { call: symbol; quote: Quote; spent?: number; separate?: boolean }

  constructor(private readonly limit: Readonly<{ ceiling: number; executorFloor: number }>) {}

  reserve(quote: Quote): Reservation {
    if (this.entry) return { kind: 'already-consulted' }
    const { ceiling, executorFloor } = this.limit

    if (
      !validCost(ceiling) ||
      !validCost(executorFloor) ||
      !validCost(quote.maximum) ||
      quote.maximum > ceiling - executorFloor
    ) {
      return { kind: 'budget-limit' }
    }
    const call = Symbol('advice')

    this.entry = { call, quote: { ...quote } }

    return { kind: 'reserved', call }
  }

  reconcile(receipt: Receipt): number | undefined {
    const entry = this.entry

    if (
      !entry ||
      entry.spent !== undefined ||
      entry.call !== receipt.call ||
      receipt.role !== 'advice' ||
      !['separate', 'executor-quota'].includes(receipt.source) ||
      !validCost(receipt.cost) ||
      receipt.cost > entry.quote.maximum
    )
      return undefined

    entry.spent = receipt.cost
    entry.separate = receipt.source === 'separate'

    return receipt.cost
  }

  snapshot() {
    return {
      executorFloor: this.limit.executorFloor,
      reserved: this.entry?.spent === undefined ? (this.entry?.quote.maximum ?? 0) : 0,
      spent: this.entry?.spent ?? 0,
      separateUsage: this.entry?.separate ? (this.entry.spent ?? 0) : 0,
    }
  }
}
