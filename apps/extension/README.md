# Mexerica for Chrome (`apps/extension`)

Chrome Manifest V3 extension ready for unpacked development and Chrome Web Store submission.

## Features

1. **Side Panel per tab (`chrome.sidePanel`)**:
   - Connects directly to Mexerica Cloud or any self-hosted Mexerica server (email OTP, password + 2FA, or session token).
   - Switch workspaces and conversations, stream replies in real time, attach files/images (including paste), and record voice transcribed by the backend.
   - **Use this page**: attaches the current tab's URL, title, selected text, and readable content (never reads form input values).
   - **Save to Notes**: keeps the tab's title and link in the private **Links** category for the selected account and workspace. Saving again finds the same note. Open **Notes → Links** in the Desktop app to revisit the address or draft a summary request with Berga for a public HTTPS page. Turn off **Save to Notes** in the extension settings to hide the button.
2. **Visual Annotation Mode (`#1..#10`)**:
   - Click elements directly on any webpage to drop numbered Mexerica pins, write inline notes, inspect React/Vue/Svelte component ancestry (read-only), and attach a composited JPEG screenshot + structured metadata to chat.
3. **Browser Control via CDP (`chrome.debugger`) + Background Tabs**:
   - Lets Mexerica see the screen (`capture`), inspect interactive elements (`look`), perform real clicks/typing/navigation (`act`), and read DevTools console & network logs (`devtools`, with credentials redacted).
   - **Background tab separation**: opens background work in color-coded Chrome Tab Groups or a dedicated unfocused Mexerica window without stealing focus.
   - **Safety first**: top-layer notch (`popover="manual"` + closed Shadow DOM) with `isTrusted` Approve/Decline/Stop/Continue buttons, automatic blocking & handoff on password/card/OTP fields, and instant debugger detachment whenever the Side Panel closes.

## Build & Test

```bash
cd apps/extension
bun run typecheck
bun run test
bun run build       # Unpacked build in apps/extension/dist/
bun run build:zip   # Chrome Web Store .zip package
```

## Load unpacked in Chrome

1. Run `bun run build` inside `apps/extension`.
2. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select `apps/extension/dist`.

## Chrome Web Store permissions justification

- `sidePanel`: renders the tab-bound Mexerica copilot beside the active website.
- `storage`: stores preferences and authenticated session state in trusted extension contexts (`TRUSTED_CONTEXTS`) and managed background tab metadata in `chrome.storage.session`.
- `scripting` and `activeTab`: injects on-demand page capture, visual annotation pins (`#1..#10`), read-only framework probes, and top-layer approval/handoff overlays only when invoked.
- `tabs` and `tabGroups`: reads active tab metadata and isolates background browsing into color-coded tab groups or a dedicated unfocused window.
- `debugger`: enables real-browser CDP inspection, DevTools console/network logs (with secret redaction), and user-approved interactions; detached automatically whenever the Side Panel closes.
- `identity`: enables one-click Mexerica social sign-in (Google/Apple) via RFC 8252 PKCE `chrome.identity.launchWebAuthFlow`.
- `host_permissions` (`<all_urls>`): enables on-demand visual screen annotation (`tabs.captureVisibleTab` from a Side Panel tab without requiring a fresh toolbar-icon click after every navigation), user-triggered page reading/automation across arbitrary sites, dynamic content-script registration on `x.com`/`twitter.com` for configurable `@mexericabot` reply capture (can be toggled off in Settings); the extension never posts on X itself, and after a save the Mexerica server (not the extension) may answer the person's `@mexericabot` reply from the bot account, only when that reply comes from the X account the person linked in Settings (a one-time sign-in to X; no X token is kept), and connections to Mexerica Cloud, self-hosted servers, and presigned attachment storage URLs.
- `optional_permissions` (`notifications`): requested only when the user enables desktop approval notifications in Settings.
- `optional_permissions` (`downloads`): requested only when the user chooses **Use my Chrome**; it tells the Bot the name and folder of a file that a page it controls downloaded. Refusing it keeps everything else working.
