// The default branch of a GitHub repository the team's installations reach, or main.
import { api } from '../../../api'

export async function defaultBranchFor(teamId: string, fullName: string): Promise<string> {
  try {
    const installations = await api.atlasListGithubInstallations(teamId)

    for (const installation of installations) {
      const repos = await api
        .atlasListGithubRepositories(teamId, installation.installationId)
        .catch(() => [])
      const match = repos.find((repo) => repo.fullName.toLowerCase() === fullName.toLowerCase())

      if (match?.defaultBranch) return match.defaultBranch
    }
  } catch {
    // Without the list, main is the sensible branch to link.
  }

  return 'main'
}
