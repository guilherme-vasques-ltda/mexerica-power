// The server operator's own commands for the management area's access list, run inside the
// backend's container. The only way to grant the first operator: there is no screen for it.
import { GESTAO_ROLES, isGestaoRole } from './contract'
import { gestaoOperators, grantOperator, revokeOperator } from './operators'

import type { GestaoRole } from './contract'

export const GESTAO_COMMAND_USAGE = `usage:
  bun scripts/mexerica-gestao.ts grant --subject <id> --role <${GESTAO_ROLES.join('|')}> --days <1-365>
      Grants or renews access for the Access user with this id (the proof's "sub"), until the
      given number of days from now.
  bun scripts/mexerica-gestao.ts revoke --subject <id>
      Revokes at once; their next request is refused.
  bun scripts/mexerica-gestao.ts list
      Lists every grant, live or not.`

export type GestaoCommand =
  | { kind: 'grant'; subject: string; role: GestaoRole; days: number }
  | { kind: 'revoke'; subject: string }
  | { kind: 'list' }

function flag(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(`--${name}`)

  const value = i === -1 ? '' : (argv[i + 1]?.trim() ?? '')

  return value === '' ? undefined : value
}

function fail(why: string): never {
  throw new Error(`${why}\n\n${GESTAO_COMMAND_USAGE}`)
}

export function parseGestaoCommand(argv: string[]): GestaoCommand {
  const subject = () => flag(argv, 'subject') ?? fail('--subject is required')

  switch (argv[0] ?? '') {
    case 'grant': {
      const role = flag(argv, 'role')
      const days = Number(flag(argv, 'days'))

      if (!isGestaoRole(role)) return fail('--role must be one of the known roles')
      if (!Number.isInteger(days) || days < 1 || days > 365)
        return fail('--days must be a whole number from 1 to 365')

      return { kind: 'grant', subject: subject(), role, days }
    }
    case 'revoke':
      return { kind: 'revoke', subject: subject() }
    case 'list':
      return { kind: 'list' }
    default:
      return fail('unknown command')
  }
}

export async function runGestaoCommand(
  command: GestaoCommand,
  issuer: string,
  now = new Date(),
): Promise<string> {
  const identity = command.kind === 'list' ? null : { issuer, subject: command.subject }

  if (command.kind === 'grant' && identity) {
    const expiresAt = new Date(now.getTime() + command.days * 86_400_000)
    const granted = await grantOperator({
      identity,
      role: command.role,
      grantedBy: 'bootstrap',
      expiresAt,
      now,
    })

    return `Granted ${granted.role} (operator ${granted.id}) until ${expiresAt.toISOString()}.`
  }
  if (command.kind === 'revoke' && identity)
    return (await revokeOperator(identity, now)) ? 'Revoked.' : 'No live grant for that subject.'
  const rows = await gestaoOperators().find({ issuer }).sort({ grantedAt: -1 }).toArray()

  return rows.length
    ? rows
        .map(
          (row) =>
            `${row._id.toHexString()}  ${row.subject}  ${row.role}  until ${row.expiresAt.toISOString()}${row.revokedAt ? '  revoked' : ''}`,
        )
        .join('\n')
    : 'No grants.'
}
