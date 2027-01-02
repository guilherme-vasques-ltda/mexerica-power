import { useQuery, useQueryClient } from '@tanstack/react-query'

import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { LoadFailed } from '../../views/settings/shared'

import type { AtlasTeam } from '../../types'

const settingsKey = (teamId: string) => ['team', teamId, 'mexerica-chat-previews'] as const

/**
 * Settings → General: the team's switches for link previews (MEP-1100), maps (MEP-1101) and the
 * Bots' visuals in chat. On by default; only an administrator changes them. Hidden when the server
 * has no previews; each other switch only when the server has it.
 */
export function ChatPreviewsCard({
  team,
  focusOnOpen = false,
}: {
  team: AtlasTeam
  focusOnOpen?: boolean
}) {
  const queryClient = useQueryClient()
  const { data, isFetching, refetch } = useQuery({
    queryKey: settingsKey(team.id),
    queryFn: () => window.api.mexericaChatPreviewSettings(team.id),
    retry: false,
  })

  if (!data && !focusOnOpen) return null
  const isAdmin = team.role === 'ADMINISTRATOR'

  const change = (
    patch: { linkPreviews: boolean } | { maps: boolean } | { visuals: boolean },
    error: string,
  ) =>
    void window.api.mexericaChatSavePreviewSettings(team.id, patch).then(
      (saved) => queryClient.setQueryData(settingsKey(team.id), saved),
      (err: unknown) => toast.apiError(error, err),
    )

  return (
    <section className="mt-10">
      <h2
        className="scroll-mt-6 text-base font-semibold text-main outline-offset-2 focus-visible:outline focus-visible:outline-1 focus-visible:outline-line-focus"
        ref={focusOnOpen && (data || !isFetching) ? focusHeading : undefined}
        tabIndex={-1}
      >
        {t('In chat')}
      </h2>
      {data ? (
        <div className="mt-4">
          <h3 className="text-[15px] font-semibold text-main">{t('Link previews in chat')}</h3>
          <div className="mt-3 flex items-start justify-between gap-4">
            <p className="text-[13px] text-tertiary">
              {t(
                "To build the preview, the Mexerica server visits the linked site as soon as the Bot's message appears, before anyone clicks. People's devices do not contact the site.",
              )}
            </p>
            <Switch
              checked={data.linkPreviews}
              disabled={!isAdmin}
              label={t('Show link previews')}
              onChange={(linkPreviews) =>
                change({ linkPreviews }, t('Could not change link previews'))
              }
            />
          </div>
          {data.maps !== undefined && (
            <>
              <h3 className="mt-8 text-[15px] font-semibold text-main">{t('Maps in chat')}</h3>
              <div className="mt-3 flex items-start justify-between gap-4">
                <p className="text-[13px] text-tertiary">
                  {t(
                    "To draw the map, the Mexerica server reads map images from OpenStreetMap as soon as the Bot's message appears, before anyone clicks. People's devices only open OpenStreetMap when someone clicks Open in map.",
                  )}
                </p>
                <Switch
                  checked={data.maps}
                  disabled={!isAdmin}
                  label={t('Show maps')}
                  onChange={(maps) => change({ maps }, t('Could not change maps'))}
                />
              </div>
            </>
          )}
          {data.visuals !== undefined && (
            <>
              <h3 className="mt-8 text-[15px] font-semibold text-main">
                {t('Visuals in answers')}
              </h3>
              <div className="mt-3 flex items-start justify-between gap-4">
                <p className="text-[13px] text-tertiary">
                  {t(
                    'When a picture explains an idea better, Bots add a diagram, a simple mockup, a chart or a screenshot to their answer. Image files are saved in the assets folder of the work folder and shown in the chat.',
                  )}
                </p>
                <Switch
                  checked={data.visuals}
                  disabled={!isAdmin}
                  label={t('Show visuals in answers')}
                  onChange={(visuals) => change({ visuals }, t('Could not change visuals'))}
                />
              </div>
            </>
          )}
          {!isAdmin && (
            <p className="mt-2 text-[12px] text-tertiary">
              {t('Only administrators can change this.')}
            </p>
          )}
        </div>
      ) : (
        <div className="mt-3">
          {isFetching ? (
            <p role="status" className="text-sm text-tertiary">
              {t('Loading…')}
            </p>
          ) : (
            <LoadFailed
              message={t('Chat settings are unavailable.')}
              onRetry={() => void refetch()}
            />
          )}
        </div>
      )}
    </section>
  )
}

function focusHeading(heading: HTMLHeadingElement | null) {
  heading?.focus({ preventScroll: true })
  heading?.scrollIntoView({ block: 'start' })
}
