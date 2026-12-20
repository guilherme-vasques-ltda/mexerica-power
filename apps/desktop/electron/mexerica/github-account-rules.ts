import { call } from '../atlas/client'

const rulesPath = (teamId: string) =>
  `/teams/${encodeURIComponent(teamId)}/mexerica/github-account-rules`

/** The raw answer; the renderer parses it and hides the section on an old or switched-off server. */
export function readGithubAccountRules(teamId: string): Promise<unknown> {
  return call('GET', rulesPath(teamId))
}

export function writeGithubAccountRules(teamId: string, input: unknown): Promise<unknown> {
  return call('PUT', rulesPath(teamId), input, { retry: false })
}
