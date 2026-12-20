// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { spawn } from 'node:child_process'

import { sanitizedGitEnv } from '../../project-memory/sources-git.ts'
import { gitArgs, verifyGitConfig } from '../../project-workspaces/git.ts'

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

type RunOptions = {
  token?: string
  signal?: AbortSignal
  timeoutMs?: number
  allowProtocol?: string
  env?: NodeJS.ProcessEnv
}

export type NetworkGitOptions = {
  token: string
  signal?: AbortSignal
  timeoutMs?: number
  allowProtocol?: string
}

function gitEnv(options: RunOptions) {
  const env: NodeJS.ProcessEnv = {
    ...sanitizedGitEnv(),
    ...options.env,
    GIT_ALLOW_PROTOCOL: options.allowProtocol ?? 'https',
    GIT_TERMINAL_PROMPT: '0',
  }

  if (options.token) {
    const auth = Buffer.from(`x-access-token:${options.token}`).toString('base64')

    Object.assign(env, {
      GIT_CONFIG_COUNT: '5',
      GIT_CONFIG_KEY_0: 'credential.helper',
      GIT_CONFIG_VALUE_0: '',
      GIT_CONFIG_KEY_1: 'http.https://github.com/.extraheader',
      GIT_CONFIG_VALUE_1: `AUTHORIZATION: basic ${auth}`,
      GIT_CONFIG_KEY_2: 'http.followRedirects',
      GIT_CONFIG_VALUE_2: 'false',
      GIT_CONFIG_KEY_3: 'http.sslVerify',
      GIT_CONFIG_VALUE_3: 'true',
      GIT_CONFIG_KEY_4: 'http.https://github.com/.sslVerify',
      GIT_CONFIG_VALUE_4: 'true',
    })
  }

  return env
}

function classify(stderr: string) {
  const text = stderr.toLowerCase()

  if (text.includes('repository not found'))
    return new GithubGitError('not-found', 'GitHub repository was not found')
  if (
    /non-fast-forward|failed to push some refs|\[rejected\]|pre-receive hook declined|protected branch|fetch first|updates were rejected/.test(
      text,
    )
  )
    return new GithubGitError('rejected', 'The branch was rejected by GitHub')
  if (
    /authentication failed|could not read username|invalid username|permission denied|access denied|bad credentials|http basic|authorization failed|returned error: (?:401|403)/.test(
      text,
    )
  )
    return new GithubGitError('auth', 'GitHub authentication failed')
  if (
    /could not resolve host|failed to connect|connection timed out|connection reset|remote end hung up|rpc failed|early eof|network is unreachable|temporary failure|unable to access/.test(
      text,
    )
  )
    return new GithubGitError('network', 'GitHub is unreachable')

  return new GithubGitError('unknown', 'Git command failed')
}

async function run(root: string, args: string[], options: RunOptions) {
  await verifyGitConfig(root)
  if (options.signal?.aborted) throw new GithubGitError('cancelled', 'Cancelled')
  const env = gitEnv(options)

  return await new Promise<string>((resolve, reject) => {
    // Match the existing Git executor; PATH comes from Electron and the project uses -C.
    // eslint-disable-next-line sonarjs/no-os-command-from-path
    const child = spawn('git', gitArgs(root, args), {
      env,
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    let timedOut = false
    let aborted = false
    const onAbort = () => {
      aborted = true
      child.kill('SIGKILL')
    }
    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
    }, options.timeoutMs ?? 120_000)

    options.signal?.addEventListener('abort', onAbort, { once: true })
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      if (stdout.length < 1_000_000) stdout += chunk
    })
    child.stderr.on('data', (chunk: string) => {
      if (stderr.length < 1_000_000) stderr += chunk
    })
    child.on('error', () => {
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', onAbort)
      reject(new GithubGitError('unknown', 'Git command failed'))
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', onAbort)
      if (aborted) reject(new GithubGitError('cancelled', 'Cancelled'))
      else if (timedOut) reject(new GithubGitError('network', 'GitHub is unreachable'))
      else if (code === 0) resolve(stdout)
      else reject(classify(stderr))
    })
  })
}

export async function networkGit(root: string, args: string[], options: NetworkGitOptions) {
  if (!options.token) throw new GithubGitError('auth', 'GitHub authentication is unavailable')

  return await run(root, args, options)
}

export async function localGit(
  root: string,
  args: string[],
  options: Omit<RunOptions, 'token'> = {},
) {
  return await run(root, args, options)
}
