#!/usr/bin/env node
// Prints {tag, title, notes, changelog, previousSha} for an app version's GitHub release draft:
//   node scripts/mexerica/github-release.mjs <component> <X.Y.Z> <source-sha> [<previous-sha>] [<summary.md>]
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

import { renderChangelog } from './docs-changelog.mjs'

export const DOWNLOAD_URL = 'https://download.mexerica.app'
const REPOSITORY_URL = 'https://github.com/guilherme-vasques-ltda/mexerica-power'
const STABLE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u
const SHA = /^[0-9a-f]{40}$/u
const OPENWIKI_REFRESH = /^docs\(openwiki\): refresh evidence/u
const COMMIT_TYPE = /^(\w+)(?:\([^)]*\))?!?:\s*/u
const ISSUE_REFS = / ?\(MEP-\d+(?:, MEP-\d+)*\)/gu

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

const compareVersions = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number))

  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}

/** A pull request title as plain text, so Markdown, HTML and MDX never read it as markup. */
export function plainTitle(title) {
  return title.replace(/[<>{}]/gu, (c) => `&#${c.codePointAt(0)};`)
}

/** A plain summary from the pull request titles, used when no curated summary exists. */
export function autoSummary(prs) {
  const groups = { feat: ['Novidades', []], fix: ['Correções', []] }

  for (const { title } of prs) {
    const type = title.match(COMMIT_TYPE)
    const items = type && groups[type[1]]?.[1]
    const text = type ? title.slice(type[0].length).replaceAll(ISSUE_REFS, '').trim() : ''

    const item = text && plainTitle(`${text[0].toUpperCase()}${text.slice(1)}`)

    if (items && item && !items.includes(item)) items.push(item)
  }

  return Object.values(groups)
    .filter(([, items]) => items.length > 0)
    .map(([heading, items]) => [`### ${heading}`, '', ...items.map((i) => `- ${i}`)].join('\n'))
    .join('\n\n')
}

export function renderNotes({
  component,
  version,
  sourceSha,
  previousSha,
  prs,
  downloads,
  note,
  summary,
}) {
  const { delivery } = COMPONENTS[component]
  const lines = [
    `${releaseTitle(component, version)}, montado do commit [\`${sourceSha.slice(0, 9)}\`](${REPOSITORY_URL}/commit/${sourceSha}).`,
    '',
  ]

  if (note) lines.push(note, '')
  if (summary) lines.push('## O que há de novo', '', summary.trim(), '')
  if (downloads?.length) {
    lines.push('## Baixar', '', ...downloads.map(({ label, url }) => `- [${label}](${url})`), '')
  }
  lines.push(delivery, 'Este release não traz arquivos anexos.', '')
  if (previousSha) {
    const listed = prs.filter(({ title }) => !OPENWIKI_REFRESH.test(title))

    if (summary) {
      lines.push(
        '## Detalhes técnicos',
        '',
        '<details>',
        `<summary>${listed.length} pull requests</summary>`,
        '',
      )
    } else {
      lines.push('## Mudanças', '')
    }
    if (listed.length === 0) lines.push('- Nenhum pull request novo.')
    for (const { number, title } of listed) lines.push(`- ${plainTitle(title)} (#${number})`)
    if (summary) lines.push('', '</details>')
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

function previousRelease(component, version) {
  const prefix = `${component}-v`
  const older = git('tag', '--list', `${prefix}*`)
    .split('\n')
    .map((tag) => tag.trim().slice(prefix.length))
    .filter((v) => STABLE.test(v) && compareVersions(v, version) < 0)
    .sort(compareVersions)

  return older.length > 0
    ? git('rev-list', '-n', '1', `${prefix}${older.at(-1)}`).trim()
    : undefined
}

async function published(downloads, fetcher) {
  const found = []
  const missing = []

  for (const item of downloads) {
    try {
      const response = await fetcher(item.url, { method: 'HEAD', redirect: 'error' })

      if (response.ok) found.push(item)
      else missing.push(`${item.url} ${response.status}`)
    } catch (error) {
      missing.push(`${item.url} ${error.message}`)
    }
  }

  return { found, missing }
}

export async function buildRelease({
  component,
  version,
  sourceSha,
  previousSha,
  summary,
  summaryFile = `docs/releases/${component}/${version}.md`,
  date = new Date(),
  fetcher = fetch,
}) {
  checkInputs(component, version, sourceSha, previousSha)
  const previous = previousSha ?? previousRelease(component, version)
  const spec = COMPONENTS[component]
  const warnings = []

  for (const sha of [sourceSha, previous].filter(Boolean)) {
    if (!onPublishedBranch(sha)) throw new Error(`${sha} is not on main or a release/* branch`)
  }
  const manifestVersion = spec.readVersion(git('show', `${sourceSha}:${spec.manifest}`))

  if (manifestVersion !== version)
    throw new Error(`${spec.manifest} at ${sourceSha} is ${manifestVersion}, not ${version}`)
  let downloads

  if (spec.downloads) {
    const { found, missing } = await published(spec.downloads(version), fetcher)

    if (found.length === 0)
      warnings.push(`${version} is not on ${DOWNLOAD_URL} yet: ${missing.join(', ')}`)
    downloads = found
  }
  const prs = previous
    ? pullRequests(
        git('log', '--first-parent', '--format=%s%x00%b%x1e', `${previous}..${sourceSha}`),
      )
    : []

  const text =
    summary ?? (existsSync(summaryFile) ? readFileSync(summaryFile, 'utf8') : autoSummary(prs))

  return {
    tag: releaseTag(component, version),
    title: releaseTitle(component, version),
    notes: renderNotes({
      component,
      version,
      sourceSha,
      previousSha: previous,
      prs,
      downloads,
      summary: text,
    }),
    changelog: renderChangelog({ version, summary: text, date, downloads }),
    previousSha: previous ?? '',
    warnings,
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [component, version, sourceSha, previousSha, summaryPath] = process.argv.slice(2)

  try {
    const release = await buildRelease({
      component,
      version,
      sourceSha,
      previousSha: previousSha || undefined,
      summary: summaryPath ? readFileSync(summaryPath, 'utf8') : undefined,
    })

    for (const warning of release.warnings) console.error(`::warning::${warning}`)
    process.stdout.write(`${JSON.stringify(release)}\n`)
  } catch (error) {
    console.error(`::error::${error.message}`)
    process.exit(1)
  }
}
