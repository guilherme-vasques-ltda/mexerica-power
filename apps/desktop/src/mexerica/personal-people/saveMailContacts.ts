// Saves the people the person checked, one by one with the calls the page already makes, and can
// take the whole import back while nothing in it changed.
import { mergeEmptyPersonFields } from '../../../../../packages/personal-areas/src/people-enrich'
import { queryClient } from '../../lib/query/client'

import { newOperation, peopleCall, peopleKeys } from './client'
import { emptyFields, fieldsOf } from './labels'

import type { PeopleCommand, PeopleOperation, PeopleScope, Person } from './contract'

export type MailChoice = { address: string; name: string; into?: Person }
type Undo = PeopleCommand & { kind: 'person.edit' | 'person.delete' }

const commandFor = ({ address, name, into }: MailChoice): PeopleCommand =>
  into
    ? {
        kind: 'person.edit',
        id: into.id,
        baseRev: into.rev,
        fields: mergeEmptyPersonFields(fieldsOf(into), { contact: address }).fields,
      }
    : {
        kind: 'person.create',
        id: crypto.randomUUID(),
        fields: { ...emptyFields(name.trim()), contact: address },
      }

const refresh = (scope: PeopleScope) =>
  queryClient.invalidateQueries({ queryKey: peopleKeys.snapshot(scope) })

export function createMailImport(scope: PeopleScope) {
  /** One request per person: trying again after a lost answer never saves twice. */
  const operations = new Map<string, { asked: string; operation: PeopleOperation }>()
  const undo: Undo[] = []

  function operationFor(choice: MailChoice): PeopleOperation {
    const asked = JSON.stringify([choice.name, choice.into?.id, choice.into?.rev])
    const kept = operations.get(choice.address)

    if (kept?.asked === asked) return kept.operation
    const operation = newOperation(commandFor(choice))

    operations.set(choice.address, { asked, operation })

    return operation
  }

  return {
    /** Stops at the first refusal; `onSaved` tells who is already in. */
    async save(choices: readonly MailChoice[], onSaved: (address: string) => void) {
      try {
        for (const choice of choices) {
          const operation = operationFor(choice)
          const { revision } = (await peopleCall(scope, { kind: 'apply', operation })) as {
            revision: number
          }

          undo.push(
            choice.into
              ? {
                  kind: 'person.edit',
                  id: choice.into.id,
                  baseRev: revision,
                  // The server keeps a field that does not arrive, so an empty one is said.
                  fields: { ...fieldsOf(choice.into), contact: choice.into.contact ?? '' },
                }
              : { kind: 'person.delete', id: operation.id, baseRev: revision },
          )
          onSaved(choice.address)
        }
      } finally {
        await refresh(scope)
      }
    },
    /** How many were left as they are: someone changed them since, or the server did not answer. */
    async undo(): Promise<number> {
      const kept: Undo[] = []

      for (const command of undo.splice(0))
        await peopleCall(scope, { kind: 'apply', operation: newOperation(command) }).catch(() =>
          kept.push(command),
        )
      undo.push(...kept)
      await refresh(scope)

      return kept.length
    },
  }
}
