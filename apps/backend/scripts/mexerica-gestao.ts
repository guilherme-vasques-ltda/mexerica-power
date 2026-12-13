/**
 * Grants and revokes access to the management area, run inside the backend's container with its
 * own environment. See src/mexerica/gestao/operator-command.ts for the commands.
 */
import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { parseGestaoCommand, runGestaoCommand } from '@/mexerica/gestao/operator-command'

const issuer = config.mexericaGestao.access?.issuer

if (!issuer) {
  console.error(
    'Set the MEXERICA_GESTAO_ACCESS_* values first: grants are tied to the Access issuer.',
  )
  process.exit(1)
}
const command = parseGestaoCommand(process.argv.slice(2))

await connectDb()
try {
  console.log(await runGestaoCommand(command, issuer))
} finally {
  await closeDb()
}
