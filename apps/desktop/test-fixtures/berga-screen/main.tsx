// The Control tower column of Berga's new screen, with made-up work:
// ?scene=common|waiting|empty|many, ?theme=light|dark, ?locale=pt-BR|ur.
import '@fontsource-variable/nunito'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
const locale = params.get('locale') ?? 'pt-BR'

localStorage.clear()
localStorage.setItem('nuphos.locale', locale)
localStorage.setItem('atlas.theme', theme)
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.toggle('light', theme === 'light')
document.documentElement.dir = locale === 'ur' ? 'rtl' : 'ltr'

const { scene } = await import('./samples')
const data = scene(params.get('scene') ?? 'common')

const answers: Record<string, unknown> = {
  mexericaBerga: (_team: string, op: { kind: string }) =>
    Promise.resolve({
      ok: true,
      value: op.kind === 'capabilities' ? { berga: 1, requestPause: 1 } : data.tower,
    }),
  agentListConversations: () =>
    Promise.resolve({ conversations: data.asked, hasMore: false, nextCursor: null }),
}

// Every other call, at any depth, answers with nothing; a listener gets its unsubscribe.
const silent = (name: string): unknown =>
  new Proxy(
    () => (name.startsWith('on') || name === 'subscribe' ? () => {} : Promise.resolve({})),
    {
      get: (_target, key: string) => (key === 'then' ? undefined : silent(key)),
    },
  )

window.api = new Proxy(answers, {
  get: (known, name: string) => known[name] ?? silent(name),
}) as unknown as typeof window.api

await import('../../src/index.css')
await import('./preview')
