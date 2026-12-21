// What runs on an account now, as its maxRunning limit counts it: its machines not ending, plus the
// creations reserved whose machine has no record yet.
import type { CloudMachine } from '../box-drivers/machines'

/** Reservations whose machine has no record yet: each recorded machine covers one made before it. */
function unrecorded(pending: Date[], machines: CloudMachine[]) {
  const reserved = pending.map((at) => at.getTime()).sort((a, b) => a - b)
  let covered = 0

  for (const at of machines.map((row) => row.createdAt.getTime()).sort((a, b) => a - b))
    if (covered < reserved.length && (reserved[covered] ?? Infinity) <= at) covered++

  return reserved.length - covered
}

/** The account's machines not ending and its reservations not yet recorded. */
export function runningOnAccount(machines: CloudMachine[], pending: Date[]) {
  return machines.filter((row) => !row.endingAt).length + unrecorded(pending, machines)
}
