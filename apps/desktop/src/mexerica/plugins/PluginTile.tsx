// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { ReactNode } from 'react'

/** One compact card of the Plugins grid: logo, name, one line, version and its action. */
export function PluginTile({
  logo,
  name,
  description,
  meta,
  action,
  off = false,
  onOpen,
}: {
  logo: ReactNode
  name: string
  description: string
  meta: ReactNode
  action?: ReactNode
  off?: boolean
  onOpen?: () => void
}) {
  const text = (
    <span className="min-w-0">
      <span className="plugin-tile-name">{name}</span>
      <span className="plugin-tile-line" title={description}>
        {description}
      </span>
    </span>
  )

  return (
    <article className="plugin-tile" data-off={off || undefined}>
      {onOpen ? (
        <button type="button" className="plugin-tile-open" onClick={onOpen}>
          {logo}
          {text}
        </button>
      ) : (
        <div className="plugin-tile-open">
          {logo}
          {text}
        </div>
      )}
      <div className="plugin-tile-meta">
        <span className="plugin-tile-version">{meta}</span>
        {action}
      </div>
    </article>
  )
}

export function PluginGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3" aria-label={title}>
      <h2 className="plugin-group-title">{title}</h2>
      <div className="plugin-grid">{children}</div>
    </section>
  )
}
