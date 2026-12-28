// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MongoServerError, ObjectId } from 'mongodb'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { SUPPORTED_LANGUAGES } from '@/mexerica/error-copy'
import { offensiveProfileName, publicationReviewEnabled } from '@/mexerica/publication-review/names'

import { pruneAvatars } from './avatar-upload'
import { hostedAvatarOwner, trustedAvatarURL } from './avatar-url'
import { users, mapUser } from './shared'

export const profileUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    username: z
      .string()
      .trim()
      .min(1)
      .max(40)
      .regex(/^[a-zA-Z0-9_-]+$/, 'Use letters, numbers, underscores or hyphens'),
    avatarURL: z.union([
      z.literal(''),
      z
        .string()
        .max(2048)
        .url()
        .refine(
          (value) => trustedAvatarURL(value) !== undefined,
          'Upload a photo or use a Google profile-image URL',
        ),
    ]),
    // The language the person picked in the app (MEP-402): saved on the
    // account so errors and push follow it on every device. Optional so
    // older clients that never send it keep saving profiles as before.
    language: z.enum(SUPPORTED_LANGUAGES).optional(),
  })
  .strict()

const languageOnly = z.object({ language: z.enum(SUPPORTED_LANGUAGES) }).strict()

export async function updateProfile(userId: string, input: unknown) {
  // A second device may have edited the profile since the language picker opened.
  const preference = languageOnly.safeParse(input)

  if (preference.success) {
    const user = await users().findOneAndUpdate(
      { _id: new ObjectId(userId), deletedAt: { $exists: false } },
      { $set: { language: preference.data.language, updatedAt: new Date() } },
      { returnDocument: 'after' },
    )

    if (!user) throw new AppError(404, 'user_not_found', 'Your account no longer exists')

    return mapUser(user)
  }
  const parsed = profileUpdateSchema.safeParse(input)

  if (!parsed.success)
    throw new AppError(400, 'invalid_profile', parsed.error.issues[0]?.message ?? 'Invalid profile')
  const owner = parsed.data.avatarURL && hostedAvatarOwner(parsed.data.avatarURL)

  if (owner && owner !== userId)
    throw new AppError(400, 'invalid_profile', "Another account's photo can't be used")
  // Only the upload and remove routes publish or unpublish an uploaded photo. A
  // profile save carrying one, such as an older client resending its cached
  // URL, leaves the avatar as stored: republishing an outdated photo here could
  // race the prune that deletes it.
  const { avatarURL, language, ...fields } = parsed.data
  const review = publicationReviewEnabled()

  if (review && (offensiveProfileName(fields.name) || offensiveProfileName(fields.username)))
    throw new AppError(
      400,
      'profile_name_offensive',
      'Choose a name and username without offensive language.',
    )
  const changes = {
    ...(owner || review ? fields : { ...fields, avatarURL }),
    ...(language ? { language } : {}),
  }

  try {
    const user = await users().findOneAndUpdate(
      { _id: new ObjectId(userId), deletedAt: { $exists: false } },
      { $set: { ...changes, profileEdited: true, updatedAt: new Date() } },
      { returnDocument: 'after' },
    )

    if (!user) throw new AppError(404, 'user_not_found', 'Your account no longer exists')
    // A photo this change replaced stops being served, and is deleted once no
    // concurrent upload can still publish it.
    await pruneAvatars(userId)

    return mapUser(user)
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000)
      throw new AppError(409, 'username_taken', 'This username is already in use')
    throw error
  }
}
