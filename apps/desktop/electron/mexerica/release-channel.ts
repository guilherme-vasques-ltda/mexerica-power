// What this build may fetch about its own releases. Both stay off until this
// product publishes releases of its own: turning one on takes a feed to point at
// (the `publish` entry in package.json for updates, the URLs in
// main/changelog-feed.ts for the changelog), not only this switch.

/** Whether the app checks for, downloads and installs newer versions of itself. */
export const UPDATES_ENABLED = false as boolean

/** Whether the app reads the "What's new" feed. */
export const CHANGELOG_ENABLED = false as boolean
