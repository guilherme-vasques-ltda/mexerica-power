// The Control tower column of Berga's new screen, with made-up work:
// ?scene=common|waiting|empty|many, ?theme=light|dark, ?locale=pt-BR|ur.
// The chat beside it: ?scene=chat|card|collapsed|team.
// The chat's menus: ?scene=header-menu|plus-menu|ai-menu.
// The whole window: ?scene=three|forty, with &collapsed or &screen=off.
import '@fontsource-variable/nunito'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
const locale = params.get('locale') ?? 'pt-BR'

localStorage.clear()
localStorage.setItem('nuphos.locale', locale)
localStorage.setItem('mexerica.bergaVisualGuide.v1:me:team', 'done')
localStorage.setItem('atlas.theme', theme)
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.toggle('light', theme === 'light')
document.documentElement.dir = locale === 'ur' ? 'rtl' : 'ltr'

const { scene } = await import('./samples')
const name = params.get('scene') ?? 'common'
const data = scene(name)

const whole = ['three', 'forty'].includes(name)
const side = whole ? (await import('./side-samples')).SIDES[name as 'three' | 'forty'] : undefined
const menus = whole || ['header-menu', 'plus-menu', 'ai-menu'].includes(name)
const menuSamples = menus ? await import('./menu-samples') : undefined
const berga = { berga: 1, requestPause: 1, ...(menus && { council: 1 }) }
const council = (action: string) => (action === 'settings' ? { enabled: true } : { requests: [] })

const answers: Record<string, unknown> = {
  apiUrlSync: () => 'https://example.invalid',
  mexericaBerga: (_team: string, op: { kind: string; command?: { action: string } }) =>
    Promise.resolve({
      ok: true,
      value:
        op.kind === 'capabilities'
          ? berga
          : op.kind === 'council'
            ? council(op.command!.action)
            : data.tower,
    }),
  ...(menuSamples && {
    mexericaProjects: (_team: string, op: { kind: string }) =>
      Promise.resolve({
        ok: true,
        value:
          op.kind === 'list'
            ? { projects: side?.projects ?? [] }
            : { projects: 1, projectDecisions: 1, ...(side && { projectsArea: 1 }) },
      }),
    mexericaChatSummaryAvailable: () => Promise.resolve(true),
    mexericaPrivateCapabilities: () => Promise.resolve({ privateRooms: true }),
    mexericaReturnReminder: () => Promise.resolve(null),
    agentGetSessionConfig: () => Promise.resolve(menuSamples.sessionConfig),
    boxListDevices: () => Promise.resolve(menuSamples.devices),
    piConnections: () => Promise.resolve({ runtimeId: null, connections: [] }),
    mexericaConnectAiLinks: () => Promise.resolve([]),
  }),
  ...(side && {
    localDiagnosticsGetState: () => Promise.reject(new Error('not here')),
    mexericaHome: (_team: string, op: { kind: string }) =>
      Promise.resolve({
        ok: true,
        value:
          op.kind === 'capabilities'
            ? { botSections: 1 }
            : { revision: 1, sections: side.folders, updatedAt: null },
      }),
    mexericaDrive: () => Promise.resolve({ ok: true, value: { available: true } }),
    mexericaPersonalInboxList: () => Promise.resolve(null),
    mexericaMail: () => Promise.resolve({ mail: {}, accounts: [], items: [] }),
    mexericaPersonalTasks: () =>
      Promise.resolve({ ok: true, value: { personalTasks: true, version: 1 } }),
    mexericaPersonalPeople: () =>
      Promise.resolve({ ok: true, value: { personalPeople: true, version: 1 } }),
    mexericaPersonalNotes: () =>
      Promise.resolve({ ok: true, value: { personalNotes: true, version: 1 } }),
  }),
  agentListConversations: () =>
    Promise.resolve({
      conversations: side?.conversations ?? data.asked,
      hasMore: false,
      nextCursor: null,
    }),
}

// Every other call, at any depth, answers with nothing; a listener gets its unsubscribe.
const silent = (name: string): unknown =>
  new Proxy(
    () =>
      name.startsWith('on') || name === 'subscribe'
        ? () => {}
        : Promise.resolve(
            Object.assign([], {
              groups: [],
              conversations: [],
              tabs: [],
              mail: {},
              agents: {},
              stt: [],
              tts: [],
            }),
          ),
    {
      get: (_target, key: string) => (key === 'then' ? undefined : silent(key)),
    },
  )

window.api = new Proxy(answers, {
  get: (known, name: string) => known[name] ?? silent(name),
}) as unknown as typeof window.api

await import('../../src/index.css')
await (whole
  ? import('./whole')
  : menus
    ? import('./menus')
    : ['chat', 'card', 'collapsed', 'team'].includes(name)
      ? import('./chat')
      : import('./preview'))
