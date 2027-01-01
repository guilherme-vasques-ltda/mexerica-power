// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { trustedAvatarURL } from '../../lib/avatarUrl'
import { LegalConsentAccountCard } from '../../mexerica/legal-consent/LegalConsentAccountCard'
import { ReviewNotice } from '../../mexerica/pages/ReviewNotice'

import { AvatarPicker } from './AvatarPicker'
import { Field, SectionHeader } from './shared'
import { inputClasses } from './styles'

import type { UserInfo } from '../../types'
import type { FormEvent } from 'react'

export function ProfileSection({
  user,
  onSignOut,
  onUserUpdated,
}: {
  user: UserInfo
  onSignOut: () => void
  onUserUpdated: (user: UserInfo) => void
}) {
  const [name, setName] = useState(user.name)
  const [username, setUsername] = useState(user.username)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const dirty = name.trim() !== user.name || username.trim() !== user.username
  const validUsername = /^[a-zA-Z0-9_-]{1,40}$/.test(username.trim())
  const canSave = dirty && validUsername && name.trim().length > 0 && name.trim().length <= 100

  async function save(event: FormEvent) {
    event.preventDefault()
    if (saving || !canSave) return
    setSaving(true)
    setSaved(false)
    try {
      const next = await api.authUpdateProfile({
        name: name.trim(),
        username: username.trim(),
        avatarURL: user.avatarURL ?? '',
      })

      onUserUpdated(next)
      setName(next.name)
      setUsername(next.username)
      setSaved(true)
    } catch (err) {
      toast.apiError(t('Could not save profile'), err, {
        fallback: t('Check your connection and try again.'),
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <SectionHeader
        title={t('Account')}
        description={t('Your account, shared across every team you belong to.')}
      />
      <form onSubmit={(event) => void save(event)} className="space-y-5">
        <AvatarPicker
          src={trustedAvatarURL(user.avatarURL)}
          name={name || username}
          canRemovePending={user.review?.status === 'pending'}
          onUpload={async (image) => onUserUpdated(await api.authUploadAvatar(image))}
          onRemove={async () => onUserUpdated(await api.authRemoveAvatar())}
        />
        {user.reviewsProfilePhotos && (
          <p className="text-[12.5px] text-secondary">
            {t('Profile photos are reviewed before others can see them.')}
          </p>
        )}
        <ReviewNotice review={user.review} />
        <fieldset disabled={saving} className="space-y-4">
          <Field label={t('Name|person')}>
            <input
              className={inputClasses}
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={100}
              autoComplete="name"
            />
          </Field>
          <Field
            label={t('Username')}
            hint={t('Use 1–40 letters (A–Z), numbers, underscores or hyphens, like ana_silva.')}
          >
            <input
              className={inputClasses}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              aria-invalid={!validUsername}
              autoComplete="username"
            />
          </Field>
          <Field label={t('Email')} hint={t('Your sign-in email cannot be changed here.')}>
            <input className={inputClasses} value={user.email} readOnly />
          </Field>
        </fieldset>
        {saved && !dirty && (
          <p role="status" className="text-sm text-secondary">
            {t('Profile saved.')}
          </p>
        )}
        <Button type="submit" size="sm" disabled={saving || !canSave}>
          {saving ? t('Saving…') : t('Save changes')}
        </Button>
      </form>
      <LegalConsentAccountCard />
      <div className="mt-6 flex items-center justify-between rounded-lg border border-line-control/70 bg-surface px-4 py-3.5">
        <div className="text-[13px] text-secondary">{t('Log out of Nuphos on this computer.')}</div>
        <Button type="button" size="sm" variant="secondary" onClick={onSignOut} disabled={saving}>
          {t('Log out')}
        </Button>
      </div>
    </div>
  )
}
