// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { FrameworkInfo } from '../shared/protocol'

/**
 * Read-only MAIN-world micro-probe injected on annotation pin clicks.
 * Detects React Fiber, Vue, Svelte, Angular, or Web Component ancestry.
 */
export function probeFrameworkAtPoint(x: number, y: number): FrameworkInfo | null {
  function deepElementFromPoint(px: number, py: number): Element | null {
    let el = document.elementFromPoint(px, py)
    let guard = 0

    while (el && el.shadowRoot && guard < 8) {
      const inner = el.shadowRoot.elementFromPoint(px, py)

      if (!inner || inner === el) break
      el = inner
      guard++
    }

    return el
  }

  const target = deepElementFromPoint(x, y)

  if (!target) return null
  const anyEl = target as unknown as Record<string, unknown>

  const reactKey = Object.keys(anyEl).find(
    (k) => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'),
  )

  if (reactKey) {
    let fiber = anyEl[reactKey] as Record<string, unknown> | null
    const names: string[] = []
    let source: { file: string; line?: number; col?: number } | undefined
    let depth = 0

    while (fiber && depth < 40) {
      const type = fiber.type as { displayName?: string; name?: string } | string | undefined

      if (typeof type === 'function' || (typeof type === 'object' && type)) {
        const name = type.displayName || type.name

        if (name && !names.includes(name)) names.push(name)
      }
      if (!source && fiber._debugSource && typeof fiber._debugSource === 'object') {
        const src = fiber._debugSource as {
          fileName?: string
          lineNumber?: number
          columnNumber?: number
        }

        if (typeof src.fileName === 'string') {
          source = {
            file: src.fileName.slice(0, 300),
            ...(typeof src.lineNumber === 'number' ? { line: src.lineNumber } : {}),
            ...(typeof src.columnNumber === 'number' ? { col: src.columnNumber } : {}),
          }
        }
      }
      fiber = (fiber.return as Record<string, unknown> | null) ?? null
      depth++
    }
    if (names.length > 0 || source) {
      return {
        kind: 'react',
        ...(names[0] ? { component: names[0].slice(0, 120) } : {}),
        ...(names.length > 1 ? { ancestors: names.slice(1, 9) } : {}),
        ...(source ? { source } : {}),
      }
    }
  }

  const vueComp = (anyEl.__vueParentComponent ?? anyEl.__vue__) as
    { type?: { name?: string; __name?: string; __file?: string } } | undefined

  if (vueComp?.type) {
    const name = vueComp.type.name || vueComp.type.__name

    return {
      kind: 'vue',
      ...(name ? { component: name.slice(0, 120) } : {}),
      ...(vueComp.type.__file ? { source: { file: vueComp.type.__file.slice(0, 300) } } : {}),
    }
  }

  const svelteMeta = anyEl.__svelte_meta as
    { loc?: { file?: string; line?: number; char?: number } } | undefined

  if (svelteMeta?.loc?.file) {
    return {
      kind: 'svelte',
      source: {
        file: svelteMeta.loc.file.slice(0, 300),
        ...(typeof svelteMeta.loc.line === 'number' ? { line: svelteMeta.loc.line } : {}),
        ...(typeof svelteMeta.loc.char === 'number' ? { col: svelteMeta.loc.char } : {}),
      },
    }
  }

  if (target.tagName.includes('-')) {
    return { kind: 'web-component', component: target.tagName.toLowerCase() }
  }

  return null
}
