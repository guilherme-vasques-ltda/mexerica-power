// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))

export const PATCH_SOURCES = [
  'adapter-patches.mjs',
  'box-desktop-mcp.mjs',
  'skills-sync.mjs',
  'mexerica/kept-fetch.mjs',
  'mexerica/linked-repos.mjs',
  'skills-reload.mjs',
  'claude-session-env.mjs',
  'terminal-key-turn.mjs',
  'computer-use-permission.mjs',
]
export const STAMP_SOURCES = [
  'prepare.mjs',
  'mexerica/pi-package.mjs',
  'mexerica/pi-acp-exit.mjs',
  'mexerica/pi-acp-models.mjs',
  'mexerica/pi-acp-notices.mjs',
  'computer-use-permission.swift',
  'mexerica/skyberga-windows.cs',
  'mac-screen-host.swift',
  'mexerica/skyberga-x11.py',
  'mexerica/x11_surface.py',
  'rtc-host/main.go',
  'rtc-host/go.mod',
  'rtc-host/go.sum',
  'desktop-session.mjs',
  ...PATCH_SOURCES,
]
/** The backend's fixed attachment program, which the local runtime runs as its own job. */
export const ATTACHMENT_JOB = '../../backend/src/lib/claude-code-preview/attachment-job.mjs'
/** The backend's fixed program that reclaims an archived conversation's home, run the same way. */
export const SESSION_HOMES_JOB =
  '../../backend/src/lib/claude-code-preview/session-home-reclaim-job.mjs'
/** The runtime image's adapters, staged as the image stages them. */
export const RUNTIME_DIR = join(here, '../../runtime/image')
/** The openab source the runtime image and the Local runtime both build. */
export const OPENAB_DIR = join(here, '../../runtime/openab')
export const RUNTIME_SOURCES = [
  'patch-session.mjs',
  'runtime-defaults.mjs',
  'cmd-shell.mjs',
  'network-env.mjs',
  'claude-login.mjs',
  'codex-login.mjs',
  'panel-job.mjs',
  'grok-login.mjs',
  'antigravity-login.mjs',
  'opencode-login.mjs',
  'mexerica/connect-ai-login.mjs',
  'mexerica/antigravity-schedule.mjs',
  'mexerica/upload-fetch.mjs',
  'mexerica/turn-running.mjs',
  'mexerica/fetched-program.mjs',
  'mexerica/ffmpeg.mjs',
  'mexerica/opencode-model-choice.mjs',
  'mexerica/opencode-v2-config.mjs',
  'mexerica/opencode-shell.mjs',
  'mexerica/own-folder.mjs',
  'mexerica/opencode-always.mjs',
  'mexerica/opencode-call-first.mjs',
  'mexerica/search-asks.mjs',
  'mexerica/dsh-page-asks.mjs',
  'mexerica/opencode-config-home.mjs',
  'mexerica/opencode-import.mjs',
  'mexerica/opencode-forget.mjs',
  'mexerica/opencode-subagents.mjs',
  'mexerica/silent-mcp.mjs',
  'mexerica/mexerica-ai.mjs',
  'mexerica/pi-approvals.mjs',
  'mexerica/pi-turn-profile.mjs',
  'mexerica/pi-tool-images.mjs',
  'mexerica/pi-files.mjs',
  'mexerica/file-media.mjs',
  'mexerica/file-payload.mjs',
  'mexerica/google-files.mjs',
  'mexerica/pdf-text.mjs',
  'mexerica/pi-notices.mjs',
  'mexerica/pi-unstarted.mjs',
  'mexerica/pi-usage.mjs',
  'mexerica/windows-bash.mjs',
  'mexerica/windows-bash-words.mjs',
  'mexerica/windows-short-home.mjs',
  'mexerica/pi-connections.mjs',
  'mexerica/pi-key-login.mjs',
  'mexerica/pi-key-redaction.mjs',
  'mexerica/pi-known-models.mjs',
  'mexerica/vault-mask.mjs',
  'mexerica/vault-mask-filter.mjs',
  'mexerica/whatsapp-turn-profile.mjs',
  'mexerica/voice-turn-profile.mjs',
  'mexerica/project-files/turn.mjs',
  'mexerica/project-files/server.mjs',
  'mexerica/project-files/write.mjs',
  'mexerica/project-files/pi.mjs',
  'mexerica/project-files/names.mjs',
  ...[
    'lib/secrets/nuphos-rule.ts',
    'lib/secrets/pem-block.ts',
    'lib/secrets/scan-merge.ts',
    'lib/secrets/scan-view.ts',
    'mexerica/secrets/escaped-text.ts',
    'mexerica/secrets/provider-shapes.ts',
  ].map((file) => `../../backend/src/${file}`),
  'dsh-login.mjs',
  'dsh-sign-in.mjs',
  'hermes-login.mjs',
  'hermes-providers.json',
  'acp-shim.mjs',
  'agent-adopt.mjs',
  'hermes-session.mjs',
  'opencode-session.mjs',
  'pi-login.mjs',
  'pi-session.mjs',
  'pi-acp/package.json',
  'pi-acp/package-lock.json',
  'pi/package.json',
  'pi/package-lock.json',
  'browser-login.mjs',
  'cursor-login.mjs',
  'codebuddy-login.mjs',
  'minimax-auth.mjs',
  'minimax-login.mjs',
  'reply-images.mjs',
  'reply-image-stream.mjs',
  'mcp-bridge-config.mjs',
  'mcp-http-bridge.mjs',
  'runtime-guard.sh',
  'native-question.mjs',
  'session-home.mjs',
  'team-skills.mjs',
  'process-death.mjs',
  ATTACHMENT_JOB,
  SESSION_HOMES_JOB,
  ...[
    'package.json',
    'package-lock.json',
    'patch-adapter.mjs',
    'turn-completion.mjs',
    'session-state.mjs',
    'default-effort.mjs',
    'project-instructions.mjs',
    'ask-user-question.mjs',
    'mcp-delivery.mjs',
    'plan-first.mjs',
    'real-path.mjs',
  ].map((file) => `claude-agent-acp/${file}`),
  ...[
    'package.json',
    'package-lock.json',
    'patch-adapter.mjs',
    'session-config.mjs',
    'steering.mjs',
    'restore-history.mjs',
    'process-death.mjs',
    'ask-user-input.mjs',
    'file-notice.mjs',
    'plan-first.mjs',
    'ultrafast.mjs',
    'turn-usage.mjs',
    'command-permissions.mjs',
    'stop-commands.mjs',
    'stderr-tail.mjs',
  ].map((file) => `codex-acp/${file}`),
]

