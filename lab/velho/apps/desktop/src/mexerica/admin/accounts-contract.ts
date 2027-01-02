import { list, num, record, str } from './parse.ts'

export const ACCOUNT_SORTS = ['created', 'lastUse', 'email', 'name'] as const
export type AccountSort = (typeof ACCOUNT_SORTS)[number]
export type AccountOrder = 'asc' | 'desc'
export const SIGN_IN_METHODS = ['email', 'google', 'apple', 'oidc'] as const
export type SignInMethod = (typeof SIGN_IN_METHODS)[number]

export type AccountsQuery = {
  q?: string
  sort?: AccountSort
  order?: AccountOrder
  cursor?: string
}

/** One account of this server, as the admin's list shows it. Countries are two letters or null. */
export type AccountRow = {
  id: string
  email: string
  name: string
  createdAt: string
  signInMethods: SignInMethod[]
  teams: { id: string; name: string }[]
  lastUseAt: string | null
  signupCountry: string | null
  lastCountry: string | null
}

export type AccountsPage = {
  accounts: AccountRow[]
  total: number
  nextCursor: string | null
}

const CURSOR = /^\d{1,6}$/
const MAX_QUERY = 100

/** The admin route for one page of the accounts list; only its own fixed parameters are sent. */
export function accountsPath(op: AccountsQuery): string {
  const params = new URLSearchParams()

  if (op.q?.trim()) params.set('q', op.q.trim().slice(0, MAX_QUERY))
  if (op.sort !== undefined) {
    if (!ACCOUNT_SORTS.includes(op.sort)) throw new Error('Invalid sort')
    params.set('sort', op.sort)
  }
  if (op.order !== undefined) {
    if (op.order !== 'asc' && op.order !== 'desc') throw new Error('Invalid order')
    params.set('order', op.order)
  }
  if (op.cursor !== undefined) {
    if (!CURSOR.test(op.cursor)) throw new Error('Invalid page')
    params.set('cursor', op.cursor)
  }
  const query = params.toString()

  return query ? `/admin/mexerica/accounts?${query}` : '/admin/mexerica/accounts'
}

const country = (value: unknown) =>
  typeof value === 'string' && /^[A-Z]{2}$/.test(value) ? value : null

export function parseAccounts(value: unknown): AccountsPage {
  const body = record(value)

  return {
    accounts: list(body.accounts)
      .map(record)
      .filter((row) => typeof row.id === 'string')
      .map((row) => ({
        id: str(row.id),
        email: str(row.email),
        name: str(row.name),
        createdAt: str(row.createdAt),
        signInMethods: list(row.signInMethods).filter((m): m is SignInMethod =>
          SIGN_IN_METHODS.includes(m as SignInMethod),
        ),
        teams: list(row.teams)
          .map(record)
          .map((team) => ({ id: str(team.id), name: str(team.name) })),
        lastUseAt: typeof row.lastUseAt === 'string' ? row.lastUseAt : null,
        signupCountry: country(row.signupCountry),
        lastCountry: country(row.lastCountry),
      })),
    total: num(body.total),
    nextCursor: typeof body.nextCursor === 'string' ? body.nextCursor : null,
  }
}
