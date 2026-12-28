import { manifestFixture } from '@mexerica/plugin-sdk/testing'
import { describe, expect, test } from 'bun:test'

import { MAIL_ID } from '../../mail/manifest'
import { providers } from '../contract'

import {
  buildRegistry,
  GMAIL_ID,
  officialDescriptors,
  officialRegistry,
  WHATSAPP_ID,
} from './registry'

const byName = (a: string, b: string) => a.localeCompare(b)

describe('official registry', () => {
  test('lists the six delegations, WhatsApp as a channel, Gmail as a connector and E-mail as a page', () => {
    const { entries, rejected } = officialRegistry()

    expect(rejected).toEqual([])
    expect(entries.map((e) => e.id).toSorted(byName)).toEqual(
      [...providers.map((p) => `mexerica.${p}`), WHATSAPP_ID, GMAIL_ID, MAIL_ID].toSorted(byName),
    )
    expect(entries.filter((e) => e.kind.includes('delegation'))).toHaveLength(6)
    expect(entries.find((e) => e.id === WHATSAPP_ID)?.kind).toEqual(['channel'])
    expect(entries.find((e) => e.id === GMAIL_ID)?.kind).toEqual(['connector'])
    expect(entries.find((e) => e.id === MAIL_ID)?.kind).toEqual(['page'])
  })

  test('every official plugin is built-in and carries no secret or host', () => {
    for (const entry of officialRegistry().entries) {
      expect(entry.origin).toBe('builtin')
      expect(entry.secrets).toEqual([])
      expect(entry.http.hosts).toEqual([])
    }
  })

  test('has no duplicate ids', () => {
    const ids = officialDescriptors.map((d) => d.id)

    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('buildRegistry', () => {
  test('a defective item is isolated and the rest survive', () => {
    const good = manifestFixture()
    const { entries, rejected } = buildRegistry([
      { ...good, schemaVersion: 7, id: 'acme.broken' },
      good,
      null,
      'nope',
    ])

    expect(entries.map((e) => e.id)).toEqual(['acme.notes'])
    expect(rejected).toHaveLength(3)
    expect(rejected[0]?.id).toBe('acme.broken')
  })

  test('the first of two equal ids wins and the later one is rejected', () => {
    const first = manifestFixture({ name: 'First' })
    const { entries, rejected } = buildRegistry([first, manifestFixture({ name: 'Second' })])

    expect(entries.map((e) => e.name)).toEqual(['First'])
    expect(rejected).toEqual([{ id: 'acme.notes', issues: ['duplicate id'] }])
  })

  test('a reserved namespace is rejected for an installed plugin', () => {
    const { entries, rejected } = buildRegistry([manifestFixture({ id: 'mexerica.capy' })])

    expect(entries).toEqual([])
    expect(rejected[0]?.issues.join()).toContain('reserved')
  })
})
