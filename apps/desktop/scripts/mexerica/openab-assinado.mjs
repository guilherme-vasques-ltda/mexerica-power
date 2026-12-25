// The openab a release reuses instead of compiling (mexerica-openab.yml builds and signs it on main).
//
//   node scripts/mexerica/openab-assinado.mjs nome <target>            the artifact name for this checkout
//   node scripts/mexerica/openab-assinado.mjs compilar <target> <dir>  compiles <dir>/openab-<target>
//   node scripts/mexerica/openab-assinado.mjs conferir <commit> <dir> <target...>
//
// `conferir` writes to <dir> only binaries whose signature says that mexerica-openab.yml built this very
// target on main, from the same openab source and prepare.mjs as <commit>. It prints { target: sha256 }.
// Anything it cannot prove is left out, and the release compiles that target.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const WORKFLOW = '.github/workflows/mexerica-openab.yml'
/** What decides the binary: the openab source, and the script that pins its toolchain and flags. */
const SOURCES = ['apps/runtime/openab', 'apps/desktop/local-runtime/prepare.mjs']
const TARGET = /^(?:darwin|linux|win32)-(?:arm64|x64)$/u
const SHA = /^[0-9a-f]{40}$/u

const command = (name, args) =>
  execFileSync(name, args, { maxBuffer: 512 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })

/** The git ids of SOURCES at a commit. */
export function sourcesOf(commit, run = command) {
  return SOURCES.map((path) =>
    String(run('git', ['rev-parse', '--verify', `${commit}:${path}`])).trim(),
  )
}

export const artifactName = (target, sources) =>
  `openab-${target}-${sources.map((id) => id.slice(0, 12)).join('-')}`

/** Whether one verified attestation is about these bytes, this target and these sources. */
function vouches(result, { target, sha256, sources, run }) {
  const { statement, signature } = result.verificationResult
  const commit = signature.certificate.sourceRepositoryDigest

  return (
    SHA.test(commit) &&
    statement.subject.some((s) => s.name === `openab-${target}` && s.digest.sha256 === sha256) &&
    sourcesOf(commit, run).join() === sources.join()
  )
}

function verified(target, { repo, sources, work, run, warn }) {
  const name = artifactName(target, sources)
  const { artifacts } = JSON.parse(
    run('gh', ['api', `repos/${repo}/actions/artifacts?name=${name}&per_page=10`]),
  )
  const candidates = artifacts
    .filter(
      ({ expired, workflow_run: from }) =>
        !expired && from?.head_branch === 'claude/openab-prova' && from.head_repository_id === from.repository_id,
    )
    .sort((a, b) => b.id - a.id)
    .slice(0, 3)

  for (const { id } of candidates) {
    try {
      const zip = join(work, `${id}.zip`)
      const file = join(work, `openab-${target}`)

      writeFileSync(zip, run('gh', ['api', `repos/${repo}/actions/artifacts/${id}/zip`]))
      // To stdout: an archive made to write other files cannot.
      const bytes = run('unzip', ['-p', zip, `openab-${target}`])

      writeFileSync(file, bytes)
      const sha256 = createHash('sha256').update(bytes).digest('hex')
      const results = JSON.parse(
        run('gh', [
          'attestation',
          'verify',
          file,
          '--repo',
          repo,
          '--signer-workflow',
          `${repo}/${WORKFLOW}`,
          '--source-ref',
          'refs/heads/claude/openab-prova',
          '--deny-self-hosted-runners',
          '--format',
          'json',
        ]),
      )

      if (results.some((result) => vouches(result, { target, sha256, sources, run })))
        return { bytes, sha256 }
      warn(`${target}: artifact ${id} is signed for another target or source`)
    } catch (error) {
      warn(`${target}: artifact ${id} did not verify: ${String(error.stderr || error.message)}`)
    }
  }

  return null
}

/** Writes the binaries that verify to `dir` and returns { target: sha256 } for them. */
export function conferir({ repo, commit, dir, targets, run = command, warn = console.warn }) {
  if (!SHA.test(commit)) throw new Error('commit must be a full 40-character SHA')
  for (const target of targets)
    if (!TARGET.test(target)) throw new Error(`Unknown target: ${target}`)
  const hashes = {}
  const work = mkdtempSync(join(tmpdir(), 'openab-'))

  mkdirSync(dir, { recursive: true })
  try {
    const sources = sourcesOf(commit, run)

    for (const target of targets) {
      try {
        const found = verified(target, { repo, sources, work, run, warn })

        if (!found) continue
        writeFileSync(join(dir, `openab-${target}`), found.bytes)
        hashes[target] = found.sha256
      } catch (error) {
        warn(
          `${target}: could not look for a signed openab: ${String(error.stderr || error.message)}`,
        )
      }
    }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }

  return hashes
}

async function compilar(target, dir) {
  if (!TARGET.test(target)) throw new Error(`Unknown target: ${target}`)
  const { buildOpenab } = await import('../../local-runtime/prepare.mjs')
  const { openabRevision } = await import('../../local-runtime/bundle-stamp.mjs')
  const binary = buildOpenab(target, openabRevision())

  if (!binary) throw new Error(`No openab for ${target}`)
  mkdirSync(dir, { recursive: true })
  cpSync(binary, join(dir, `openab-${target}`))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [action, first, dir, ...targets] = process.argv.slice(2)

  if (action === 'nome') console.log(artifactName(first, sourcesOf('HEAD')))
  else if (action === 'compilar') await compilar(first, dir)
  else if (action === 'conferir') {
    const warn = (text) => console.error(`::warning::${text.trim().replace(/\s*\n\s*/gu, ' | ')}`)

    console.log(
      JSON.stringify(
        conferir({ repo: process.env.GITHUB_REPOSITORY, commit: first, dir, targets, warn }),
      ),
    )
  } else throw new Error('Use nome, compilar or conferir')
}
