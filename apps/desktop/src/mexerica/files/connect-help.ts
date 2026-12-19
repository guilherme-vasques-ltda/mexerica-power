// What the connect page says under each field (MEP-1270): where the person finds each value in
// their service's panel, and what is wrong with a value before the server tests the bucket.
import { t } from '../../i18n'

import { serviceGuide } from './connect'

import type { ConnectField, ServiceId } from './connect'

export type ServiceHelp = { bucket: string; place: string; keys: string; note?: string }

const HELP: Record<ServiceId, () => ServiceHelp> = {
  r2: () => ({
    bucket: t("In the Cloudflare dashboard, open R2 Object Storage and copy the bucket's name."),
    place: t(
      'In R2, open the bucket and then Settings. Copy the S3 API address without the bucket name at the end. It looks like https://<account-id>.r2.cloudflarestorage.com.',
    ),
    keys: t(
      'In R2, open Manage API tokens and create a token with Object Read & Write for this bucket only. Copy the Access Key ID and the Secret Access Key. The secret is shown only once.',
    ),
  }),
  aws: () => ({
    bucket: t("In the AWS console, open S3 and copy the bucket's name."),
    place: t('Shown next to the bucket in the S3 list, like us-east-1 or sa-east-1 (São Paulo).'),
    keys: t(
      'In IAM, create a user that can only read, write and delete objects in this bucket. Under Security credentials, create an access key and copy both values. The secret is shown only once.',
    ),
  }),
  b2: () => ({
    bucket: t("In Backblaze, open B2 Cloud Storage, then Buckets, and copy the bucket's name."),
    place: t(
      "On the bucket's card, copy the Endpoint and put https:// in front. It looks like https://s3.us-west-004.backblazeb2.com.",
    ),
    keys: t(
      'In Application Keys, add a new key with Read and Write access to this bucket only. The keyID is the access key ID and the applicationKey is the secret. The secret is shown only once.',
    ),
  }),
  bunny: () => ({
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
    bucket: t("In the Mamute Cloud panel, open Object Storage and copy the bucket's name."),
    place: t('The S3 address of your region, like https://s3-us-east-1.mamutecloud.com.'),
    keys: t(
      'In the panel, create an access key for this bucket and copy both values. The secret is shown only once.',
    ),
  }),
}

export const serviceHelp = (id: ServiceId) => HELP[id]()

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
