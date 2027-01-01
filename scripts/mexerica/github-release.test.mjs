import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

import { insertChangelog, renderChangelog } from './docs-changelog.mjs'
import {
  autoSummary,
  buildRelease,
  pullRequests,
  releaseTag,
  releaseTitle,
  renderNotes,
} from './github-release.mjs'
import { readNews, renderNews, writeNews } from './release-news.mjs'

const A = 'a'.repeat(40)
const B = 'b'.repeat(40)

test('tag and title carry the app version, never the bare upstream v-tag', () => {
  assert.equal(releaseTag('desktop', '0.173.1'), 'desktop-v0.173.1')
  assert.equal(releaseTitle('desktop', '0.173.1'), 'Mexerica Desktop 0.173.1')
  assert.equal(releaseTag('ios', '0.76.0'), 'ios-v0.76.0')
  assert.equal(releaseTitle('android', '1.51.0'), 'Mexerica Android 1.51.0')
  assert.equal(releaseTitle('cli', '0.40.0'), 'Mexerica CLI 0.40.0')
})

test('pull requests come from merge and squash commits, oldest first', () => {
  const log = [
    'Merge pull request #12 from org/feat/b\0Second change\n',
    'Fix the thing (#11)\0',
    'chore: direct commit\0',
    'Merge pull request #10 from org/feat/a\0\nFirst change\n',
  ].join('\x1e\n')

  assert.deepEqual(pullRequests(log), [
    { number: 10, title: 'First change' },
    { number: 11, title: 'Fix the thing' },
    { number: 12, title: 'Second change' },
  ])
})

