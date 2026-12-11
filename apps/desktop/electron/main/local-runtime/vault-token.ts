// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFile } from 'node:child_process'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

import { readClaudeTokenUsage } from './agent-cli-usage.ts'
import { userDir } from './controller-types.ts'

import type { AgentInstanceRecord } from './agent-instances.ts'
import type { LocalRuntimeControllerDeps } from './controller-types.ts'
import type { LocalAgentProvider } from './agent-cli.ts'

/**
 * Hands the Claude Code adapter the setup token chosen for it from what is shared with this
 * computer, read afresh for each session, so unsharing it stops new ones. The vault key stays with this
 * host; the adapter reaches this one item only, over a socket in a 0700 directory (on
 * Windows a pipe with a random name), and only with the key in its environment.
 */
export function serveVaultToken(read: () => Promise<string | null>): Record<string, string> {
  return openVaultSocket(read).env
}

/** `serveVaultToken`; `close` drops open connections, and a token goes out only while `current`. */
function openVaultSocket(read: () => Promise<string | null>, current: () => boolean = () => true) {
  const connections = new Set<net.Socket>()
  let closed = false
  const key = randomBytes(32).toString('hex')
  const dir =
    process.platform === 'win32' ? null : mkdtempSync(path.join(os.tmpdir(), 'mexerica-vault-'))
  const pipe = dir
    ? path.join(dir, 'token.sock')
    : `\\\\.\\pipe\\mexerica-vault-${randomBytes(16).toString('hex')}`
  const server = net.createServer((socket) => {
    if (closed) {
      socket.destroy()

      return
    }
    connections.add(socket)
    socket.on('close', () => connections.delete(socket))
    socket.on('error', () => socket.destroy())
    socket.setTimeout(10_000, () => socket.destroy())
    socket.once('data', (chunk: Buffer) => {
      if (chunk.length !== key.length || !timingSafeEqual(chunk, Buffer.from(key))) {
        socket.destroy()

        return
      }
      void read()
        .catch(() => null)
        .then((token) => {
          if (closed || !current()) socket.destroy()
          else socket.end(token ?? '')
        })
    })
  })

  server.on('error', () => {
    /* Without it the adapter finds no token, as before. */
  })
  server.listen(pipe)
  server.unref()
  const remove = () => {
    if (dir) rmSync(dir, { recursive: true, force: true })
  }

  process.once('exit', remove)

  return {
    env: { NUPHOS_VAULT_SOCKET: pipe, NUPHOS_VAULT_KEY: key },
    close: () => {
      closed = true
      server.close()
      for (const socket of connections) socket.destroy()
      connections.clear()
      process.off('exit', remove)
      remove()
    },
  }
}

/** The token socket a Claude Code agent was handed, and the account and session it serves. */
type Served = { userId: string; session: unknown } & ReturnType<typeof openVaultSocket>

/** A Vault item shared with this computer, by its owner's id and its name. */
export type VaultRef = { owner: string; item: string }

/** Where an agent keeps the Vault item it signs in with, in the user's directory of its data. */
const refFile = (dir: string) => path.join(dir, 'vault-token.json')

/** The Vault item the agent whose user directory is `dir` signs in with, if any. */
export function readVaultRef(dir: string): VaultRef | undefined {
  try {
    const { owner, item } = JSON.parse(readFileSync(refFile(dir), 'utf8')) as Partial<VaultRef>

    return typeof owner === 'string' && typeof item === 'string' ? { owner, item } : undefined
  } catch {
    return undefined
  }
}

/** Keeps which item the agent signs in with, never its value; null lets it use its own login. */
export function writeVaultRef(dir: string, ref: VaultRef | null): void {
  if (!ref) {
    rmSync(refFile(dir), { force: true })

    return
  }
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  writeFileSync(refFile(dir), JSON.stringify(ref), { mode: 0o600 })
}

/**
 * Desktop 0.147–0.151 kept an added agent's Vault item in its record: it moves to the agent's
 * own directory, where the computer's own agent keeps one too.
 */
export function movedVaultRef(
  { vault, ...record }: AgentInstanceRecord,
  instanceDir: (id: string) => string,
  userId: string,
): AgentInstanceRecord {
  if (vault) writeVaultRef(userDir(instanceDir(record.instanceId), userId), vault)

  return record
}

/**
 * An agent's deps when its Claude Code signs in with a Vault item: the computer's own agent and
 * an added one alike, each by the item named in its own directory, read again at every start.
 */
