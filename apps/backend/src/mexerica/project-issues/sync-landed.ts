// Whether a pull request is in the repository's default branch, proven by GitHub. Anything that
// cannot be proven, such as a GitLab merge request, is not.
import { getInstallationToken } from '@/lib/byos/github'
import { GITHUB_API, githubFetch } from '@/lib/byos/github-http'
import { confirmMerge } from '@/mexerica/task-completion/verify'

import type { AgentConversation } from '@/lib/agent/db'
import type { SessionResource } from '@/lib/agent/session-resources'

export type Landed = (row: AgentConversation, pull: SessionResource) => Promise<boolean>

export async function intoDefaultBranch(
  installationId: number,
  repository: string,
  number: number,
) {
  const { token } = await getInstallationToken(installationId)
  const response = await githubFetch(`${GITHUB_API}/repos/${repository}/pulls/${String(number)}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(2_500),
  })

  if (!response.ok) throw new Error(`GitHub gave no answer: ${String(response.status)}`)
  const pull = (await response.json()) as {
    merged?: boolean
    base?: { ref?: string; repo?: { default_branch?: string } }
  }

  return Boolean(pull.merged && pull.base?.ref && pull.base.ref === pull.base.repo?.default_branch)
}

/** Throws when GitHub does not answer. */
export const pullLanded: Landed = async (row, pull) => {
  const mergedAt = new Date(pull.mergedAt ?? '')

  if (pull.provider !== 'github' || pull.state !== 'merged' || !Number.isFinite(+mergedAt))
    return false
  if (!(await confirmMerge(row, pull, mergedAt))) return false

  return intoDefaultBranch(Number(pull.integrationId), pull.repository!, pull.number!)
}
