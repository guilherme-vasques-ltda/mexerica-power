// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { spawn } from 'node:child_process'

import { sanitizedGitEnv } from '../../project-memory/sources-git.ts'
import { gitArgs, verifyGitConfig } from '../../project-workspaces/git.ts'

import { GithubGitError } from './errors.ts'
import { assertPublishConfig } from './safe-config.ts'

export { GithubGitError } from './errors.ts'
export type { GithubGitErrorKind } from './errors.ts'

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

  delete env.GIT_ASKPASS
  delete env.SSH_ASKPASS
  const config: [string, string][] = [
    ['core.askPass', ''],
    ['http.cookieFile', ''],
  ]

  if (!process.env.HTTPS_PROXY && !process.env.https_proxy) config.push(['http.proxy', ''])
  if (options.token) {
    const auth = Buffer.from(`x-access-token:${options.token}`).toString('base64')

    config.push(
      ['credential.helper', ''],
      ['http.https://github.com/.extraheader', `AUTHORIZATION: basic ${auth}`],
      ['http.followRedirects', 'false'],
      ['http.sslVerify', 'true'],
      ['http.https://github.com/.sslVerify', 'true'],
    )
  }
  env.GIT_CONFIG_COUNT = String(config.length)
  for (const [index, [key, value]] of config.entries()) {
    env[`GIT_CONFIG_KEY_${index}`] = key
    env[`GIT_CONFIG_VALUE_${index}`] = value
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

// Plain output may be shortened; a path list is read whole or refused.
const OUTPUT_LIMIT = 1_000_000
const PATHS_LIMIT = 64_000_000

async function run(root: string, args: string[], options: RunOptions, wholeOutput = false) {
  assertPublishConfig(await verifyGitConfig(root))
  if (options.signal?.aborted) throw new GithubGitError('cancelled', 'Cancelled')
  const env = gitEnv(options)
  const command = await gitArgs(root, args)

  return await new Promise<string>((resolve, reject) => {
    // Match the existing Git executor; PATH comes from Electron and the project uses -C.
    // eslint-disable-next-line sonarjs/no-os-command-from-path
    const child = spawn('git', command, {
      env,
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    let timedOut = false
    let aborted = false
    let tooLong = false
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
      if (stdout.length < (wholeOutput ? PATHS_LIMIT : OUTPUT_LIMIT)) stdout += chunk
      else if (wholeOutput) {
        tooLong = true
        child.kill('SIGKILL')
      }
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
      else if (tooLong) reject(new GithubGitError('unknown', 'Git command failed'))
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

/** Runs a `-z` command and returns every path it lists. */
export async function localGitPaths(
  root: string,
  args: string[],
  options: Pick<RunOptions, 'signal' | 'env'> = {},
) {
  return (await run(root, args, options, true)).split('\0').filter(Boolean)
}
