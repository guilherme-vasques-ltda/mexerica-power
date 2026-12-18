#!/usr/bin/env node
// Prints {tag, title, notes} for the GitHub release draft of a published app version:
//   node scripts/mexerica/github-release.mjs <component> <X.Y.Z> <source-sha> [<previous-sha>]
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

export const DOWNLOAD_URL = 'https://download.mexerica.app'
const REPOSITORY_URL = 'https://github.com/guilherme-vasques-ltda/mexerica-power'
const STABLE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u
const SHA = /^[0-9a-f]{40}$/u

const fromPackageJson = (text) => JSON.parse(text).version
const fromCargoToml = (text) => text.match(/^version = "([^"]+)"$/mu)?.[1]

export const COMPONENTS = {
  desktop: {
    name: 'Desktop',
    manifest: 'apps/desktop/package.json',
    readVersion: fromPackageJson,
    downloads: (version) =>
      [
        ['macOS Apple Silicon', `Mexerica-${version}-arm64.dmg`],
        ['macOS Intel', `Mexerica-${version}-x64.dmg`],
        ['Windows x64', `Mexerica-${version}-x64.exe`],
        ['Windows arm64', `Mexerica-${version}-arm64.exe`],
        ['Linux x64', `Mexerica-${version}-x86_64.AppImage`],
        ['Linux arm64', `Mexerica-${version}-arm64.AppImage`],
      ].map(([label, file]) => ({ label, url: `${DOWNLOAD_URL}/desktop/stable/${file}` })),
    delivery: 'O app instalado se atualiza sozinho pelo feed assinado de download.mexerica.app.',
  },
  ios: {
    name: 'iOS',
    manifest: 'apps/ios/package.json',
    readVersion: fromPackageJson,
    delivery: 'Distribuído pela App Store e pelo TestFlight.',
  },
  android: {
    name: 'Android',
    manifest: 'apps/android/package.json',
    readVersion: fromPackageJson,
    delivery: 'Distribuído pelo Google Play.',
  },
  cli: {
    name: 'CLI',
    manifest: 'apps/cli/Cargo.toml',
    readVersion: fromCargoToml,
    downloads: (version) => [
      { label: 'Script de instalação', url: `${DOWNLOAD_URL}/cli/v${version}/install.sh` },
    ],
    delivery: `Instale ou atualize com \`curl -fsSL ${DOWNLOAD_URL}/cli/install.sh | sh\`.`,
  },
}

export function releaseTag(component, version) {
  return `${component}-v${version}`
}

export function releaseTitle(component, version) {
  return `Mexerica ${COMPONENTS[component].name} ${version}`
}

/** Pull requests in `git log --first-parent --format=%s%x00%b%x1e` output, oldest first. */
export function pullRequests(log) {
  const found = []

  for (const entry of log.split('\x1e')) {
    const [subject = '', body = ''] = entry.replace(/^\n+/u, '').split('\0')
    const merge = subject.match(/^Merge pull request #(\d+) from /u)

    if (merge) {
      const title =
        body
          .split('\n')
          .find((line) => line.trim() !== '')
          ?.trim() ?? subject

      found.push({ number: Number(merge[1]), title })
      continue
    }
    const squash = subject.match(/^(.*) \(#(\d+)\)$/u)

    if (squash) found.push({ number: Number(squash[2]), title: squash[1].trim() })
  }

  return found.reverse()
}

export function renderNotes({ component, version, sourceSha, previousSha, prs, downloads, note }) {
  const { delivery } = COMPONENTS[component]
  const lines = [
    `${releaseTitle(component, version)}, montado do commit [\`${sourceSha.slice(0, 9)}\`](${REPOSITORY_URL}/commit/${sourceSha}).`,
    '',
  ]

  if (note) lines.push(note, '')
  if (downloads?.length) {
    lines.push('## Baixar', '', ...downloads.map(({ label, url }) => `- [${label}](${url})`), '')
  }
  lines.push(delivery, 'Este release não traz arquivos anexos.', '')
  if (previousSha) {
    lines.push('## Mudanças', '')
    if (prs.length === 0) lines.push('- Nenhum pull request novo.')
    for (const { number, title } of prs) lines.push(`- ${title} (#${number})`)
    lines.push(
      '',
      `**Comparação completa**: ${REPOSITORY_URL}/compare/${previousSha.slice(0, 12)}...${sourceSha.slice(0, 12)}`,
    )
  }

  return `${lines.join('\n').trimEnd()}\n`
}

export function checkInputs(component, version, sourceSha, previousSha) {
  if (!Object.hasOwn(COMPONENTS, component)) throw new Error(`Unknown component: ${component}`)
  if (!STABLE.test(version)) throw new Error(`Expected a stable X.Y.Z version, got ${version}`)
  if (!SHA.test(sourceSha)) throw new Error('The source must be a full 40-character commit SHA')
  if (previousSha && !SHA.test(previousSha))
    throw new Error('The previous release must be a full 40-character commit SHA')
}

const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })

function onPublishedBranch(sha) {
  return (
    git(
      'for-each-ref',
      '--contains',
      sha,
      '--format=%(refname)',
      'refs/remotes/origin/main',
      'refs/remotes/origin/release/',
    ).trim() !== ''
  )
}

async function published(downloads, fetcher) {
  const found = []

  for (const item of downloads) {
    const response = await fetcher(item.url, { method: 'HEAD', redirect: 'error' })

    if (response.ok) found.push(item)
  }

  return found
}

export async function buildRelease({
  component,
  version,
  sourceSha,
  previousSha,
  fetcher = fetch,
}) {
  checkInputs(component, version, sourceSha, previousSha)
  const spec = COMPONENTS[component]

  for (const sha of [sourceSha, previousSha].filter(Boolean)) {
    if (!onPublishedBranch(sha)) throw new Error(`${sha} is not on main or a release/* branch`)
  }
  const manifestVersion = spec.readVersion(git('show', `${sourceSha}:${spec.manifest}`))

  if (manifestVersion !== version)
    throw new Error(`${spec.manifest} at ${sourceSha} is ${manifestVersion}, not ${version}`)
  let downloads

  if (spec.downloads) {
    downloads = await published(spec.downloads(version), fetcher)
    if (downloads.length === 0) throw new Error(`${version} is not on ${DOWNLOAD_URL}`)
  }
  const prs = previousSha
    ? pullRequests(
        git('log', '--first-parent', '--format=%s%x00%b%x1e', `${previousSha}..${sourceSha}`),
      )
    : []

  return {
    tag: releaseTag(component, version),
    title: releaseTitle(component, version),
    notes: renderNotes({ component, version, sourceSha, previousSha, prs, downloads }),
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [component, version, sourceSha, previousSha] = process.argv.slice(2)

  try {
    const release = await buildRelease({
      component,
      version,
      sourceSha,
      previousSha: previousSha || undefined,
    })

    process.stdout.write(`${JSON.stringify(release)}\n`)
  } catch (error) {
    console.error(`::error::${error.message}`)
    process.exit(1)
  }
}
