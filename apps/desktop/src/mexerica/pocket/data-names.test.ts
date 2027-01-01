import assert from 'node:assert/strict'
import test from 'node:test'

import { namedFacts } from './data-names.ts'

test('the fields tools often take have plain names, and the Agent’s own note comes last', () => {
  assert.deepEqual(namedFacts({ query: 'hem' }), [['Search for', 'hem']])
  assert.deepEqual(namedFacts({ label: 'Creating the task', title: 'Call the tailor' }), [
    ['Title', 'Call the tailor'],
    ['Step', 'Creating the task'],
  ])
  for (const name of ['repoName', 'repo_name', 'repository'])
    assert.deepEqual(namedFacts({ [name]: 'facebook/react' }), [['Repository', 'facebook/react']])
})

test('any other field keeps the name it came with, and two never share one', () => {
  assert.deepEqual(namedFacts({ maxResults: 3, dry: true }), [
    ['maxResults', '3'],
    ['dry', 'true'],
  ])
  assert.deepEqual(namedFacts({ repoName: 'a', repository: 'b' }), [
    ['repoName', 'a'],
    ['repository', 'b'],
  ])
  assert.deepEqual(namedFacts({ constructor: 'x' }), [['constructor', 'x']])
})
