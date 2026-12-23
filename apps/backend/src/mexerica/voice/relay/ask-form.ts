import { fieldsOf } from './reading'

import type { Known, Said } from './ask'
import type { defaultElicitationStore } from '@/mexerica/mcp-extras/elicitation-store'
import type { SanitizedFormField } from '@/mexerica/mcp-extras/types'

/** A connected service's form, asked one field at a time and sent once all are answered. */

/** One field answered with the person's words, or nothing when they do not say it. */
function filled(field: SanitizedFormField, { verdict, words }: Said) {
  const one = (value: unknown) => (value === undefined ? undefined : { [field.key]: value })

  if (field.type === 'boolean') return one(verdict === 'other' ? undefined : verdict === 'yes')
  const said = words.toLowerCase()

  if (field.type === 'number' || field.type === 'integer') {
    const number = /-?\d+(?:[.,]\d+)?/u.exec(said)?.[0].replace(',', '.')

    return one(number && Number(number))
  }
  const options = 'options' in field ? field.options : undefined

  if (!options) return one(verdict === 'other' ? words : undefined)
  const picked = options.filter(({ label }) => said.includes(label.toLowerCase()))

  if (field.type === 'array')
    return one(picked.length > 0 ? picked.map(({ value }) => value) : undefined)

  return one(picked.length === 1 ? picked[0]?.value : undefined)
}

/** The fields of each open form answered so far: a form is asked one field at a time. */
export type Drafts = Map<string, Record<string, unknown>>

export function form(
  record: Awaited<ReturnType<typeof defaultElicitationStore.listPending>>[number],
  drafts: Drafts,
  send: (id: string, body: object) => Promise<boolean>,
): Known {
  const draft = drafts.get(record._id) ?? {}
  const left = (record.fields ?? []).filter(({ key }) => !(key in draft))
  const [field] = left

  return {
    id: record._id,
    kind: record.mode === 'url' ? 'screen' : field ? 'open' : 'yesno',
    title: [record.serverName, record.message, field?.label].filter(Boolean).join(': '),
    fields: fieldsOf(field?.description, 'details'),
    choices:
      field && 'options' in field ? (field.options ?? []).map(({ label }) => label) : undefined,
    approval: true,
    rev: [record.revision, field?.key],
    reply: async (said) => {
      const { revision } = record

      if (said.verdict === 'no' && (said.refused || field?.type !== 'boolean'))
        return send(record._id, { action: 'decline', revision })
      if (!field)
        return said.verdict === 'yes'
          ? send(record._id, { action: 'accept', revision, content: {} })
          : 'unclear'
      const answered = filled(field, said)

      if (!answered) return 'unclear'
      const content = { ...draft, ...answered }

      if (left.length > 1) {
        drafts.set(record._id, content)

        return true
      }
      drafts.delete(record._id)

      return send(record._id, { action: 'accept', revision, content })
    },
  }
}
