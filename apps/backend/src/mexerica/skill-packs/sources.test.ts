import { describe, expect, test } from 'bun:test'

import { parseGithubSource } from '@/lib/agent/skill-store/github/source'

import { isExecutableFile } from './executables'
import { SKILL_PACK_SOURCES, skillPackSource } from './sources'

const text = (value: string) => new TextEncoder().encode(value)

describe('skill pack sources', () => {
  test('every source is a github.com repository with a unique id and a size limit', () => {
    const ids = SKILL_PACK_SOURCES.map((source) => source.id)

    expect(new Set(ids).size).toBe(ids.length)
    for (const source of SKILL_PACK_SOURCES) {
      expect(source.host).toBe('github.com')
      expect(source.id).toMatch(/^[a-z0-9][a-z0-9-]{0,62}$/)
      expect(parseGithubSource(`${source.owner}/${source.repo}`).owner).toBe(source.owner)
      expect(source.homepage.startsWith(`https://github.com/${source.owner}/${source.repo}`)).toBe(
        true,
      )
      expect(source.maxBytes).toBeGreaterThan(0)
      expect(source.license.marker.length).toBeGreaterThan(0)
    }
  })

  test('the list carries mattpocock/skills and Leonxlnx/cinetic', () => {
    expect(SKILL_PACK_SOURCES.map((s) => `${s.owner}/${s.repo}`)).toEqual([
      'mattpocock/skills',
      'Leonxlnx/cinetic',
    ])
  })

  test('Cinetic is checked against its MIT license and fits its size limit', () => {
    const cinetic = skillPackSource('cinetic')

    expect(cinetic.license).toEqual({
      spdx: 'MIT',
      marker: 'Permission is hereby granted, free of charge',
    })
    expect(cinetic.maxBytes).toBeGreaterThan(5_281_344)
    expect(cinetic.maxBytes).toBeLessThanOrEqual(25_000_000)
  })
})

describe('executable files', () => {
  test('scripts and binaries are flagged by name or first bytes', () => {
    expect(isExecutableFile('scripts/run.sh', text('echo'))).toBe(true)
    expect(isExecutableFile('tool.PY', text('print'))).toBe(true)
    expect(isExecutableFile('helper', text('#!/bin/sh\n'))).toBe(true)
    expect(isExecutableFile('bin/tool', new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 1]))).toBe(true)
    expect(isExecutableFile('SKILL.md', text('---'))).toBe(false)
    expect(isExecutableFile('template.txt', text('hello'))).toBe(false)
  })
})
