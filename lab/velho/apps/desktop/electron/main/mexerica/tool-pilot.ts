import { execFile } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'

import { findAgentCli } from '../local-runtime/agent-cli-find.ts'
import { olderThan, versionOf } from '../local-runtime/agent-cli-version.ts'
import { npmPrefix, UPDATABLE_AGENTS } from '../local-runtime/agent-update-request.ts'
import { requireExternal } from './engine/external.ts'

import type { UpdatableAgent } from '../local-runtime/agent-update-request.ts'
import type { LocalAgentProvider } from '../local-runtime/providers.ts'

const run = promisify(execFile)
const stable = /^(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})$/u
const week = 7 * 24 * 60 * 60_000

type Registry = {
  'dist-tags': { latest: string }
  versions: Record<string, { deprecated?: string; dist?: { integrity?: string } }>
  time: Record<string, string>
}
type Release = { version: string; integrity: string }

export function eligibleRelease(data: Registry, current: string, now: number) {
  const latest = data['dist-tags'].latest

  if (!stable.test(current) || !stable.test(latest)) return
  let best: Release | undefined

  for (const [version, entry] of Object.entries(data.versions)) {
    const integrity = entry.dist?.integrity

    if (
      !stable.test(version) ||
      entry.deprecated ||
      !integrity ||
      !/^sha512-[A-Za-z0-9+/]{86}==$/u.test(integrity) ||
      olderThan(latest, version) ||
      !olderThan(best?.version ?? current, version)
    )
      continue
    if (Date.parse(data.time[version] ?? '') <= now - week) best = { version, integrity }
  }

  return best
}

