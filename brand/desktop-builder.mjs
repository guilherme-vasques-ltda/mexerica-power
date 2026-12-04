// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import identity from '../apps/backend/src/mexerica/identity.json' with { type: 'json' }

const publisher = { name: identity.profileName, email: 'support@mexerica.app' }

export default {
  protocols: [{ name: identity.profileName, schemes: [identity.publicScheme] }],
  extraMetadata: {
    name: identity.diskSlug,
    productName: identity.profileName,
    description: `${identity.profileName} desktop app`,
    author: publisher,
    homepage: 'https://mexerica.app',
    license: 'Apache-2.0',
    desktopName: `${identity.diskSlug}.desktop`,
  },
  linux: {
    executableName: identity.diskSlug,
    maintainer: `${publisher.name} <${publisher.email}>`,
    vendor: publisher.name,
    synopsis: `${identity.profileName} desktop app`,
  },
}
