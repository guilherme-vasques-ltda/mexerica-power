// The stock owns the machine and its generation; this reads it, and never writes the stock.

import { stockMachines } from '../cloud-stock/store'

export async function stockGeneration(machineId: string): Promise<number | null> {
  const machine = await stockMachines().findOne(
    { _id: machineId },
    { projection: { generation: 1 } },
  )

  return machine?.generation ?? null
}
