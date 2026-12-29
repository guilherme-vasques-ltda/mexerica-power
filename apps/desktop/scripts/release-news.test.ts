import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { LOCALES } from '../src/i18n/languages.ts'

import { releaseNewsProblems } from './release-news.ts'

const RELEASES = 'src/mexerica/whats-new/releases'

const inEvery = (text: string) =>
  Object.fromEntries(LOCALES.map(({ code }) => [code, `${text} ${code}`]))

function withApp(
  { version = '1.10.0', files, listed }: { version?: string; files: object; listed?: string[] },
  check: (problems: string[]) => void,
) {
  const app = mkdtempSync(path.join(tmpdir(), 'release-news-'))
  const folder = path.join(app, RELEASES)

  try {
    mkdirSync(folder, { recursive: true })
    writeFileSync(path.join(app, 'package.json'), JSON.stringify({ version }))
    for (const [of, news] of Object.entries(files))
      writeFileSync(path.join(folder, `${of}.json`), JSON.stringify(news))
    writeFileSync(
      path.join(folder, 'index.ts'),
      (listed ?? Object.keys(files)).map((of) => `'${of}': () => import('./${of}.json')`).join(),
    )
    check(releaseNewsProblems(app))
  } finally {
    rmSync(app, { recursive: true })
  }
}

const good = { date: '2026-12-29', items: [{ kind: 'new', text: inEvery('**Bot**') }] }

test('this version has its news in every language of the app', () => {
  assert.deepEqual(releaseNewsProblems(), [], 'see docs/releases/README.md, "Novidades"')
})

test('a version without news, or with news left out of the app, cannot ship', () => {
  withApp({ files: { '1.9.0': good, '1.10.0': good } }, (problems) =>
    assert.deepEqual(problems, []),
  )
  withApp({ files: { '1.9.0': good } }, (problems) =>
    assert.deepEqual(problems, [
      `Desktop 1.10.0 has no news: rename ${RELEASES}/next.json to 1.10.0.json`,
    ]),
  )
  withApp({ files: { '1.10.0': good }, listed: [] }, ([problem]) =>
    assert.match(problem, /1\.10\.0\.json is not listed/),
  )
  withApp({ version: '1.9.0', files: { '1.9.0': good, '1.10.0': good } }, (problems) =>
    assert.deepEqual(problems, ['1.10.0.json is newer than Desktop 1.9.0']),
  )
})

test('the news of the version to come is checked and needs no date yet', () => {
  withApp(
    { files: { '1.10.0': good, next: { items: good.items } }, listed: ['1.10.0'] },
    (problems) => assert.deepEqual(problems, []),
  )
  withApp({ files: { '1.10.0': good, next: { items: [] } }, listed: ['1.10.0'] }, (problems) =>
    assert.deepEqual(problems, ['next.json has no items']),
  )
})

test('every item needs a kind and its own text in each language', () => {
  const text = { ...inEvery('Same'), ja: '', de: 'Same en', fr: '**Bot' }

  withApp({ files: { '1.10.0': { date: 'soon', items: [{ kind: 'other', text }] } } }, (problems) =>
    assert.deepEqual(problems, [
      '1.10.0.json needs a date like 2026-12-29',
      '1.10.0.json, item 1: kind must be new, improved, fixed',
      '1.10.0.json, item 1: missing in ja',
      '1.10.0.json, item 1: still in English in de',
      '1.10.0.json, item 1: unclosed ** in fr',
    ]),
  )
  withApp({ files: { '1.10.0': { date: '2026-12-29', items: [] } } }, (problems) =>
    assert.deepEqual(problems, ['1.10.0.json has no items']),
  )
})
