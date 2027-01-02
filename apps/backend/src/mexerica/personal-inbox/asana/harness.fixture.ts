// What the Asana tests share: a server with Asana configured, a clock and a made-up Asana.
import { afterAll, beforeEach } from 'bun:test'

import { config } from '@/config'

import { fakeAsana, fakeTask, ME } from './fake-asana.fixture'
import { forgetAll } from './memory'
import { asanaProvider } from './provider'

import type { InboxAccess, InboxDeps } from '../types'

const saved = config.mexericaPersonalInbox

/** The settings of a server whose Asana app is `asana`. */
export const configure = (asana: { clientId?: string; clientSecret?: string }) => {
  config.mexericaPersonalInbox = {
    enabled: true,
    everyone: true,
    teams: [],
    slack: saved.slack,
    asana: { clientId: asana.clientId, clientSecret: asana.clientSecret },
  }
}

export const APP = { clientId: 'cliente', clientSecret: 'segredo-de-teste' }
export const START = Date.parse('2026-12-20T12:00:00.000Z')

export const access = (over: Partial<InboxAccess> = {}): InboxAccess => ({
  accountId: 'conta-1',
  externalUserId: ME,
  workspaceId: '',
  scopes: [],
  accessToken: 'acesso',
  generation: 1,
  ...over,
})

export const titles = (items: { title: string }[]) =>
  items.map(({ title }) => title).toSorted((a, b) => a.localeCompare(b))

let clock = START

/** Both start over before each test. */
export const asana = fakeAsana()
export const deps: InboxDeps = { fetch: asana.fetch, now: () => clock }

export const list = () => asanaProvider.list(access(), deps)

export const pass = (ms: number) => {
  clock += ms
}

/** The next minute's read, as the app asks. */
export const later = () => {
  pass(60_000)

  return list()
}

export function useFakeAsana() {
  afterAll(() => {
    config.mexericaPersonalInbox = saved
  })
  beforeEach(() => {
    configure(APP)
    forgetAll()
    clock = START
    asana.reset()
    asana.tasks.set('1', [fakeTask('11')])
  })
}
