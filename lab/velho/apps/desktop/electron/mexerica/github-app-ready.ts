import { parseAtlasError } from '../../src/api/errors.ts'
import { call } from '../atlas/client.ts'

/**
 * Whether the server can start a GitHub install. False only when it says the App is not
 * configured; any other answer (a member who is not an administrator, a network error) leaves
 * the card as it is. It asks for the install address only: nothing is opened.
 */
export async function githubAppReady(teamId: string): Promise<boolean> {
  try {
    await call(
      'GET',
      `/teams/${encodeURIComponent(teamId)}/github-installations/install-url`,
      undefined,
      {
        retry: false,
        noRedirect: true,
      },
    )

    return true
  } catch (err) {
    return parseAtlasError(err).code !== 'github_app_not_configured'
  }
}
