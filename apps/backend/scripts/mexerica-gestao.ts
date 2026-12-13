/**
 * Grants and revokes access to the management area, run inside the backend's container with its
 * own environment. See src/mexerica/gestao/operator-command.ts for the commands.
 */
import { closeDb, connectDb } from '@/lib/db'
import { parseGestaoCommand, runGestaoCommand } from '@/mexerica/gestao/operator-command'

const command = parseGestaoCommand(process.argv.slice(2))

await connectDb()
try {
  console.log(await runGestaoCommand(command))
} finally {
  await closeDb()
}
