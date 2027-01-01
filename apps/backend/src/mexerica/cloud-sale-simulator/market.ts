import { db } from '@/lib/db'

export const CLOUD_SALE_SIMULATOR_MARKETS = 'mexerica_cloud_sale_simulator_markets'

export type SimulatorMarketRecord = {
  _id: string
  billingCountry: string
  updatedAt: Date
}

export const simulatorMarkets = () =>
  db().collection<SimulatorMarketRecord>(CLOUD_SALE_SIMULATOR_MARKETS)

export function readSimulatorMarket(teamId: string): Promise<SimulatorMarketRecord | null> {
  return simulatorMarkets().findOne({ _id: teamId })
}

export async function setSimulatorBillingCountry(teamId: string, billingCountry: string) {
  await simulatorMarkets().updateOne(
    { _id: teamId },
    { $set: { billingCountry, updatedAt: new Date() } },
    { upsert: true },
  )
}
