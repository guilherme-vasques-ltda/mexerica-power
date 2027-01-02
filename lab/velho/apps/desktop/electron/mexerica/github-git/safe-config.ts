// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { GithubGitError } from './errors.ts'

const UNSAFE_CONFIG = [
  /^hook\./,
  /^core\.askpass$/,
  /^credential\./,
  /^http\./,
  /^url\./,
  /^remote\..+\.(?:proxy|pushurl|receivepack|uploadpack)$/,
  /^core\.gitproxy$/,
  /^core\.sshcommand$/,
  /^include\./,
  /^includeif\./,
]

export function assertPublishConfig(entries: Map<string, string>) {
  for (const rawKey of entries.keys()) {
    const key = rawKey.toLowerCase()

    if (UNSAFE_CONFIG.some((pattern) => pattern.test(key)))
      throw new GithubGitError('unsafe-config', 'Repository Git settings are not supported')
  }
}
