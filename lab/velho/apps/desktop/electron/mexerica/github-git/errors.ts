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
  | 'selection-changed'
  | 'selection-outside-folder'
  | 'invalid-message'
  | 'unavailable'
  | 'unsafe-config'
  | 'exists'
  | 'has-origin'

export class GithubGitError extends Error {
  readonly kind: GithubGitErrorKind
  readonly files?: string[]
  readonly status?: number

  constructor(kind: GithubGitErrorKind, message: string, files?: string[], status?: number) {
    super(message)
    this.name = 'GithubGitError'
    this.kind = kind
    if (files) this.files = files
    if (status !== undefined) this.status = status
  }
}
