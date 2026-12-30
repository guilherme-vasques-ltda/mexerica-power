import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ListTree } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'

import { SubjectThread } from './SubjectThread'

import type { GroupSubject, GroupSubjectScope } from '../../../shared/mexerica/group-subjects'

type Props = GroupSubjectScope & { userId: string; visible: boolean }

export function GroupSubjectsButton(props: Props) {
  if (!window.api?.listGroupSubjects) return null

  return <GroupSubjects {...props} />
}

function GroupSubjects({ teamId, channelId, userId, visible }: Props) {
  const [open, setOpen] = useState(false)
  const [selected, select] = useState<GroupSubject>()
  const [name, setName] = useState('')
  const [draftId, setDraftId] = useState(() => crypto.randomUUID())
  const client = useQueryClient()
  const queryKey = queryKeys.groupSubjects(teamId, userId, channelId)
  const scope = { teamId, channelId }
  const subjects = useQuery({
    queryKey,
    queryFn: () => window.api.listGroupSubjects(scope),
    enabled: visible,
    refetchInterval: open && visible ? 5_000 : false,
    gcTime: 0,
  })
  const create = useMutation({
    mutationFn: () => window.api.createGroupSubject(scope, { id: draftId, title: name.trim() }),
    onSuccess: (subject) => {
      select(subject)
      setName('')
      setDraftId(crypto.randomUUID())
      void client.invalidateQueries({ queryKey, exact: true })
    },
    onError: (error) =>
      toast.apiError(t('Could not save'), error, {
        fallback: t('Check your connection and try again.'),
      }),
  })

  const close = () => {
    setOpen(false)
    select(undefined)
  }

  if (!visible || subjects.data === null) {
    if (open) close()

    return null
  }
  if (!open && !subjects.data && !subjects.isError) return null
  const title = subjects.isError ? t('Topics') : (selected?.title ?? t('Topics'))

  return (
    <>
      <IconButton label={t('Topics')} icon={<ListTree />} onClick={() => setOpen(true)} />
      {open && (
        <Modal
          open
          onClose={close}
          title={title}
          description={t('Only people participate in these topics.')}
          width={620}
          scrollResetKey={selected?.id}
        >
          <div className="flex flex-col gap-4 p-4">
            <div className="flex flex-wrap gap-2">
              {selected && (
                <Button variant="ghost" onClick={() => select(undefined)}>
                  {t('Topics')}
                </Button>
              )}
              <Button variant="ghost" onClick={close}>
                {t('General')}
              </Button>
            </div>
            {subjects.isPending ? (
              <p role="status">{t('Loading…')}</p>
            ) : subjects.isError || !subjects.data ? (
              <div className="flex items-center justify-between gap-3">
                <p className="text-secondary">{t('Could not load topics')}</p>
                <Button variant="ghost" onClick={() => void subjects.refetch()}>
                  {t('Try again')}
                </Button>
              </div>
            ) : selected ? (
              <SubjectThread
                key={selected.id}
                scope={{ ...scope, subjectId: selected.id }}
                userId={userId}
                canWrite={subjects.data.canWrite}
              />
            ) : (
              <>
                <ul className="flex flex-col gap-1">
                  {subjects.data.subjects.map((subject) => (
                    <li key={subject.id}>
                      <Button
                        variant="ghost"
                        className="max-w-full justify-start"
                        onClick={() => select(subject)}
                      >
                        <bdi className="truncate">{subject.title}</bdi>
                      </Button>
                    </li>
                  ))}
                </ul>
                {subjects.data.canWrite && (
                  <form
                    className="flex flex-wrap items-end gap-2"
                    onSubmit={(event) => {
                      event.preventDefault()
                      if (!create.isPending && name.trim()) create.mutate()
                    }}
                  >
                    <label className="flex min-w-0 grow flex-col gap-1 text-secondary">
                      {t('New topic')}
                      <input
                        dir="auto"
                        className={fieldClass}
                        maxLength={100}
                        value={name}
                        disabled={create.isPending}
                        onChange={(event) => {
                          setName(event.target.value)
                          setDraftId(crypto.randomUUID())
                        }}
                      />
                    </label>
                    <Button type="submit" disabled={create.isPending || !name.trim()}>
                      {t('Create')}
                    </Button>
                  </form>
                )}
              </>
            )}
          </div>
        </Modal>
      )}
    </>
  )
}
