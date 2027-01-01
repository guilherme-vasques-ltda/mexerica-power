import type { StockMachine } from './store'

export function hasReentryWipe(machine: StockMachine) {
  const proof = machine.reentryIsolation

  return Boolean(
    proof &&
    machine.reentryRequired &&
    proof.machineId === machine._id &&
    proof.generation === machine.reentryGeneration &&
    proof.method === 'wiped' &&
    proof.reference &&
    proof.operatorId &&
    proof.at instanceof Date &&
    Number.isFinite(proof.at.getTime()),
  )
}
