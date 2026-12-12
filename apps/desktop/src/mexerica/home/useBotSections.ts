import { useQuery } from '@tanstack/react-query'
import { useCallback } from 'react'

import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { readSections, writeSections } from './client'
import { homeKeys, sectionsQuery, useSectionsEnabled } from './queries'
import { EMPTY_SNAPSHOT } from './sections'
import { createSectionsSync } from './sectionsSync'

import type { BotSectionsEdit } from './sections'
import type { SectionsSync } from './sectionsSync'

const syncs = new Map<string, SectionsSync>()

/** The person's Sessions for one team, kept apart from every other person and team. */
export function sectionsSync(teamId: string, userId: string): SectionsSync {
  const scope = `${userId}\u0000${teamId}`
  const found = syncs.get(scope)

  if (found) return found
  const key = homeKeys.sections(teamId, userId)
  const made = createSectionsSync(
    {
      put: (revision, sections) => writeSections(teamId, revision, sections),
      get: () => readSections(teamId),
    },
    (snapshot) => queryClient.setQueryData(key, snapshot),
    (conflict) =>
      toast.error(
        t('Could not save the Sessions'),
        conflict
          ? t('They changed on another device. The list was refreshed; try again.')
          : t('The list went back to how it was. Try again.'),
      ),
  )

  syncs.set(scope, made)

  return made
}

/** The person's Sessions for this team, and how to change them; nothing when the server has none. */
export function useBotSections(teamId: string) {
  const userId = useCurrentUser()?.id ?? ''
  const enabled = useSectionsEnabled(teamId) && Boolean(userId)
  const query = useQuery(
    { ...sectionsQuery(teamId, userId, sectionsSync(teamId, userId)), enabled },
    queryClient,
  )
  const edit = useCallback(
    (change: BotSectionsEdit) => sectionsSync(teamId, userId).edit(change),
    [teamId, userId],
  )

  return {
    /** Sessions are on and have been read; until then the list is the one without them. */
    ready: enabled && !query.isError && query.data !== undefined,
    sections: query.data?.sections ?? EMPTY_SNAPSHOT.sections,
    edit,
  }
}
