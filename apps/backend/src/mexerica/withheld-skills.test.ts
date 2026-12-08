import { expect, test } from 'bun:test'

import { nativeSkillFiles } from '@/lib/claude-code-preview/native-skills'

test('the runtime does not install the built-in Teable skill', () => {
  const files = nativeSkillFiles([
    { relPath: 'teable/SKILL.md', content: Buffer.from('# teable') },
    { relPath: 'teable/scripts/query.sh', content: Buffer.from('#!/bin/sh') },
    { relPath: 'linear/SKILL.md', content: Buffer.from('# linear') },
  ])

  expect(files.map((file) => file.path)).toEqual(['linear/SKILL.md'])
})
