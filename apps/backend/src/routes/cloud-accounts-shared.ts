import { accessView, canUseAllowList, canUseBinding } from '@/lib/byos/access'
import { AppError } from '@/lib/errors'
import { parseObjectId } from '@/lib/objectid'
import { teamByosBindings } from '@/models'

import type { TeamAuthVariables } from '@/middleware/auth'
import type { BindingAccess, TeamByosBindings } from '@/models'
import type { MiddlewareHandler } from 'hono'
import type { ObjectId } from 'mongodb'

type CloudBinding = { id: ObjectId; label: string; access?: BindingAccess; createdAt: Date }

/** The accounts a member may see, with the fields one provider adds. */
export function cloudAccountsView<B extends CloudBinding, F extends object>(
  bindings: B[] | undefined,
  userId: string,
  teamRole: string,
  fieldsOf: (binding: B) => F,
) {
  const isAdmin = teamRole === 'ADMINISTRATOR'
  const all = bindings ?? []
  const visibleBindings = isAdmin
    ? all
    : all.filter((b) => canUseAllowList(b.access?.memberAllowList, userId))

  return visibleBindings.map((b) => ({
    accountId: b.id.toHexString(),
    label: b.label,
    ...fieldsOf(b),
    // The ACL (allow list + updatedAt/updatedBy) is admin-only metadata —
    // /access is admin-gated, so don't leak it to members in the list.
    ...(isAdmin ? { access: accessView(b.access) } : {}),
    // Admins pass the member-access gate regardless of the allow-list, so
    // report canUse accordingly (matches the scoped route's gate).
    canUse: canUseBinding(b.access, userId, teamRole),
    createdAt: b.createdAt,
  }))
}

type CloudProvider = 'aliyun' | 'azure' | 'huawei' | 'tencent' | 'volcengine'
type AccountOf<P extends CloudProvider> = NonNullable<TeamByosBindings[`${P}Accounts`]>[number]

/** Pins the `:accountId` binding on ctx, without obtaining credentials: admin repair
 * routes (DELETE, access) must keep working when the OIDC connector is unconfigured.
 * Routes that call the cloud do that lazily via its `HandleFor`. */
export function requireCloudAccount<P extends CloudProvider>(
  provider: P,
  label: string,
): MiddlewareHandler<{ Variables: TeamAuthVariables & Record<`${P}Binding`, AccountOf<P>> }> {
  return async (c, next) => {
    const teamId = parseObjectId(c.get('teamId'), 'teamId')
    const accountIdParam = c.req.param('accountId')

    if (!accountIdParam) throw new AppError(400, 'invalid_request', 'Missing accountId param')
    const accountId = parseObjectId(accountIdParam, 'accountId')
    const doc = await teamByosBindings().findOne(
      { _id: teamId },
      { projection: { [`${provider}Accounts`]: 1 } },
    )
    const accounts: CloudBinding[] = doc?.[`${provider as CloudProvider}Accounts`] ?? []
    const binding = accounts.find((b) => b.id.equals(accountId))

    if (!binding) {
      throw new AppError(404, `${provider}_account_not_found`, `${label} account binding not found`)
    }
    c.set(`${provider}Binding`, binding as never)
    await next()
  }
}
