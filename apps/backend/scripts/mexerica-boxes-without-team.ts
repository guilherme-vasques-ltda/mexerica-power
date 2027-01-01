/**
 * Lists the cloud computers whose team was deleted or no longer exists, as JSON. Read only: it
 * changes nothing in the database and nothing at the provider. Run inside the backend's container,
 * with its own environment: bun scripts/mexerica-boxes-without-team.ts
 *
 * A machine whose team is `missing` or `unlabelled` may belong to another server that uses the same
 * provider key: confirm whose it is before acting on it.
 */
import { Sandbox } from '@insforge/instabox-sdk'

import { config } from '@/config'
import { QUICK_TIMEOUT_MS, connection } from '@/lib/agent/devices/box-instabox-client'
import { closeDb, connectDb } from '@/lib/db'
import { boxesWithoutTeam } from '@/mexerica/boxes-without-team'

await connectDb()
try {
  const machines = config.box.instabox
    ? await Sandbox.list(connection(QUICK_TIMEOUT_MS))
    : undefined
  const boxes = await boxesWithoutTeam(machines)

  console.log(JSON.stringify({ listedAtProvider: machines?.length ?? null, boxes }, null, 2))
} finally {
  await closeDb()
}
