import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { catalogStartRoute } from './contract'

import type { CatalogCapabilities } from './contract'

const profiles = [
  { id: 'sentry', name: 'Sentry', letter: 'S' },
  { id: 'posthog', name: 'PostHog', letter: 'P' },
  { id: 'brave_search', name: 'Brave Search', letter: 'B' },
  { id: 'context7', name: 'Context7', letter: 'C' },
  { id: 'firecrawl', name: 'Firecrawl', letter: 'F' },
] as const

export const isQueryCatalogCard = (slug: string) => profiles.some(({ id }) => id === slug)

function detail(id: (typeof profiles)[number]['id']) {
  switch (id) {
    case 'sentry':
      return t('Read information from one confirmed Sentry project.')
    case 'posthog':
      return t('Read insights from one confirmed PostHog project.')
    case 'brave_search':
      return t('Search the public web. Does not generate answers or change data.')
    case 'context7':
      return t('Find a library and read its documentation.')
    case 'firecrawl':
      return t('Search the public web or extract one public HTTPS page as Markdown.')
  }
}

const endpoint = {
  context7: 'https://mcp.context7.com/mcp',
  firecrawl: 'https://mcp.firecrawl.dev/v2/mcp',
}

export function CatalogQueryCards({
  caps,
  busy,
  connect,
}: {
  caps: CatalogCapabilities
  busy: boolean
  connect: (toolkit: string) => void
}) {
  const [guide, setGuide] = useState<'context7' | 'firecrawl' | null>(null)

  return (
    <section className="my-4 space-y-3" aria-label={t('Read-only connectors')}>
      <div className="space-y-1">
        <h3 className="text-[13px] font-medium text-main">{t('Read-only connectors')}</h3>
        <p className="text-xs text-secondary">
          {t('No Bot has access by default. Choose a connection and grant access in Bot details.')}
        </p>
      </div>
      <ul className="grid gap-2 sm:grid-cols-2">
        {profiles.map(({ id, name, letter }) => {
          const mcp = id === 'context7' || id === 'firecrawl' ? id : null
          const ready = mcp
            ? caps.mcpQueryProfiles?.includes(mcp)
            : Boolean(catalogStartRoute(id, caps))

          return (
            <li
              key={id}
              className="flex min-h-28 flex-col gap-2 rounded-lg border border-line-control/55 bg-surface p-3"
            >
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-line-control/55 bg-surface-sheet text-xs font-medium text-secondary"
                >
                  {letter}
                </span>
                <h4 className="min-w-0 flex-1 text-[13px] font-medium text-main">{name}</h4>
                <span className="rounded-full border border-line-control/55 px-2 py-0.5 text-[11px] text-secondary">
                  {t('Read only')}
                </span>
              </div>
              <p className="flex-1 text-xs text-secondary">{detail(id)}</p>
              <div className="flex min-h-7 items-center justify-between gap-2">
                <span className="text-[11px] text-tertiary">
                  {ready
                    ? mcp
                      ? t('Setup by an administrator')
                      : t('Available to connect')
                    : t('Not available on this server')}
                </span>
                {ready && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    aria-label={mcp ? t('Set up {name}', { name }) : undefined}
                    onClick={() => (mcp ? setGuide(mcp) : connect(id))}
                  >
                    {mcp ? t('Setup guide') : t('Connect {name}', { name })}
                  </Button>
                )}
              </div>
            </li>
          )
        })}
      </ul>
      {guide && (
        <Modal
          open
          title={t('Set up {name}', { name: guide === 'context7' ? 'Context7' : 'Firecrawl' })}
          onClose={() => setGuide(null)}
        >
          <div className="space-y-3 px-4 py-3 text-[13px] text-main">
            <p>
              {t('A team administrator adds this official endpoint in Settings → MCP servers.')}
            </p>
            <code className="block break-all rounded-md border border-line-control/55 p-2 text-xs">
              {endpoint[guide]}
            </code>
            <p>
              {guide === 'context7'
                ? t('Save the authorization header in MCP settings, not in the catalog.')
                : t('Use the official keyless endpoint without authorization headers.')}
            </p>
            <p>{t('Select the server for the Bot, then grant read access in Bot details.')}</p>
          </div>
        </Modal>
      )}
    </section>
  )
}
