import { z } from 'zod'

import { AppError } from '@/lib/errors'

import type { EncryptedSecret } from '@/lib/byos/secrets'

export const headerValue = z
  .string()
  .min(1)
  .max(4096)
  .regex(/^[^\r\n\0]*$/, 'Invalid header value')

export const uniqueNames = (headers: { name: string }[]) =>
  new Set(headers.map((header) => header.name.toLowerCase())).size === headers.length

/** Encrypts the submitted headers; one without a value keeps its stored one. */
export function sealHeaders(
  stored: { name: string; value: EncryptedSecret }[],
  headers: { name: string; value?: string }[],
  encrypt: (value: string) => EncryptedSecret,
): { name: string; value: EncryptedSecret }[] {
  const previous = new Map(stored.map((header) => [header.name.toLowerCase(), header.value]))

  return headers.map((header) => {
    const value =
      header.value === undefined ? previous.get(header.name.toLowerCase()) : encrypt(header.value)

    if (!value)
      throw new AppError(400, 'header_value_required', `Enter a value for ${header.name}.`)

    return { name: header.name, value }
  })
}
