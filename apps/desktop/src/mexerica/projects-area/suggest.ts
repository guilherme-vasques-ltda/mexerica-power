// Berga's suggestion to gather loose tasks (MEP-625), worked out here from the titles of the
// person's own tasks opened in Mexerica. Nothing is sent anywhere, and work brought in from
// another service never takes part.
import type { AreaGroupView, AreaTask } from './model.ts'

export type Suggestion = { name: string; tasks: AreaTask[]; key: string }

const MIN_WORD = 4
const STOP = new Set(
  (
    'para com sem uma umas uns que como mais muito pelo pela pelos pelas este esta isso isto ' +
    'aquele aquela fazer ajustar arrumar corrigir criar melhorar rever revisar testar trocar ' +
    'tela telas tarefa tarefas novo nova novos novas todo toda todos todas ' +
    'with from that this into make update review check test tests task tasks page pages ' +
    'over some more para como hacer revisar nueva nuevo'
  ).split(' '),
)
const fold = (word: string) => word.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

function words(title: string): Map<string, string> {
  const found = new Map<string, string>()

  for (const word of title.split(/[^\p{L}\p{N}]+/u)) {
    const key = fold(word)

    if (key.length >= MIN_WORD && !STOP.has(key) && !found.has(key)) found.set(key, word)
  }

  return found
}

/** The largest set of the person's loose tasks sharing one word, at least two, as a new group. */
export function suggestGroup(
  views: AreaGroupView[],
  dismissed: ReadonlySet<string> = new Set(),
): Suggestion | null {
  const loose = views.find((view) => view.id === null)?.tasks ?? []
  const own = loose.filter((task) => task.source === 'native' && task.own === true && task.title)
  const taken = new Set(views.flatMap((view) => (view.id ? [fold(view.name)] : [])))
  const byWord = new Map<string, { word: string; tasks: AreaTask[] }>()

  for (const task of own)
    for (const [key, word] of words(task.title)) {
      const entry = byWord.get(key) ?? { word, tasks: [] }

      entry.tasks.push(task)
      byWord.set(key, entry)
    }
  const ranked = [...byWord.entries()]
    .filter(([key, entry]) => entry.tasks.length >= 2 && !taken.has(key))
    .map(([, entry]) => ({
      name: entry.word.charAt(0).toLocaleUpperCase() + entry.word.slice(1),
      tasks: entry.tasks,
      key: entry.tasks
        .map((task) => task.ref)
        .sort((a, b) => a.localeCompare(b))
        .join('|'),
    }))
    .filter((suggestion) => !dismissed.has(suggestion.key))
    .sort((a, b) => b.tasks.length - a.tasks.length || b.name.length - a.name.length)

  return ranked[0] ?? null
}

const DISMISSED = 'mexerica.projects.dismissedSuggestions'

/** Suggestions the person turned down stay down on this computer, never asked again. */
export function dismissedSuggestions(): Set<string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(DISMISSED) ?? '[]')

    return new Set(Array.isArray(saved) ? saved.filter((item) => typeof item === 'string') : [])
  } catch {
    return new Set()
  }
}

export function dismissSuggestion(key: string) {
  const next = [...dismissedSuggestions(), key].slice(-100)

  localStorage.setItem(DISMISSED, JSON.stringify(next))
}