test('notes link only our download site and attach nothing', () => {
  const notes = renderNotes({
    component: 'desktop',
    version: '0.173.1',
    sourceSha: B,
    previousSha: A,
    prs: [{ number: 7, title: 'Something' }],
    downloads: [
      {
        label: 'macOS Apple Silicon',
        url: 'https://download.mexerica.app/desktop/releases/Mexerica-0.173.1-arm64.dmg',
      },
    ],
  })

  assert.match(notes, /^Mexerica Desktop 0\.173\.1, montado do commit/u)
  assert.match(notes, /- Something \(#7\)/u)
  assert.match(notes, /compare\/aaaaaaaaaaaa\.\.\.bbbbbbbbbbbb/u)
  assert.doesNotMatch(notes, /nuphos/iu)
  for (const url of notes.match(/https:\/\/[^\s)]+/gu)) {
    assert.ok(
      url.startsWith('https://download.mexerica.app/') ||
        url.startsWith('https://github.com/guilherme-vasques-ltda/mexerica-power/'),
      url,
    )
  }
})

test('a summary leads the notes and the pull requests fold into a technical list', () => {
  const notes = renderNotes({
    component: 'desktop',
    version: '0.176.0',
    sourceSha: B,
    previousSha: A,
    prs: [
      { number: 8, title: 'docs(openwiki): refresh evidence through 1234abcd' },
      { number: 9, title: 'feat(calendly): conectar' },
    ],
    summary: '### Calendly\n\n- Conecte o Calendly.\n',
  })

  assert.match(notes, /## O que há de novo\n\n### Calendly\n\n- Conecte o Calendly\./u)
  assert.match(notes, /## Detalhes técnicos\n\n<details>\n<summary>1 pull requests<\/summary>/u)
  assert.match(notes, /- feat\(calendly\): conectar \(#9\)\n\n<\/details>/u)
  assert.doesNotMatch(notes, /openwiki/u)
})

test('the same summary becomes the Mintlify changelog entry, tagged by platform', () => {
  assert.equal(
    renderChangelog({
      version: '0.176.0',
      summary: '### Calendly\n\n- Conecte o Calendly.\n',
      date: new Date('2026-12-20T15:00:00Z'),
      downloads: [{ label: 'macOS Apple Silicon' }, { label: 'Linux x64' }],
    }),
    '<Update label="0.176.0" description="2026-12-20" tags={["Mac", "Linux"]}>\n\n**Calendly**\n\n- Conecte o Calendly.\n\n</Update>\n',
  )
})

test('a new entry goes above the newest one and a rerun replaces its own entry', () => {
  const page =
    '---\ntitle: "Novidades"\n---\n\nIntro.\n\n<Update label="0.175.0" description="x">\n\n- Old.\n\n</Update>\n'
  const added = insertChangelog(
    page,
    '<Update label="0.176.0" description="y">\n\n- New.\n\n</Update>\n',
  )

  assert.ok(added.indexOf('0.176.0') < added.indexOf('0.175.0'))
  assert.match(added, /^---\ntitle/u)
  const replaced = insertChangelog(
    added,
    '<Update label="0.176.0" description="y">\n\n- Newer.\n\n</Update>\n',
  )

  assert.match(replaced, /- Newer\./u)
  assert.doesNotMatch(replaced, /- New\./u)
  assert.match(replaced, /- Old\./u)
  assert.throws(() => insertChangelog(page, '- no entry'), /must start with <Update/u)
})

test('without a curated summary, features and fixes come from the pull request titles', () => {
  assert.equal(
    autoSummary([
      { number: 1, title: 'feat(calendly): conectar com chave pessoal (MEP-1286)' },
      { number: 2, title: 'fix: tira termos internos (MEP-1336, MEP-1337)' },
      { number: 3, title: 'docs(openwiki): refresh evidence through 1234abcd' },
      { number: 4, title: 'test(ios): confere a nota' },
      { number: 5, title: 'Plain title' },
      { number: 6, title: 'feat(ios): conectar com chave pessoal (MEP-1287)' },
    ]),
    '### Novidades\n\n- Conectar com chave pessoal\n\n### Correções\n\n- Tira termos internos',
  )
})

test('pull request titles never become markup in the notes or the docs entry', () => {
  const title = 'feat: </Update><script>alert(1)</script> {process.env.X}'
  const summary = autoSummary([{ number: 9, title }])
  const notes = renderNotes({
    component: 'desktop',
    version: '0.173.1',
    sourceSha: B,
    previousSha: A,
    prs: [{ number: 9, title }],
    downloads: [],
  })
  const entry = renderChangelog({ version: '0.173.1', summary, date: new Date('2026-12-20') })

  for (const text of [summary, notes, entry.replace(/^<Update [^>]*>|<\/Update>\n$/gu, '')])
    assert.doesNotMatch(text, /<\/?(?:Update|script)|\{process/u)
  assert.match(summary, /&#60;\/Update&#62;&#60;script&#62;/u)
  assert.equal(entry.match(/<\/Update>/gu).length, 1)
})

const repo = mkdtempSync(join(tmpdir(), 'github-release-'))

after(() => rmSync(repo, { recursive: true, force: true }))
const git = (...args) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], {
    cwd: repo,
    encoding: 'utf8',
  }).trim()

function commit(version, message) {
  mkdirSync(join(repo, 'apps/desktop'), { recursive: true })
  writeFileSync(join(repo, 'apps/desktop/package.json'), JSON.stringify({ version }))
  git('add', '.')
  git('commit', '-q', '-m', message)

  return git('rev-parse', 'HEAD')
}

git('init', '-q', '-b', 'main')
const previous = commit('0.173.0', 'Merge pull request #1 from org/a\n\nFirst')
const source = commit('0.173.1', 'Merge pull request #2 from org/b\n\nSecond')
const stray = commit('0.173.2', 'unpublished')

git('update-ref', 'refs/remotes/origin/main', source)

async function inRepo(run) {
  const cwd = process.cwd()

  process.chdir(repo)
  try {
    return await run()
  } finally {
    process.chdir(cwd)
  }
}

const onlyArm = async (url) => ({ ok: url.endsWith('-arm64.dmg') })

test('a published version on main becomes a draft with its pull requests', async () => {
  const release = await inRepo(() =>
    buildRelease({
      component: 'desktop',
      version: '0.173.1',
      sourceSha: source,
      previousSha: previous,
      fetcher: onlyArm,
    }),
  )

  assert.equal(release.tag, 'desktop-v0.173.1')
  assert.equal(release.title, 'Mexerica Desktop 0.173.1')
  assert.match(release.notes, /- Second \(#2\)/u)
  assert.doesNotMatch(release.notes, /First/u)
  assert.match(release.notes, /Mexerica-0\.173\.1-arm64\.dmg/u)
  assert.doesNotMatch(release.notes, /x64/u)
})

test('fails closed on a version the source does not carry', async () => {
  await assert.rejects(
    inRepo(() =>
      buildRelease({
        component: 'desktop',
        version: '0.173.2',
        sourceSha: source,
        fetcher: onlyArm,
      }),
    ),
    /is 0\.173\.1, not 0\.173\.2/u,
  )
})

test('fails closed on a commit outside main and release branches', async () => {
  await assert.rejects(
    inRepo(() =>
      buildRelease({
        component: 'desktop',
        version: '0.173.2',
        sourceSha: stray,
        fetcher: onlyArm,
      }),
    ),
    /is not on main or a release/u,
  )
})

test('a version not yet on the download site drafts without links and warns why', async () => {
  const release = await inRepo(() =>
    buildRelease({
      component: 'desktop',
      version: '0.173.1',
      sourceSha: source,
      previousSha: previous,
      fetcher: async () => ({ ok: false, status: 404 }),
    }),
  )

  assert.doesNotMatch(release.notes, /## Baixar/u)
  assert.doesNotMatch(release.changelog, /tags=/u)
  assert.match(
    release.warnings[0],
    /not on https:\/\/download\.mexerica\.app yet: .*-arm64\.dmg 404/u,
  )
})

test('names the reason when the download site cannot be reached', async () => {
  const release = await inRepo(() =>
    buildRelease({
      component: 'desktop',
      version: '0.173.1',
      sourceSha: source,
      previousSha: previous,
      fetcher: async () => {
        throw new Error('unexpected redirect')
      },
    }),
  )

  assert.match(release.warnings[0], /-arm64\.dmg unexpected redirect/u)
})

test('the previous release defaults to the newest older tag of the same app', async () => {
  git('tag', 'desktop-v0.173.0', previous)
  git('tag', 'desktop-v0.172.9', previous)
  git('tag', 'ios-v0.173.0', source)
  try {
    const release = await inRepo(() =>
      buildRelease({
        component: 'desktop',
        version: '0.173.1',
        sourceSha: source,
        fetcher: onlyArm,
      }),
    )

    assert.equal(release.previousSha, previous)
    assert.match(release.notes, /- Second \(#2\)/u)
  } finally {
    git('tag', '-d', 'desktop-v0.173.0', 'desktop-v0.172.9', 'ios-v0.173.0')
  }
})

test('a curated summary in docs/releases wins over the pull request titles', async () => {
  mkdirSync(join(repo, 'docs/releases/desktop'), { recursive: true })
  writeFileSync(join(repo, 'docs/releases/desktop/0.173.1.md'), '### Tema\n\n- Curado.\n')
  try {
    const release = await inRepo(() =>
      buildRelease({
        component: 'desktop',
        version: '0.173.1',
        sourceSha: source,
        previousSha: previous,
        fetcher: onlyArm,
      }),
    )

    assert.match(release.notes, /## O que há de novo\n\n### Tema\n\n- Curado\./u)
    assert.match(release.changelog, /\*\*Tema\*\*/u)
  } finally {
    rmSync(join(repo, 'docs'), { recursive: true })
  }
})

test('without a summary, the news the app shows for the version is the summary', async () => {
  const folder = join(repo, 'apps/desktop/src/mexerica/whats-new/releases')
  const text = { en: 'Pages {open}.', 'pt-BR': 'As **Páginas** {abrem}.' }

  mkdirSync(folder, { recursive: true })
  writeFileSync(
    join(folder, '0.173.1.json'),
    JSON.stringify({ date: '2026-12-20', items: [{ kind: 'improved', text }] }),
  )
  try {
    const release = await inRepo(() =>
      buildRelease({
        component: 'desktop',
        version: '0.173.1',
        sourceSha: source,
        previousSha: previous,
        fetcher: onlyArm,
      }),
    )
    const line = '- **Melhorado:** As **Páginas** &#123;abrem&#125;.'

    assert.ok(release.notes.includes(`## O que há de novo\n\n${line}`))
    assert.ok(release.changelog.includes(line))
    assert.equal(
      renderNews(readNews('0.173.1', repo), 'en'),
      '- **Improved:** Pages &#123;open&#125;.',
    )
  } finally {
    rmSync(folder, { recursive: true })
  }
})

test('the news of a version goes into the page of every language the docs have', () => {
  const docs = mkdtempSync(join(tmpdir(), 'docs-news-'))

  try {
    for (const folder of ['pt-br', 'gn', 'images']) mkdirSync(join(docs, folder))
    for (const folder of ['pt-br', 'gn'])
      writeFileSync(
        join(docs, folder, 'changelog.mdx'),
        'Intro\n\n<Update label="0.1.0">\n</Update>\n',
      )
    assert.deepEqual(writeNews('0.185.0', docs).sort(), ['gn', 'pt-br'])
    const page = readFileSync(join(docs, 'pt-br/changelog.mdx'), 'utf8')

    assert.match(page, /Intro\n\n<Update label="0\.185\.0" .*"Linux"\]\}>\n\n- \*\*Novo:\*\* /u)
    assert.ok(page.indexOf('0.185.0') < page.indexOf('0.1.0'))
    assert.match(readFileSync(join(docs, 'gn/changelog.mdx'), 'utf8'), /\*\*Pyahu:\*\*/u)
    assert.throws(() => writeNews('0.1.0', docs), /has no news/u)
  } finally {
    rmSync(docs, { recursive: true })
  }
})

test('a summary adds the changelog entry to the output', async () => {
  const release = await inRepo(() =>
    buildRelease({
      component: 'desktop',
      version: '0.173.1',
      sourceSha: source,
      previousSha: previous,
      summary: '- Novidade.\n',
      date: new Date('2026-12-20T15:00:00Z'),
      fetcher: onlyArm,
    }),
  )

  assert.match(release.notes, /## O que há de novo\n\n- Novidade\./u)
  assert.match(
    release.changelog,
    /^<Update label="0\.173\.1" description="2026-12-20" tags=\{\["Mac"\]\}>/u,
  )
})

test('rejects bad input before touching git', async () => {
  await assert.rejects(
    buildRelease({ component: 'backend', version: '1.0.0', sourceSha: A }),
    /Unknown component/u,
  )
  await assert.rejects(
    buildRelease({ component: 'ios', version: 'v1.0.0', sourceSha: A }),
    /stable X\.Y\.Z/u,
  )
  await assert.rejects(
    buildRelease({ component: 'ios', version: '1.0.0', sourceSha: 'main' }),
    /40-character/u,
  )
})
