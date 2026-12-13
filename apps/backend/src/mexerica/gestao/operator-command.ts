// The server operator's own commands for the management area's access list, run inside the
// backend's container. The only way to grant or revoke: there is no screen for it. Every change is
// written to the access record first, and a change that cannot be recorded is not made.
import { ObjectId } from 'mongodb'

import { users } from '@/lib/identity/shared'

import { recordGestaoEntry } from './audit'
import { GESTAO_ROLES, isGestaoRole } from './contract'
import { gestaoOperators, grantOperator, revokeOperator } from './operators'
import { endAccountGestaoSessions } from './sessions'

import type { GestaoRole } from './contract'

export const GESTAO_COMMAND_USAGE = `usage:
  bun scripts/mexerica-gestao.ts grant (--email <address> | --user <id>) --role <${GESTAO_ROLES.join('|')}> --days <1-365>
      Grants or renews access for this Mexerica account until the given number of days from now.
      The account signs in with its own address and one of its passkeys.
  bun scripts/mexerica-gestao.ts revoke (--email <address> | --user <id>)
      Revokes at once and ends the account's open sessions of the management area.
  bun scripts/mexerica-gestao.ts list
      Lists every grant, live or not, by account id.`

type Who = { email: string } | { user: string }

export type GestaoCommand =
  | { kind: 'grant'; who: Who; role: GestaoRole; days: number }
  | { kind: 'revoke'; who: Who }
  | { kind: 'list' }

function flag(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(`--${name}`)
  const value = i === -1 ? '' : (argv[i + 1]?.trim() ?? '')

  return value === '' || value.startsWith('--') ? undefined : value
}

function fail(why: string): never {
  throw new Error(`${why}\n\n${GESTAO_COMMAND_USAGE}`)
}

function who(argv: string[]): Who {
  const email = flag(argv, 'email')
  const user = flag(argv, 'user')

  if (email && user) return fail('use either --email or --user')
  if (email) return { email }
  if (user) return { user }

  return fail('--email or --user is required')
}

export function parseGestaoCommand(argv: string[]): GestaoCommand {
  switch (argv[0] ?? '') {
    case 'grant': {
      const role = flag(argv, 'role')
      const days = Number(flag(argv, 'days'))

      if (!isGestaoRole(role)) return fail('--role must be one of the known roles')
      if (!Number.isInteger(days) || days < 1 || days > 365)
        return fail('--days must be a whole number from 1 to 365')

      return { kind: 'grant', who: who(argv), role, days }
    }
    case 'revoke':
      return { kind: 'revoke', who: who(argv) }
    case 'list':
      return { kind: 'list' }
    default:
      return fail('unknown command')
  }
}

/** The live account the command names, by exact address or id. */
async function accountId(target: Who): Promise<string> {
  const filter =
    'email' in target
      ? { email: target.email.trim().toLowerCase() }
      : ObjectId.isValid(target.user) && /^[a-f0-9]{24}$/i.test(target.user)
        ? { _id: new ObjectId(target.user) }
        : null
  const found = filter
    ? await users().findOne(
        { ...filter, deletedAt: { $exists: false } },
        { projection: { _id: 1 } },
      )
    : null

  if (!found) throw new Error('No live account matches.')

  return found._id.toHexString()
}

type Deps = { record?: typeof recordGestaoEntry }

export async function runGestaoCommand(
  command: GestaoCommand,
  now = new Date(),
  deps: Deps = {},
): Promise<string> {
  const record = deps.record ?? recordGestaoEntry

  if (command.kind === 'list') {
    const rows = await gestaoOperators().find({}).sort({ grantedAt: -1 }).toArray()

    return rows.length
      ? rows
          .map(
            (row) =>
              `${row.userId}  ${row.role}  until ${row.expiresAt.toISOString()}${row.revokedAt ? '  revoked' : ''}  (${String(row.history?.length ?? 0)} earlier)`,
          )
          .join('\n')
      : 'No grants.'
  }
  const userId = await accountId(command.who)
  const entry = {
    at: now,
    correlationId: crypto.randomUUID(),
    operatorId: null,
    role: null,
    target: { kind: 'operator' as const, id: userId },
    reason: 'server-command',
  }

  if (command.kind === 'grant') {
    const expiresAt = new Date(now.getTime() + command.days * 86_400_000)

    const action = `operators.grant.${command.role}`

    await record({ ...entry, action, outcome: 'allowed' })
    const granted = await grantOperator({
      userId,
      role: command.role,
      grantedBy: 'server',
      expiresAt,
      now,
    }).catch(async (error: unknown) => {
      await record({ ...entry, action, outcome: 'failed' }).catch(() => undefined)
      throw error
    })

    return `Granted ${granted.role} to account ${userId} until ${expiresAt.toISOString()}.`
  }
  await record({ ...entry, action: 'operators.revoke', outcome: 'allowed' })
  const revoked = await revokeOperator(userId, now)

  await endAccountGestaoSessions(userId, now)

  return revoked ? 'Revoked; open sessions ended.' : 'No live grant for that account.'
}
