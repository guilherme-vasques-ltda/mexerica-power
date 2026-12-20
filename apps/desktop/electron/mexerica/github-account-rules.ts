import {
  githubAccountRulesPath,
  githubAccountRulesUnavailable,
  parseGithubAccountRules,
} from '../../src/mexerica/github-account-rules/contract'
import { call } from '../atlas/client'

import type {
  GithubAccountRules,
  GithubAccountRulesView,
} from '../../src/mexerica/github-account-rules/contract'

export async function readGithubAccountRules(
  teamId: string,
): Promise<GithubAccountRulesView | null> {
  try {
    return parseGithubAccountRules(await call('GET', githubAccountRulesPath(teamId)))
  } catch (err) {
    if (githubAccountRulesUnavailable(err)) return null
    throw err
  }
}

export async function writeGithubAccountRules(
  teamId: string,
  input: GithubAccountRules,
): Promise<GithubAccountRulesView | null> {
  return parseGithubAccountRules(
    await call('PUT', githubAccountRulesPath(teamId), input, { retry: false }),
  )
}
