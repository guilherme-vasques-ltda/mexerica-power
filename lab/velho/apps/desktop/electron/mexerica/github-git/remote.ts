// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/
const REPO = /^[A-Za-z0-9._-]{1,100}$/
const PATTERNS = [
  /^https:\/\/github\.com\/([^/]+)\/([^/]+)$/,
  /^git@github\.com:([^/]+)\/([^/]+)$/,
  /^ssh:\/\/git@github\.com\/([^/]+)\/([^/]+)$/,
]

export function parseGithubRemote(url: string): { owner: string; repo: string } | null {
  for (const pattern of PATTERNS) {
    const match = pattern.exec(url)
    const repoName = match?.[2]?.replace(/\.git$/, '')
    const owner = match?.[1]

    if (
      owner &&
      repoName &&
      OWNER.test(owner) &&
      REPO.test(repoName) &&
      repoName !== '.' &&
      repoName !== '..'
    )
      return { owner, repo: repoName }
  }

  return null
}

export function githubHttpsUrl(owner: string, repo: string) {
  return `https://github.com/${owner}/${repo}.git`
}
