import { beforeEach, describe, expect, test } from 'bun:test'

import {
  clearSkillDescriptionCache,
  readSkillDescriptions,
  skillDescriptionText,
} from './skill-descriptions'

const parse = (md: string) => /description: (.*)/.exec(md)?.[1] ?? null
const md = (description: string) => Buffer.from(`---\nname: x\ndescription: ${description}\n---\n`)

beforeEach(() => clearSkillDescriptionCache())

describe('readSkillDescriptions', () => {
  test('reads each SKILL.md once per ETag', async () => {
    const reads: string[] = []
    const read = async (key: string) => {
      reads.push(key)

      return md(`about ${key}`)
    }
    const refs = [
      { name: 'a', key: 's/skills/a/SKILL.md', etag: 'e1' },
      { name: 'b', key: 's/skills/b/SKILL.md', etag: 'e2' },
    ]

    const first = await readSkillDescriptions(refs, read, parse)
    const second = await readSkillDescriptions(refs, read, parse)

    expect(first.get('a')).toBe('about s/skills/a/SKILL.md')
    expect(second.get('b')).toBe('about s/skills/b/SKILL.md')
    expect(reads).toHaveLength(2)
  })

  test('reads again when the file changes', async () => {
    let body = 'old'
    const read = async () => md(body)
    const ref = { name: 'a', key: 's/skills/a/SKILL.md', etag: 'e1' }

    await readSkillDescriptions([ref], read, parse)
    body = 'new'
    const changed = await readSkillDescriptions([{ ...ref, etag: 'e2' }], read, parse)

    expect(changed.get('a')).toBe('new')
  })

  test('a failed read gives no description and is retried next time', async () => {
    let fail = true
    const read = async () => {
      if (fail) throw new Error('storage down')

      return md('back')
    }
    const ref = { name: 'a', key: 's/skills/a/SKILL.md', etag: 'e1' }

    expect((await readSkillDescriptions([ref], read, parse)).get('a')).toBeNull()
    fail = false
    expect((await readSkillDescriptions([ref], read, parse)).get('a')).toBe('back')
  })

  test('a file without an ETag is never cached', async () => {
    let reads = 0
    const read = async () => {
      reads++

      return md('x')
    }
    const ref = { name: 'a', key: 's/skills/a/SKILL.md', etag: '' }

    await readSkillDescriptions([ref], read, parse)
    await readSkillDescriptions([ref], read, parse)
    expect(reads).toBe(2)
  })

  test('reads several files at the same time, at most 8', async () => {
    let active = 0
    let peak = 0
    const read = async () => {
      active++
      peak = Math.max(peak, active)
      await new Promise((resolve) => setTimeout(resolve, 5))
      active--

      return md('x')
    }
    const refs = Array.from({ length: 20 }, (_, i) => ({
      name: `s${i}`,
      key: `s/skills/s${i}/SKILL.md`,
      etag: `e${i}`,
    }))

    const out = await readSkillDescriptions(refs, read, parse)

    expect(out.size).toBe(20)
    expect(peak).toBe(8)
  })
})

test('descriptions show the brand name, not the upstream product word', () => {
  expect(
    skillDescriptionText('Hetzner Cloud resources with hcloud, using a Nuphos-bound account.'),
  ).toBe('Hetzner Cloud resources with hcloud, using a Mexerica-bound account.')
  expect(skillDescriptionText('Search, report or contribute to the Nuphos knowledge base.')).toBe(
    'Search, report or contribute to the Mexerica knowledge base.',
  )
  expect(skillDescriptionText('Connect apps through Composio.')).toBe(
    'Connect apps through Mexerica Plugins.',
  )
  expect(skillDescriptionText('Run nuphos-api routes')).toBe('Run nuphos-api routes')
  expect(skillDescriptionText(null)).toBeNull()
})
