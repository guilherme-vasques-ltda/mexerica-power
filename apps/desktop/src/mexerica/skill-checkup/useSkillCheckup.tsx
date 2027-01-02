// Analyze all on the Skills page: the strip with the button and, after it, what was found in place
// of the list. An old server does not offer it, and the page stays as it was.
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, ScanSearch, X } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ProgressWheel } from '../delegation-card/ProgressWheel'

import { CheckupCounts } from './CheckupCounts'
import { CheckupResults } from './CheckupResults'

import type { SkillScope } from '../../api'
import type { CheckupPage } from './CheckupResults'
import type { ReactNode } from 'react'

export function useSkillCheckup(
  teamId: string,
  scope: SkillScope,
  /** `list` is the loaded list: a new one means that a skill may have been fixed or deleted. */
  { list, ...page }: CheckupPage & { list: unknown },
): { strip: ReactNode; results: ReactNode } {
  const client = useQueryClient()
  const [asked, setAsked] = useState<SkillScope | null>(null)
  const open = asked === scope
  const { data: offered } = useQuery({
    queryKey: ['team', teamId, 'mexerica-skill-checkup-offered'],
    queryFn: () => window.api.mexericaSkillCheckupOffered(teamId),
    retry: false,
  })
  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: ['team', teamId, 'mexerica-skill-checkup', scope],
    queryFn: () => window.api.mexericaSkillCheckup(teamId, scope),
    enabled: open,
    retry: false,
  })

  useEffect(() => {
    void client.invalidateQueries({ queryKey: ['team', teamId, 'mexerica-skill-checkup'] })
  }, [client, teamId, list])

  if (!offered) return { strip: null, results: null }
  const found = open ? data : undefined
  const failed = open && isError && !isFetching
  const waiting =
    open && isFetching
      ? t('Analyzing your skills…')
      : t('See which ones have a problem, look repeated or do not load.')
  const words = failed ? t('Could not analyze the skills. Try again.') : waiting

  return {
    strip: (
      <div className="flex shrink-0 items-center gap-3 border-b border-line-control/60 px-6 py-3">
        <ProgressWheel
          statuses={Array<'done' | 'running' | 'queued'>(8).fill(
            found ? 'done' : open && isFetching ? 'running' : 'queued',
          )}
        />
        <div className="min-w-0 flex-1" aria-live="polite">
          <div className="text-[14px] font-semibold text-main">
            {found
              ? t('Skills analyzed: {count}', { count: String(found.length) })
              : t('Are your skills all right?')}
          </div>
          <div className="mt-1 text-[12.5px] text-secondary">
            {found ? <CheckupCounts skills={found} /> : words}
          </div>
        </div>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={open && isFetching}
          onClick={() => {
            if (open) void refetch()
            else setAsked(scope)
          }}
        >
          {open && isFetching ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={2} />
          ) : (
            <ScanSearch className="h-3.5 w-3.5" strokeWidth={2} />
          )}
          {t('Analyze all')}
        </Button>
        {open && (
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={t('Back to the list')}
            title={t('Back to the list')}
            onClick={() => setAsked(null)}
          >
            <X className="h-3.5 w-3.5" strokeWidth={2} />
          </Button>
        )}
      </div>
    ),
    results: found && (
      <CheckupResults key={scope} teamId={teamId} scope={scope} skills={found} page={page} />
    ),
  }
}
