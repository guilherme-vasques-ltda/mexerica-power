// What this build may fetch about its own releases. Updates come from the feed
// named by the `publish` entry in package.json (download.mexerica.app). The
// changelog stays off until this product publishes a "What's new" feed of its
// own: turning it on takes the URLs in main/changelog-feed.ts, not only this switch.

/** Whether the app checks for, downloads and installs newer versions of itself. */
export const UPDATES_ENABLED = true as boolean

/** Whether the app reads the "What's new" feed. */
export const CHANGELOG_ENABLED = false as boolean
