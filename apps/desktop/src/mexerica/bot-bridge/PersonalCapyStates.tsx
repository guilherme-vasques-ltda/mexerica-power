import { parseAtlasError } from '../../api/errors'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ProviderMark } from '../plugins/ProviderMark'
import '../plugins/plugins.css'

import type { useCapyPages } from './personal-capy-queries'
import type { UseQueryResult } from '@tanstack/react-query'

export function CapyMark() {
  return (
    <span className="inline-flex shrink-0 [&_.plugin-provider-mark]:size-6 [&_.plugin-provider-mark]:basis-6 [&_.plugin-provider-mark]:rounded-md">
      <ProviderMark provider="capy" decorative />
    </span>
  )
}

/** The Captain's emoji face; the Capy mark when it has none that can be drawn. */
export function CapyAvatar({ face }: { face?: { emoji: string; background?: string } }) {
  if (!face) return <CapyMark />

  return (
    <span
      aria-hidden
      className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-surface-muted text-[14px] leading-none"
      style={face.background ? { backgroundColor: face.background } : undefined}
    >
      {face.emoji}
    </span>
  )
}

export function QueryState({ query, server = false }: { query: UseQueryResult; server?: boolean }) {
  const code = parseAtlasError(query.error).code
  const denied =
    code === 'agent_unauthorized' || code === 'bridge_session_required' || code === 'unauthorized'

  return (
    <div className="space-y-2 text-[13px] text-secondary">
      <p role="status">
        {query.isError
          ? denied
            ? t('No access')
            : server
              ? t('Could not reach the server. Try again.')
              : t('Could not reach {service}. Try again in a moment.', { service: 'Capy' })
          : t('Loading…')}
      </p>
      {query.isError && (
        <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>
          {t('Try again')}
        </Button>
      )}
    </div>
  )
}

export function PageActions({
  pages,
  next,
}: {
  pages: ReturnType<typeof useCapyPages>
  next: string | null
}) {
  return (
    <div className="flex gap-2">
      {pages.canBack && (
        <Button size="sm" variant="ghost" onClick={pages.back}>
          {t('Back')}
        </Button>
      )}
      {next && pages.canNext(next) && (
        <Button size="sm" variant="secondary" onClick={() => pages.next(next)}>
          {t('Next')}
        </Button>
      )}
    </div>
  )
}
