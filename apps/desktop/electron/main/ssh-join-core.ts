// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isAbsolute, join } from 'node:path'

import { installCliCommand, joinOverrides } from '../../../backend/src/mexerica/join-command.ts'
import { SSH_TARGET } from '../../src/lib/sshTarget.ts'

import type { SshHost, SshJoinProblem } from '../../src/api/device-types.ts'

const MAX_INCLUDE_DEPTH = 16

/** Splits an ssh_config value into words; double quotes keep spaces. */
function words(value: string): string[] {
  return [...value.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] || m[2])
}

const concrete = (pattern: string) => !/[*?!]/.test(pattern)

function glob(pattern: string, list: (dir: string) => string[]): string[] {
  if (!/[*?]/.test(pattern)) return [pattern]
  const slash = Math.max(pattern.lastIndexOf('/'), pattern.lastIndexOf('\\'))
  const dir = pattern.slice(0, slash)
  const name = new RegExp(
    `^${pattern
      .slice(slash + 1)
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.')}$`,
  )

  return list(dir)
    .filter((entry) => name.test(entry))
    .sort((a, b) => a.localeCompare(b))
    .map((entry) => join(dir, entry))
}

function directive(line: string): { key: string; args: string[] } | null {
  const key = /^[A-Za-z]+/.exec(line)?.[0]

  if (!key) return null
  let rest = line.slice(key.length).trimStart()

  if (rest.startsWith('=')) rest = rest.slice(1).trimStart()

  return { key: key.toLowerCase(), args: words(rest) }
}

/** An Include path: ~ is the home folder and a relative path is under ~/.ssh. */
function includePath(arg: string, home: string): string {
  if (arg.startsWith('~')) return join(home, arg.slice(1))

  return isAbsolute(arg) ? arg : join(home, '.ssh', arg)
}

/**
 * The Host aliases one could `ssh` to by name, from an ssh_config and the files it Includes:
 * wildcard and negated patterns are left out, and each alias keeps its first HostName and User.
 */
export function sshConfigHosts(
  file: string,
  {
    home,
    read,
    list,
  }: {
    home: string
    read: (path: string) => string | null
    list: (dir: string) => string[]
  },
): SshHost[] {
  const hosts = new Map<string, SshHost>()
  let current: SshHost[] = []

  const enter = (aliases: string[]) => {
    current = aliases.filter(concrete).map((alias) => {
      const host = hosts.get(alias) ?? { alias }

      hosts.set(alias, host)

      return host
    })
  }
  const parse = (path: string, depth: number) => {
    const text = depth > MAX_INCLUDE_DEPTH ? null : read(path)

    for (const raw of text?.split(/\r?\n/) ?? []) {
      const line = raw.trim()
      const found = line.startsWith('#') ? null : directive(line)

      if (found) apply(found, depth)
    }
  }
  const apply = (found: { key: string; args: string[] }, depth: number) => {
    switch (found.key) {
      case 'host':
        enter(found.args)
        break
      case 'match':
        current = []
        break
      case 'hostname':
        for (const host of current) host.hostName ??= found.args[0]
        break
      case 'user':
        for (const host of current) host.user ??= found.args[0]
        break
      case 'include':
        for (const arg of found.args) include(arg, depth)
    }
  }
  const include = (arg: string, depth: number) => {
    for (const included of glob(includePath(arg, home), list)) parse(included, depth + 1)
  }

  parse(file, 0)

  return [...hosts.values()]
}

/** The system's own ssh, never one found on PATH: OpenSSH ships with macOS, Linux and Windows 10+. */
export function sshBinary(platform: NodeJS.Platform, systemRoot = 'C:\\Windows'): string {
  return platform === 'win32' ? `${systemRoot}\\System32\\OpenSSH\\ssh.exe` : '/usr/bin/ssh'
}

/** ssh's arguments to run a shell reading its script from stdin, without ever prompting. */
export function sshJoinArgs(target: string): string[] | null {
  const m = SSH_TARGET.exec(target.trim())

  if (!m) return null

  return [
    '-o',
    'BatchMode=yes',
    '-o',
    'ConnectTimeout=15',
    ...(m[2] ? ['-p', m[2]] : []),
    '--',
    m[1],
    'sh -s',
  ]
}

