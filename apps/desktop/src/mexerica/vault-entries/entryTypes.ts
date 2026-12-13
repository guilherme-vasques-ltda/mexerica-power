// The typed Vault entries as the screens show them (MEP-561). The field ids, order, kind and
// visibility mirror electron/mexerica/vault-entries/schema.ts; entryTypes.test.ts keeps them equal.
import { t } from '../../i18n'

import type { EntryType } from './contract'

export type FieldKind = 'text' | 'secret' | 'multiline' | 'origin' | 'date' | 'phone'
export type FieldShown = { id: string; masked: boolean; kind: FieldKind; required: boolean }

const f = (id: string, masked: boolean, kind: FieldKind, required = false): FieldShown => ({
  id,
  masked,
  kind,
  required,
})

export const ENTRY_FIELDS: Record<EntryType, readonly FieldShown[]> = {
  site: [
    f('site', false, 'origin', true),
    f('login', false, 'text', true),
    f('password', true, 'secret', true),
  ],
  api_key: [f('key', true, 'secret', true)],
  login: [f('username', false, 'text', true), f('password', true, 'secret', true)],
  document: [
    f('category', true, 'text'),
    f('number', true, 'text'),
    f('issuer', true, 'text'),
    f('issued', true, 'date'),
    f('expires', true, 'date'),
  ],
  identity: [
    f('fullName', true, 'text', true),
    f('gender', true, 'text'),
    f('birthDate', true, 'date'),
    f('occupation', true, 'text'),
    f('workAddress', true, 'multiline'),
    f('homeAddress', true, 'multiline'),
    f('workPhone', true, 'phone'),
    f('mainPhone', true, 'phone'),
  ],
  note: [f('text', true, 'multiline', true)],
}

/** The types a person creates here. */
export const CREATABLE: EntryType[] = ['site', 'api_key', 'login', 'document', 'identity', 'note']

export function typeLabel(type: EntryType): string {
  switch (type) {
    case 'site':
      return t('Website login')
    case 'api_key':
      return t('API key')
    case 'login':
      return t('Username and password')
    case 'document':
      return t('Document')
    case 'identity':
      return t('Identity')
    case 'note':
      return t('Secure note')
  }
}

export function fieldLabel(id: string): string {
  const labels: Record<string, string> = {
    site: t('Website'),
    login: t('Login'),
    password: t('Password'),
    key: t('Key'),
    username: t('Username'),
    category: t('Category'),
    number: t('Number'),
    issuer: t('Issuer'),
    issued: t('Issue date'),
    expires: t('Expiry date'),
    fullName: t('Full name'),
    gender: t('Gender'),
    birthDate: t('Date of birth'),
    occupation: t('Occupation'),
    workAddress: t('Work address'),
    homeAddress: t('Home address'),
    workPhone: t('Work phone'),
    mainPhone: t('Main phone'),
    text: t('Text'),
    file: t('File'),
    title: t('Title'),
    alias: t('Name for Bots'),
  }

  return labels[id] ?? id
}

export function errorText(code: string): string {
  switch (code) {
    case 'required':
      return t('Required.')
    case 'too_long':
      return t('Too long.')
    case 'invalid_site':
      return t('Use an https:// address, without a user or password in it.')
    case 'invalid_date':
      return t('Use a real date.')
    case 'future_date':
      return t('This date is in the future.')
    case 'before_issued':
      return t('The expiry date is before the issue date.')
    case 'invalid_phone':
      return t('Use a phone number.')
    case 'too_large':
      return t('This entry is too large.')
    case 'invalid_file':
      return t('Choose the file again.')
    default:
      return t('Check this field.')
  }
}
