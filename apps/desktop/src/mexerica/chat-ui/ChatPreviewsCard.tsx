import { useQuery, useQueryClient } from '@tanstack/react-query'

import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import type { AtlasTeam } from '../../types'

const settingsKey = (teamId: string) => ['team', teamId, 'mexerica-chat-previews'] as const

/**
 * Settings → General: the team's switch for link previews in chat (MEP-1100). On by default;
 * only an administrator changes it. Hidden when the server has no previews.
 */
export function ChatPreviewsCard({ team }: { team: AtlasTeam }) {
  const queryClient = useQueryClient()
  const { data } = useQuery({
    queryKey: settingsKey(team.id),
    queryFn: () => window.api.mexericaChatPreviewSettings(team.id),
    retry: false,
  })

  if (!data) return null
  const isAdmin = team.role === 'ADMINISTRATOR'

  const change = (linkPreviews: boolean) =>
    void window.api.mexericaChatSavePreviewSettings(team.id, { linkPreviews }).then(
      (saved) => queryClient.setQueryData(settingsKey(team.id), saved),
      (err: unknown) => toast.apiError(t('Could not change link previews'), err),
    )

  return (
    <div className="mt-10">
      <h2 className="text-[15px] font-semibold text-main">{t('Link previews in chat')}</h2>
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
          onChange={change}
        />
      </div>
      {!isAdmin && (
        <p className="mt-2 text-[12px] text-tertiary">
          {t('Only administrators can change this.')}
        </p>
      )}
    </div>
  )
}
