// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export type GithubGitErrorKind =
  | 'auth'
  | 'rejected'
  | 'network'
  | 'cancelled'
  | 'not-found'
  | 'unknown'
  | 'not-github'
  | 'secret-files'
  | 'invalid-message'
  | 'unavailable'
  | 'unsafe-config'

export class GithubGitError extends Error {
  readonly kind: GithubGitErrorKind
  readonly files?: string[]

  constructor(kind: GithubGitErrorKind, message: string, files?: string[]) {
    super(message)
    this.name = 'GithubGitError'
    this.kind = kind
    if (files) this.files = files
  }
}
