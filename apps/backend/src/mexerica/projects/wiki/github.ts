// GitHub facts the Wiki needs: which team installation reaches a repository, whether it is
// public, and whether a person's connected GitHub account may read it. Every failed lookup hides.
import { getInstallationToken } from '@/lib/byos/github'
import { GITHUB_API, USER_AGENT, githubFetch } from '@/lib/byos/github-http'
import { currentToken } from '@/lib/personal-credentials/handout'
import { personalCredentials, teamByosBindings } from '@/models'

import type { PersonalCredential } from '@/models'

export type RepoAccess = { visible: boolean; isPublic: boolean }

const TTL_MS = 5 * 60_000
const MAX_CACHE = 5_000
const cache = new Map<string, { value: unknown; until: number }>()

export function clearWikiGithubCache(): void {
  cache.clear()
}

function cached<T>(key: string, work: () => Promise<T>): Promise<T> {
  const found = cache.get(key)

  if (found && found.until > Date.now()) return Promise.resolve(found.value as T)
  const pending = work().then((value) => {
    if (cache.size >= MAX_CACHE) {
      const oldest = cache.keys().next().value

      if (oldest !== undefined) cache.delete(oldest)
    }
    cache.set(key, { value, until: Date.now() + TTL_MS })

    return value
  })

  return pending
}

function headers(token?: string): Record<string, string> {
  return {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': USER_AGENT,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  }
}

type Installation = { installationId: number; accountLogin: string }

async function installationsOf(teamId: string): Promise<Installation[]> {
  if (!/^[a-f0-9]{24}$/iu.test(teamId)) return []
  try {
    const doc = await teamByosBindings().findOne(
      { _id: teamId as unknown as import('mongodb').ObjectId },
      { projection: { githubInstallations: 1 } },
    )

    return (doc?.githubInstallations ?? []).map(({ installationId, accountLogin }) => ({
      installationId,
      accountLogin,
    }))
  } catch {
    return []
  }
}

/** The team's installation whose account owns the repository, as the rest of the server finds it. */
export async function installationForRepo(
  teamId: string,
  fullName: string,
): Promise<number | null> {
  const owner = fullName.split('/')[0]?.toLowerCase()

  if (!owner) return null
  const found = (await installationsOf(teamId)).find(
    (row) => row.accountLogin.toLowerCase() === owner,
  )

  return found?.installationId ?? null
}

export async function installationTokenForRepo(
  teamId: string,
  fullName: string,
): Promise<string | null> {
  const installed = await installationForRepo(teamId, fullName)

  if (installed === null) return null
  try {
    return (await getInstallationToken(installed)).token
  } catch {
    return null
  }
}

export const hasGithubAccount = async (userId: string): Promise<boolean> => {
  if (!userId) return false
  try {
    return (await personalCredentials().countDocuments({ userId, provider: 'github' })) > 0
  } catch {
    return false
  }
}

async function repoMeta(teamId: string, fullName: string): Promise<{ isPublic: boolean } | null> {
  const key = `meta:${teamId}:${fullName.toLowerCase()}`

  return cached(key, async () => {
    try {
      const token = await installationTokenForRepo(teamId, fullName)
      const response = await githubFetch(`${GITHUB_API}/repos/${fullName}`, {
        headers: headers(token ?? undefined),
      })

      if (!response.ok) return null
      const data = (await response.json()) as { private?: unknown }

      return data.private === false ? { isPublic: true } : { isPublic: false }
    } catch {
      return null
    }
  })
}

async function permissionOf(
  teamId: string,
  fullName: string,
  doc: PersonalCredential,
): Promise<boolean> {
  let personal: string | null

  try {
    personal = (await currentToken(doc))?.token ?? null
  } catch {
    personal = null
  }
  if (!personal) return false
  try {
    const userResponse = await githubFetch(
      `${GITHUB_API}/user/${encodeURIComponent(doc.providerUserId)}`,
      { headers: headers(personal) },
    )

    if (!userResponse.ok) return false
    const user = (await userResponse.json()) as { login?: unknown }

    if (typeof user.login !== 'string' || !user.login) return false
    const installation = await installationTokenForRepo(teamId, fullName)
    const response = await githubFetch(
      `${GITHUB_API}/repos/${fullName}/collaborators/${encodeURIComponent(user.login)}/permission`,
      { headers: headers(installation ?? personal) },
    )

    if (!response.ok) return false
    const data = (await response.json()) as { permission?: unknown }
    const permission = typeof data.permission === 'string' ? data.permission : 'none'

    return ['admin', 'write', 'maintain', 'triage', 'read'].includes(permission)
  } catch {
    return false
  }
}

export type RepoAccessDetail = RepoAccess & { known: boolean }

/** Same lookup, also saying whether GitHub answered about the repository at all. */
export async function repoAccessDetail(
  teamId: string,
  fullName: string,
  viewerId: string | null,
): Promise<RepoAccessDetail> {
  const meta = await repoMeta(teamId, fullName)

  if (!meta) return { visible: false, isPublic: false, known: false }
  if (meta.isPublic) return { visible: true, isPublic: true, known: true }
  if (!viewerId) return { visible: false, isPublic: false, known: true }
  let docs: PersonalCredential[]

  try {
    docs = await personalCredentials().find({ userId: viewerId, provider: 'github' }).toArray()
  } catch {
    return { visible: false, isPublic: false, known: true }
  }
  for (const doc of docs) {
    const key = `perm:${teamId}:${fullName.toLowerCase()}:${doc._id.toHexString()}:${doc.providerUserId}`
    const allowed = await cached(key, () => permissionOf(teamId, fullName, doc))

    if (allowed) return { visible: true, isPublic: false, known: true }
  }

  return { visible: false, isPublic: false, known: true }
}

/** Whether `viewerId` sees this repository now. `null` checks only whether it is public. */
export async function repoAccess(
  teamId: string,
  fullName: string,
  viewerId: string | null,
): Promise<RepoAccess> {
  const { visible, isPublic } = await repoAccessDetail(teamId, fullName, viewerId)

  return { visible, isPublic }
}

export { GITHUB_API, githubFetch, headers as githubHeaders, USER_AGENT }
