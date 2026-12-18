import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

import {
  buildRelease,
  pullRequests,
  releaseTag,
  releaseTitle,
  renderNotes,
} from './github-release.mjs'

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
        url: 'https://download.mexerica.app/desktop/stable/Mexerica-0.173.1-arm64.dmg',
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

test('fails closed when the download site does not have the version', async () => {
  await assert.rejects(
    inRepo(() =>
      buildRelease({
        component: 'desktop',
        version: '0.173.1',
        sourceSha: source,
        fetcher: async () => ({ ok: false }),
      }),
    ),
    /is not on https:\/\/download\.mexerica\.app/u,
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
