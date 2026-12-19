// Hook + confirmation dialog for People "Complete details": reads up to 5 full note bodies
// for missing contact hints, asks for confirmation, and fills only empty fields.
import { SearchCheck } from 'lucide-react'
import { useState } from 'react'

import {
  extractContactHintFromNotes,
  mergeEmptyPersonFields,
} from '../../../../../packages/personal-areas/src/people-enrich'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { notesCall } from '../personal-notes/client'

import { fieldsOf } from './labels'

import type { PersonFields } from '../../../../../packages/personal-areas/src/people'
import type { PeopleCommand, PeopleScope, Person } from './contract'

type EnrichProposal = { target: Person; fields: PersonFields; contact: string }

export function usePeopleEnrich(
  scope: PeopleScope,
  offline: boolean,
  submit: (command: PeopleCommand) => Promise<boolean>,
) {
  const [enriching, setEnriching] = useState(false)
  const [proposal, setProposal] = useState<EnrichProposal | null>(null)

  async function enrichPerson(target: Person) {
    if (offline || enriching) return
    setEnriching(true)
    try {
      const searchResult = (await notesCall(scope, {
        kind: 'search',
        query: target.name.trim(),
      })) as { notes?: { id?: string; preview?: string }[] }
      const matches = (searchResult?.notes ?? []).slice(0, 5)
      const noteTexts: string[] = []

      for (const match of matches) {
        if (match.id) {
          try {
            const full = (await notesCall(scope, { kind: 'read', id: match.id })) as {
              body?: string
            }

            if (full?.body) {
              noteTexts.push(full.body)
              continue
            }
          } catch {
            // fall back to preview when a single note read fails
          }
        }
        if (match.preview) noteTexts.push(match.preview)
      }
      const contactHint = extractContactHintFromNotes(target.name, noteTexts)
      const merged = mergeEmptyPersonFields(fieldsOf(target), { contact: contactHint })

      if (merged.filledKeys.length === 0 || !contactHint) {
        toast.info(t('Nothing new to complete'), t('Existing details were kept untouched.'))

        return
      }
      setProposal({ target, fields: merged.fields, contact: contactHint })
    } catch {
      toast.info(t('Could not check notes right now'), t('Existing details were kept untouched.'))
    } finally {
      setEnriching(false)
    }
  }

  async function confirmEnrich() {
    if (!proposal) return
    const { target, fields } = proposal

    setProposal(null)
    if (await submit({ kind: 'person.edit', id: target.id, baseRev: target.rev, fields })) {
      toast.success(
        t('Details completed'),
        t('Filled only empty fields without overwriting your data.'),
      )
    }
  }

  const enrichDialog = (
    <ConfirmDialog
      open={proposal !== null}
      title={t('Complete contact detail?')}
      description={
        proposal
          ? t('Found {contact} in your notes for {name}. Save it to the empty Contact field?', {
              contact: proposal.contact,
              name: proposal.target.name,
            })
          : ''
      }
      icon={<SearchCheck className="h-4 w-4" strokeWidth={2} />}
      confirmLabel={t('Save contact')}
      onConfirm={() => void confirmEnrich()}
      onClose={() => setProposal(null)}
    />
  )

  return { enriching, enrichPerson, enrichDialog }
}
