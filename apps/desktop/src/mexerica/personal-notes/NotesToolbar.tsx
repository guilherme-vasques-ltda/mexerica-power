// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  Archive,
  BarChart3,
  LayoutGrid,
  List,
  Mic,
  NotebookPen,
  PenLine,
  Search,
} from 'lucide-react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { t } from '../../i18n'
import { canRecordLocalMeeting, useLocalMeetingPhase } from '../meetings/localMeetingHooks'

export function NotesToolbar({
  teamName,
  offline,
  extras,
  archived,
  toggleArchive,
  grid,
  toggleLayout,
  insights,
  toggleInsights,
  recording,
  toggleRecording,
  search,
  onSearch,
  onCreate,
}: {
  teamName?: string
  offline: boolean
  extras: boolean
  archived: boolean
  toggleArchive: () => void
  grid: boolean
  toggleLayout?: () => void
  insights: boolean
  toggleInsights: () => void
  recording: boolean
  toggleRecording: () => void
  search: string
  onSearch: (value: string) => void
  onCreate: () => void
}) {
  const phase = useLocalMeetingPhase()

  return (
    <>
      <header className="notes-toolbar">
        <div className="personal-area-title min-w-0">
          <h1>{archived ? t('Archived notes') : t('Notes')}</h1>
          <p>{teamName ? t('Private · {team}', { team: teamName }) : t('Private in this team')}</p>
        </div>
        <InputGroup className="notes-search flex h-10 items-center gap-2 rounded-[10px] px-3">
          <Search className="size-4 text-secondary" aria-hidden />
          <InputGroupInput
            className="text-[14px] placeholder:text-tertiary"
            type="search"
            aria-label={t('Search notes')}
            placeholder={t('Search title and text')}
            value={search}
            onChange={(event) => onSearch(event.target.value)}
          />
        </InputGroup>
        <div className="flex items-center justify-end gap-1">
          {extras && (
            <IconButton
              label={archived ? t('Back to notes') : t('Archived notes')}
              icon={archived ? <NotebookPen aria-hidden /> : <Archive aria-hidden />}
              aria-pressed={archived}
              size="lg"
              onClick={toggleArchive}
            />
          )}
          <IconButton
            label={t('Summary')}
            icon={<BarChart3 aria-hidden />}
            aria-pressed={insights}
            size="lg"
            onClick={toggleInsights}
          />
          {toggleLayout && (
            <IconButton
              label={grid ? t('Show as list') : t('Show as cards')}
              icon={grid ? <List aria-hidden /> : <LayoutGrid aria-hidden />}
              size="lg"
              onClick={toggleLayout}
            />
          )}
        </div>
      </header>
      {offline && (
        <p role="status" className="text-[13px] text-secondary">
          {t('No connection. Your changes stay here and saving waits until it is back.')}
        </p>
      )}
      <div className="notes-capture">
        <Button variant="ghost" className="notes-start" disabled={offline} onClick={onCreate}>
          <PenLine className="size-4" aria-hidden />
          {t('New note')}
        </Button>
        {canRecordLocalMeeting() && (
          <Button
            size="sm"
            variant="ghost"
            aria-expanded={recording}
            disabled={offline || phase !== 'idle'}
            onClick={toggleRecording}
          >
            <Mic className="size-4" aria-hidden />
            {t('Record meeting')}
          </Button>
        )}
      </div>
    </>
  )
}