/** A digest of the given files, so a changed pin or patch yields a different value. */
export function digestOf(files, dir = here) {
  const hash = createHash('sha256')

  for (const file of files)
    hash
      .update(file)
      .update('\0')
      .update(readFileSync(join(dir, file)))

  return hash.digest('hex').slice(0, 16)
}

/** What a bundle staged by the current prepare.mjs and runtime image records in its manifest. */
export function bundleStamp(dir = here, runtimeDir = RUNTIME_DIR) {
  return digestOf(STAMP_SOURCES, dir) + digestOf(RUNTIME_SOURCES, runtimeDir)
}

/**
 * The git tree of OPENAB_DIR as it is on disk, uncommitted edits included, so it
 * equals the committed tree the runtime image is tagged with when the checkout is
 * clean. null without git.
 */
export function openabRevision(dir = OPENAB_DIR) {
  const scratch = mkdtempSync(join(tmpdir(), 'openab-index-'))
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: dir,
      env: { ...process.env, GIT_INDEX_FILE: join(scratch, 'index') },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()

  try {
    git('add', '--all', '.')

    return git('write-tree', `--prefix=${git('rev-parse', '--show-prefix')}`)
  } catch {
    return null
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

export const ENGINE_SOURCES = [
  '../../../packages/context-budget/src/weights.ts',
  '../electron/main/mexerica/engine/inventory.ts',
  'mexerica/engine/archives.mjs',
  'mexerica/engine/agent.mjs',
  'mexerica/engine/anthropic-actions.mjs',
  'mexerica/engine/mac.mjs',
  'mexerica/engine/prepare.mjs',
  'mexerica/engine/query.mjs',
  'mexerica/engine/responses-context.mjs',
  'mexerica/engine/responses-images.mjs',
  'mexerica/engine/responses-usage.mjs',
  'mexerica/engine/worker.mjs',
]

/** What a bundle records as its stamp: the staging sources and the openab it carries. */
export function stagedStamp() {
  return `${bundleStamp()}${digestOf(ENGINE_SOURCES)}-${openabRevision()}`
}

/** ready, missing (no usable bundle) or stale (staged from other sources). */
export function bundleState(bundleDir, stamp = stagedStamp()) {
  let manifest

  try {
    manifest = JSON.parse(readFileSync(join(bundleDir, 'manifest.json'), 'utf8'))
  } catch {
    return 'missing'
  }
  if (!manifest.openab || !existsSync(join(bundleDir, manifest.openab))) return 'missing'
  for (const adapter of Object.keys(manifest.adapters ?? {}))
    if (!existsSync(join(bundleDir, 'adapters', adapter, manifest.adapters[adapter].entry)))
      return 'missing'

  return manifest.stamp === stamp ? 'ready' : 'stale'
}
