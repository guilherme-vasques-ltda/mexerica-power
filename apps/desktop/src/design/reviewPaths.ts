// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { simulationHtml } from '../components/agent/artifacts/artifactSandbox.ts'

type Path = { target: string; title: string; label: string }

// The player offers the drawn arrows AND each data-goto inside the frame.
// Use the same inert document and id-before-title resolution for both versions.
export function reviewPaths(
  html: string,
  arrows: Path[],
  destinations: { id: string; title: string }[],
  doc: Document,
): Path[] {
  const paths = [...arrows]
  const template = doc.createElement('template')

  template.innerHTML = simulationHtml(html, doc)
  const ids = new Map(destinations.map((d) => [d.id, d]))
  const titles = new Map([...destinations].reverse().map((d) => [d.title, d]))
  const seen = new Set(paths.map((p) => JSON.stringify([p.target, p.label])))

  for (const el of template.content.querySelectorAll('[data-goto]')) {
    const name = el.getAttribute('data-goto') ?? ''

    if (!name) continue
    const to = ids.get(name) ?? titles.get(name)
    const target = to?.id ?? name
    const label = (el.textContent?.trim() || el.getAttribute('aria-label') || '').slice(0, 200)
    const key = JSON.stringify([target, label])

    if (seen.has(key)) continue
    seen.add(key)
    paths.push({ target, title: to?.title ?? '', label })
  }

  return paths
}
