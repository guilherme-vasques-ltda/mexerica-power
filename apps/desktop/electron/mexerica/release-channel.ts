// What this build may fetch about its own releases. Updates come from the feed
// named by the `publish` entry in package.json (download.mexerica.app). "What's
// new" comes from the product site, in the app's language when the site has it
// (src/mexerica/product-urls.ts), whatever backend the app talks to.

/** Whether the app checks for, downloads and installs newer versions of itself. */
export const UPDATES_ENABLED = false as boolean

/** Whether the app reads the "What's new" feed. */
export const CHANGELOG_ENABLED = true as boolean
