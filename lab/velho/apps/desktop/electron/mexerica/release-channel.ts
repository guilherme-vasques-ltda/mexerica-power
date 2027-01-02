// What this build may fetch about its own releases. Updates come from the feed
// named by the `publish` entry in package.json (download.mexerica.app), whatever
// backend the app talks to. "What's new" is inside the app (src/mexerica/whats-new).

/** Whether the app checks for, downloads and installs newer versions of itself. */
export const UPDATES_ENABLED = true as boolean
