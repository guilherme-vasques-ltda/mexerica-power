// What the connect page says under each field (MEP-1270): where the person finds each value in
// their service's panel, and what is wrong with a value before the server tests the bucket.
import { locale, t } from '../../i18n'

import { serviceGuide } from './connect'

import type { ConnectField, ServiceId } from './connect'

export type ServiceHelp = {
  /** Who the service suits, in one line. */
  blurb: string
  /** The three things to do in the service's panel before coming back here. */
  steps: [string, string, string]
  bucket: string
  place: string
  keys: string
  note?: string
}

const HELP: Record<ServiceId, () => ServiceHelp> = {
  r2: () => ({
    blurb: t('No fee when your files are downloaded. Good for many files that are opened often.'),
    steps: [
      t('Create a bucket in R2.'),
      t('Create an API key that can only read and write that bucket.'),
      t('Paste its name, its address and the two keys below.'),
    ],
    bucket: t("In the Cloudflare dashboard, open R2 Object Storage and copy the bucket's name."),
    place: t(
      'In R2, open the bucket and then Settings. Copy the S3 API address without the bucket name at the end. It looks like https://<account-id>.r2.cloudflarestorage.com.',
    ),
    keys: t(
      'In R2, open Manage API tokens and create a token with Object Read & Write for this bucket only. Copy the Access Key ID and the Secret Access Key. The secret is shown only once.',
    ),
  }),
  aws: () => ({
    blurb: t('The most used. Good if your company already uses Amazon.'),
    steps: [
      t('Create a bucket in S3.'),
      t('In IAM, create a user for that bucket only, with an access key.'),
      t('Paste its name, its region and the two keys below.'),
    ],
    bucket: t("In the AWS console, open S3 and copy the bucket's name."),
    place: t('Shown next to the bucket in the S3 list, like us-east-1 or sa-east-1 (São Paulo).'),
    keys: t(
      'In IAM, create a user that can only read, write and delete objects in this bucket. Under Security credentials, create an access key and copy both values. The secret is shown only once.',
    ),
  }),
  b2: () => ({
    blurb: t('Low price per GB. Good for backups and large files.'),
    steps: [
      t('Create a private bucket in B2.'),
      t('Create an application key for that bucket only.'),
      t('Paste its name, its address and the two keys below.'),
    ],
    bucket: t("In Backblaze, open B2 Cloud Storage, then Buckets, and copy the bucket's name."),
    place: t(
      "On the bucket's card, copy the Endpoint and put https:// in front. It looks like https://s3.us-west-004.backblazeb2.com.",
    ),
    keys: t(
      'In Application Keys, add a new key with Read and Write access to this bucket only. The keyID is the access key ID and the applicationKey is the secret. The secret is shown only once.',
    ),
  }),
  bunny: () => ({
    blurb: t('Simple and cheap, with servers around the world.'),
    steps: [
      t('Create a storage zone with S3 turned on.'),
      t('In the zone, open Access to see its password.'),
      t('Paste the zone name, its address and the password below.'),
    ],
    bucket: t(
      "Your storage zone's name. The zone must have been created with S3 compatibility turned on.",
    ),
    place: t(
      "https:// plus your zone's region code plus -s3.storage.bunnycdn.com, like https://de-s3.storage.bunnycdn.com. Codes: de Frankfurt, ny New York, uk London, sg Singapore, se Stockholm, la Los Angeles, jh Johannesburg, syd Sydney.",
    ),
    keys: t(
      "In the zone, open Access (FTP & API access). The access key ID is the zone's name and the secret is the zone's Password.",
    ),
    note: t(
      'Bunny still lists its S3 access as a preview. Keep a copy of important files elsewhere.',
    ),
  }),
  mamute: () => ({
    blurb: t('Cheap delivery of files anywhere, on AWS infrastructure.'),
    steps: [
      t('Create a bucket in Mamute Cloud.'),
      t('Create an access key for that bucket.'),
      t('Paste its name, its address and the two keys below.'),
    ],
    bucket: t("In the Mamute Cloud panel, open Object Storage and copy the bucket's name."),
    place: t('The S3 address of your region, like https://s3-us-east-1.mamutecloud.com.'),
    keys: t(
      'In the panel, create an access key for this bucket and copy both values. The secret is shown only once.',
    ),
  }),
}

export const serviceHelp = (id: ServiceId) => HELP[id]()

const GUIDE_PAGES: Record<ServiceId, string> = {
  r2: 'r2',
  aws: 'aws-s3',
  b2: 'backblaze-b2',
  bunny: 'bunny',
  mamute: 'mamute',
}

/** The step-by-step guide on docs.mexerica.app: Portuguese for a Portuguese app, English otherwise. */
export const guideUrl = (id: ServiceId, language: string = locale) =>
  `https://docs.mexerica.app/${language.startsWith('pt') ? 'pt-br' : 'en'}/storage/${GUIDE_PAGES[id]}`

/** The one line that says how to fix a field the app would not send. */
export function problemText(field: ConnectField, service: ServiceId, label: string): string {
  switch (field) {
    case 'bucket':
      return t('Use only lowercase letters, numbers, dots and dashes.')
    case 'region':
      return t('Like {example}.', { example: serviceGuide(service).example })
    case 'endpoint':
      return t('This address does not look like {service}.', { service: label })
    case 'accessKeyId':
      return t('Copy the whole key ID, without spaces.')
    case 'secretAccessKey':
      return t('Copy the whole secret key, without spaces.')
  }
}

/** An example access key per service, for the empty field. */
export const KEY_EXAMPLES: Record<ServiceId, string> = {
  r2: 'a1b2c3…',
  aws: 'AKIA…',
  b2: '004a1b2c…',
  bunny: 'team-files',
  mamute: 'MAMU…',
}