function original(provider: UpdatableAgent, env: NodeJS.ProcessEnv) {
  const file = findAgentCli(provider, env)
  const pkg = UPDATABLE_AGENTS[provider]
  const prefix = file && npmPrefix(realpathSync(file), pkg)

  if (!prefix) return
  const root = path.join(prefix, 'lib', 'node_modules', pkg)
  const { name, version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as {
    name: string
    version: string
  }

  if (name === pkg && stable.test(version)) return { root, version }
}

function executable(directory: string, provider: UpdatableAgent) {
  const name = provider === 'claude-code' ? 'claude' : provider
  const bin = path.join(directory, 'node_modules', '.bin', name)
  const actual = realpathSync(bin)

  if (
    !actual.startsWith(path.join(directory, 'node_modules', UPDATABLE_AGENTS[provider]) + path.sep)
  )
    throw new Error('Invalid tool path')
  requireExternal(provider, bin, actual)

  return bin
}

function active(root: string, provider: UpdatableAgent, base: { root: string; version: string }) {
  try {
    const info = JSON.parse(readFileSync(path.join(root, 'active.json'), 'utf8')) as {
      directory: string
      base: string
      original: string
      version: string
    }

    if (
      info.base !== base.root ||
      info.original !== base.version ||
      !stable.test(info.version) ||
      !olderThan(base.version, info.version) ||
      !/^build-[a-zA-Z0-9]{6}$/u.test(info.directory)
    )
      return
    const bin = executable(path.join(realpathSync(root), info.directory), provider)

    return { bin, version: info.version }
  } catch {
    return
  }
}

/** npm verifies the downloaded tarball. Match its lock entry with the aged release before executing anything. */
export async function stageTool(
  dir: string,
  provider: UpdatableAgent,
  release: Release,
  env: NodeJS.ProcessEnv,
) {
  const pkg = UPDATABLE_AGENTS[provider]
  const network = Object.fromEntries(
    Object.entries(env).filter(([key]) =>
      /^(?:PATH|HOME|HTTPS?_PROXY|NO_PROXY|ALL_PROXY|NODE_EXTRA_CA_CERTS|SSL_CERT_FILE)$/iu.test(
        key,
      ),
    ),
  )
  const options = { env: network, cwd: dir, timeout: 10 * 60_000 }

  writeFileSync(path.join(dir, 'package.json'), '{"private":true}')
  await run(
    'npm',
    [
      'install',
      '--registry=https://registry.npmjs.org',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      '--save-exact',
      '--package-lock=true',
      '--global=false',
      pkg + '@' + release.version,
    ],
    options,
  )
  const lock = JSON.parse(readFileSync(path.join(dir, 'package-lock.json'), 'utf8')) as {
    packages: Record<string, Release>
  }
  const installed = lock.packages['node_modules/' + pkg]

  if (installed?.version !== release.version || installed.integrity !== release.integrity)
    throw new Error('Tool integrity mismatch')
  const { stdout } = await run(executable(dir, provider), ['--version'], {
    ...options,
    env: { HOME: dir, PATH: env.PATH },
    timeout: 15_000,
  })

  if (versionOf(stdout) !== release.version) throw new Error('Tool version mismatch')
}

async function registry(pkg: string) {
  const response = await fetch('https://registry.npmjs.org/' + pkg, {
    signal: AbortSignal.timeout(60_000),
  })

  if (!response.ok) throw new Error('Tool registry unavailable')

  return (await response.json()) as Registry
}

export function toolPilot(
  home: string,
  managed: boolean,
  selection: string | undefined,
  deps = { registry, stage: stageTool },
) {
  const tools = (Object.keys(UPDATABLE_AGENTS) as UpdatableAgent[]).filter(
    (provider) => managed && selection?.split(',').includes(provider),
  )
  const folder = (provider: UpdatableAgent) => path.join(home, 'tool-updates', provider)
  const next = new Map<string, number>()
  let running = false

  return {
    // Only a future probe sees the new version. Running agents retain their own executable.
    environment(provider: LocalAgentProvider, env: NodeJS.ProcessEnv) {
      const tool = tools.find((item) => item === provider)

      if (!tool) return env
      try {
        const base = original(tool, env)
        const copy = base && active(folder(tool), tool, base)

        if (copy)
          return {
            ...env,
            PATH: [path.dirname(copy.bin), env.PATH].filter(Boolean).join(path.delimiter),
          }
      } catch {
        return env
      }

      return env
    },
    async check(
      idle: () => Promise<boolean>,
      listed: (provider: UpdatableAgent) => boolean,
      userEnv: () => Promise<NodeJS.ProcessEnv>,
    ) {
      if (running) return
      let failed = false

      running = true
      try {
        for (const provider of tools) {
          if (!listed(provider) || (next.get(provider) ?? 0) > Date.now() || !(await idle()))
            continue
          next.set(provider, Date.now() + 6 * 60 * 60_000)
          try {
            const env = await userEnv()
            const base = original(provider, env)

            if (!base) continue
            const root = folder(provider)
            const current = active(root, provider, base)?.version ?? base.version
            const release = eligibleRelease(
              await deps.registry(UPDATABLE_AGENTS[provider]),
              current,
              Date.now(),
            )

            if (!release || !(await idle())) continue
            mkdirSync(root, { recursive: true, mode: 0o700 })
            const dir = mkdtempSync(path.join(realpathSync(root), 'build-'))
            let committed = false

            try {
              await deps.stage(dir, provider, release, env)
              if (
                !(await idle()) ||
                !listed(provider) ||
                original(provider, env)?.version !== base.version
              )
                continue
              const marker = path.join(dir, 'active.json')

              writeFileSync(
                marker,
                JSON.stringify({
                  directory: path.basename(dir),
                  base: base.root,
                  original: base.version,
                  version: release.version,
                }),
              )
              renameSync(marker, path.join(root, 'active.json'))
              committed = true
            } finally {
              if (!committed) rmSync(dir, { recursive: true, force: true })
            }
          } catch {
            failed = true
          }
        }
        if (failed) throw new Error('Tool update deferred')
      } finally {
        running = false
      }
    },
  }
}
