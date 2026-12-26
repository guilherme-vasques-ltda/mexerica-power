// The two answers a sale needs before a machine is handed over: that the money arrived, and
// that the plan gives the team this computer. No service is behind them yet.

import type { StockOrder } from './store'

export type PaymentCheck = { isPaid: (order: StockOrder) => Promise<boolean> }

export type PlanEntitlement = { isGranted: (order: StockOrder) => Promise<boolean> }
