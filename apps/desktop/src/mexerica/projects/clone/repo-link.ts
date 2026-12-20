// Normalizes a GitHub repository link pasted into a project (MEP-1383). Only github.com links
// and owner/repo are accepted; everything else is refused before it reaches git.
const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/u
const REPO = /^[A-Za-z0-9._-]{1,100}$/u
const SHAPES = [
  /^https:\/\/github\.com\/([^/]+)\/([^/]+)$/u,
  /^git@github\.com:([^/]+)\/([^/]+)$/u,
  /^github\.com\/([^/]+)\/([^/]+)$/u,
  /^([^/]+)\/([^/]+)$/u,
]

export function parseRepoLink(input: string): string | null {
  if (typeof input !== 'string' || !input || /\s/u.test(input) || /\p{Cc}/u.test(input)) return null

  for (const shape of SHAPES) {
    const match = shape.exec(input)

    if (!match) continue
    const owner = match[1]
    const repo = match[2]?.replace(/\.git$/u, '')

    if (owner && repo && OWNER.test(owner) && REPO.test(repo) && repo !== '.' && repo !== '..')
      return `${owner}/${repo}`
  }

  return null
}