const SAFE = /^[\w.:/-]+$/

/**
 * Installs the Mexerica CLI from the installer the server names, once its signature checks, and
 * starts its agent. Without one, only a CLI already there is started. The join token is sent on
 * stdin, not on the SSH command line, and the installer never sees it.
 */
export function sshJoinScript(
  {
    token,
    apiUrl,
    cliInstallUrl,
  }: {
    token: string
    apiUrl: string | null
    cliInstallUrl?: string
  },
  releaseKey?: Parameters<typeof installCliCommand>[1],
): string {
  const install = installCliCommand(cliInstallUrl, releaseKey)
  // Always named: the installed CLI's own default may be another deployment.
  const api = apiUrl || null

  if (!SAFE.test(token) || (api && !SAFE.test(api))) throw new Error('Unexpected join token')
  const env = [
    api && `MEXERICA_API_URL='${api}'`,
    api && `NUPHOS_API_URL='${api}'`,
    `MEXERICA_JOIN_TOKEN='${token}'`,
    `NUPHOS_JOIN_TOKEN='${token}'`,
  ]
    .filter(Boolean)
    .join(' ')

  return [
    'set -e',
    // Its stdin is this script, so the installer reads none of it.
    ...(install
      ? [
          'trap \'echo "The Mexerica CLI could not be installed." >&2\' EXIT',
          `${install} </dev/null`,
          'trap - EXIT',
        ]
      : []),
    'root="$HOME/.local/share/mexerica"',
    'cli="$root/bin/nuphos"',
    '{ test -x "$cli" && test -f "$cli" && test ! -L "$cli" && test "$(cd -P "$root/bin" && pwd -P)" = "$(cd -P "$HOME" && pwd -P)/.local/share/mexerica/bin"; } || { echo "Provision the Mexerica CLI at ~/.local/share/mexerica/bin/nuphos before joining over SSH." >&2; exit 1; }',
    `unset ${joinOverrides}`,
    'export NUPHOS_AGENT_HOME="$root/agent"',
    'cred="$NUPHOS_AGENT_HOME/device-credential.json"',
    '{ test ! -L "$NUPHOS_AGENT_HOME" && test ! -L "$cred" && test ! -L "$HOME/.mexerica-agent.log"; } || { echo "Refusing to use linked Mexerica agent data or log paths." >&2; exit 1; }',
    `${env} nohup "$cli" agent >"$HOME/.mexerica-agent.log" 2>&1 </dev/null &`,
    'agent=$!',
    // An agent that cannot start (no Node.js, a refused token) exits at once: say why now.
    'sleep 5',
    'i=0; while [ $i -lt 60 ] && [ ! -s "$cred" ] && kill -0 $agent 2>/dev/null; do sleep 1; i=$((i+1)); done',
    // With systemd the CLI exits once the service it installed has joined.
    '[ -s "$cred" ] || kill -0 $agent 2>/dev/null || { cat "$HOME/.mexerica-agent.log" >&2; exit 1; }',
    'echo "Started the Mexerica agent. Its log is ~/.mexerica-agent.log."',
    // Which computer it is, so Desktop waits for this one: new, joined again or already there.
    'sed -n \'s/.*"deviceId": *"\\([^"]*\\)".*/Device: \\1/p\' "$cred" 2>/dev/null || true',
    '',
  ].join('\n')
}

/** The computer the script reported, from its `Device: <id>` line. */
export function sshJoinDevice(stdout: string): string | null {
  return /^Device: ([\w-]+)$/m.exec(stdout)?.[1] ?? null
}

/** Why an ssh run failed. Only exit 255 is ssh's own failure; anything else came from the script. */
export function sshJoinProblem(code: number | null, stderr: string): SshJoinProblem {
  // The download site or the server refused the machine's address: curl's words, or the agent's.
  if (code !== 255)
    return /requested URL returned error: 403|Could not join \w+ \(HTTP 403\)/.test(stderr)
      ? 'blocked'
      : 'failed'
  if (/Host key verification failed|REMOTE HOST IDENTIFICATION HAS CHANGED/i.test(stderr))
    return 'host-key'
  if (/Permission denied|Too many authentication failures/i.test(stderr)) return 'auth'

  return 'unreachable'
}
// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