export function withVaultToken(
  deps: LocalRuntimeControllerDeps,
  user: () => string | null,
  session: () => unknown = user,
): LocalRuntimeControllerDeps {
  const { vault } = deps

  if (!vault) return deps
  const refOf = (userId: string | null) =>
    userId ? readVaultRef(userDir(deps.dataDir(), userId)) : undefined
  const ref = () => refOf(user())
  const readOf = (userId: string | null) => {
    const chosen = refOf(userId)

    return chosen ? readClaudeToken(vault, chosen) : Promise.resolve(null)
  }
  const read = () => readOf(user())
  const live = new Set<Served>()
  const revoke = (entry: Served) => {
    live.delete(entry)
    entry.close()
  }
  // A socket answers only to the process it was handed to, in the session that opened it: the
  // same account in the same session, checked before the Vault is read and again as the token is
  // sent. A new session, a switch of account, sign-out or its agent stopping, exiting or failing
  // to start closes it, connections already open included, and its key reads nothing.
  const valid = (entry: Served) =>
    live.has(entry) && user() === entry.userId && session() === entry.session
  // Only Claude Code with a token is told of one: a socket in its environment means a token, and
  // the computer's other agents never see it.
  const handOut = (provider: LocalAgentProvider, env: NodeJS.ProcessEnv) => {
    for (const entry of live) if (!valid(entry)) revoke(entry)
    const userId = user()

    if (provider !== 'claude-code' || !userId || !refOf(userId)) return { env }
    const opened = { userId, session: session() }
    const entry: Served = {
      ...opened,
      ...openVaultSocket(
        () => (valid(entry) ? readOf(userId) : Promise.resolve(null)),
        () => valid(entry),
      ),
    }

    live.add(entry)

    return { env: { ...env, ...entry.env }, entry }
  }

  return {
    ...deps,
    // The token has no scope for the usage API, so its windows are read from a message's headers.
    readUsage: async (provider, env) => {
      if (provider !== 'claude-code' || !ref()) return deps.readUsage(provider, env)
      const token = await read()

      return token ? readClaudeTokenUsage(token) : undefined
    },
    // Signed in while the chosen token is shared with this computer. Only a started adapter reads
    // it: the probe is handed no socket.
    probeCli: async (provider, env, home) => {
      const cli = await deps.probeCli(provider, env, home)
      const chosen = provider === 'claude-code' && cli.installed ? ref() : undefined

      return chosen ? { ...cli, loggedIn: await claudeSignedIn(vault, chosen) } : cli
    },
    createProcess: () => {
      const process = deps.createProcess()
      // Started once, with a socket only it holds: no other process's end closes it.
      let handed: Served | undefined
      let started = false
      const release = () => {
        if (handed) revoke(handed)
      }

      process.onExit(release)

      return {
        ...process,
        start: (options) => {
          if (started) return Promise.reject(new Error('This agent process was already started'))
          started = true
          const { env, entry } = handOut(options.provider, options.env)

          handed = entry

          return process.start({ ...options, env }).catch((error: unknown) => {
            release()
            throw error
          })
        },
        stop: () => {
          release()

          return process.stop()
        },
        onExit: (listener) => process.onExit(listener),
      }
    },
  }
}

/**
 * What people share with this computer through the Vault: `vaults`, whose vaults it is in;
 * `items`, every item they share with it. `read` opens one item with this computer's key.
 */
export type ComputerVault = {
  list: () => Promise<{ vaults: string[]; items: { userId: string; name: string; item: string }[] }>
  read: (ref: VaultRef) => Promise<string>
}

/** What `nuphos vault get` says when the item is gone or no longer shared with this computer. */
export class VaultItemGone extends Error {}

/** How Claude Code's OAuth token, the one `claude setup-token` prints, begins. */
const CLAUDE_TOKEN_PREFIX = 'sk-ant-oat01-'

/** `ref`'s value while it is shared with this computer and a Claude Code token; null otherwise. */
export const readClaudeToken = (vault: ComputerVault, ref: VaultRef) =>
  vault
    .read(ref)
    .then((value) => (value.trim().startsWith(CLAUDE_TOKEN_PREFIX) ? value.trim() : null))
    .catch(() => null)

/**
 * Whether `ref` is a Claude Code token shared with this computer. A read that fails for another
 * reason (a timeout, no network) cannot tell, so it is null: a busy moment is not a sign-out.
 */
export const claudeSignedIn = (vault: ComputerVault, ref: VaultRef) =>
  vault.read(ref).then(
    (value) => value.trim().startsWith(CLAUDE_TOKEN_PREFIX),
    (error: unknown) => {
      if (error instanceof VaultItemGone) return false
      const reason = (error as { killed?: boolean }).killed ? 'timed out' : String(error)

      console.warn('[local-runtime] could not read the Vault token:', reason.replace(/\s+/gu, ' '))

      return null
    },
  )

/**
 * The Claude Code tokens shared with this computer, never their values: each item is opened
 * here, since only its value tells whether it is one.
 */
export async function claudeTokens(vault: ComputerVault) {
  const { vaults, items } = await vault.list()
  const tokens = await Promise.all(
    items.map(async ({ userId, name, item }) =>
      (await readClaudeToken(vault, { owner: userId, item }))
        ? [{ owner: userId, ownerName: name, item }]
        : [],
    ),
  )

  return { vaults, tokens: tokens.flat() }
}

/** `nuphos agent`'s deps for its agents: its own environment, and what is shared with it. */
export function agentHostDeps(
  computer: { apiUrl: string; credential: string } | null,
  cli: string | undefined,
) {
  return {
    userEnv: () => Promise.resolve(process.env),
    vault: computer && cli ? cliVault(computer, cli) : undefined,
  }
}

/** A computer `nuphos agent` runs lists with its credential, and opens items with the CLI. */
export const cliVault = (
  computer: { apiUrl: string; credential: string },
  cli: string,
): ComputerVault => ({
  list: async () => {
    const response = await fetch(`${computer.apiUrl}/vault/computer/items`, {
      headers: { authorization: `Bearer ${computer.credential}` },
      signal: AbortSignal.timeout(10_000),
    })

    if (!response.ok) throw new Error(`The Vault did not answer (${response.status})`)

    return (await response.json()) as Awaited<ReturnType<ComputerVault['list']>>
  },
  read: async ({ owner, item }) => {
    try {
      const { stdout } = await promisify(execFile)(
        cli,
        ['vault', 'get', item, '--computer', '--user', owner],
        { encoding: 'utf8', timeout: 5000 },
      )

      return stdout.trim()
    } catch (error) {
      // The backend's 404 (`vault-computer.ts`) or a computer with no vault key, which the CLI
      // prints and exits 1 on, as opposed to a timeout or a crash.
      const stderr = (error as { stderr?: string }).stderr ?? ''

      if (stderr.includes('not shared with this computer') || stderr.includes('no vault key'))
        throw new VaultItemGone()
      throw error
    }
  },
})
