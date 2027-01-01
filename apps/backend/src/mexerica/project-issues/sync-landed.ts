// Whether a pull request is in the repository's default branch, as GitHub says now. Checks and
// reviews do not matter here. Anything that cannot be told, such as a GitLab merge request, is not.
import { resourceCredentialAllowed } from '@/lib/agent/session-resource-lookup'
import { getInstallationToken } from '@/lib/byos/github'
import { GITHUB_API, githubFetch } from '@/lib/byos/github-http'
import { installationOf } from '@/mexerica/task-completion/verify'

import type { AgentConversation } from '@/lib/agent/db'
import type { SessionResource } from '@/lib/agent/session-resources'

export type Landed = (row: AgentConversation, pull: SessionResource) => Promise<boolean>

type Answer = {
  merged?: boolean
  base?: { ref?: string; repo?: { id?: number; default_branch?: string } }
}

/** Throws when GitHub does not answer. */
export const pullLanded: Landed = async (row, pull) => {
  const installationId = installationOf(pull)

  if (pull.provider !== 'github' || pull.state !== 'merged' || installationId === null) return false
  if (!(await resourceCredentialAllowed(row, pull))) return false
  const { token } = await getInstallationToken(installationId)
  const path = `/repos/${pull.repository!}/pulls/${String(pull.number)}`
  const response = await githubFetch(`${GITHUB_API}${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(2_500),
  })

  if (!response.ok) throw new Error(`GitHub gave no answer: ${String(response.status)}`)
  const { merged, base } = (await response.json()) as Answer

  return Boolean(
    merged &&
    base?.ref &&
    base.ref === base.repo?.default_branch &&
    `${String(base.repo.id)}/${String(pull.number)}` === pull.resourceId,
  )
}
