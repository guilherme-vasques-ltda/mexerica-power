# Mexerica for Chrome (`apps/extension`)

Chrome Manifest V3 extension ready for unpacked development and Chrome Web Store submission.

## Features

1. **Side Panel per tab (`chrome.sidePanel`)**:
   - Connects directly to Mexerica Cloud or any self-hosted Mexerica server (email OTP, password + 2FA, or session token).
   - Switch workspaces and conversations, stream replies in real time, attach files/images (including paste), and record voice transcribed by the backend.
   - **Use this page**: attaches the current tab's URL, title, selected text, and readable content (never reads form input values).
2. **Visual Annotation Mode (`#1..#10`)**:
   - Click elements directly on any webpage to drop numbered Mexerica pins, write inline notes, inspect React/Vue/Svelte component ancestry (read-only), and attach a composited JPEG screenshot + structured metadata to chat.
3. **Browser Control via CDP (`chrome.debugger`) + Background Tabs**:
   - Lets Mexerica see the screen (`capture`), inspect interactive elements (`look`), perform real clicks/typing/navigation (`act`), and read DevTools console & network logs (`devtools`, with recognized credentials redacted in addresses, responses, and console).
   - **Background tab separation**: opens background work in color-coded Chrome Tab Groups or a dedicated unfocused Mexerica window without stealing focus.
   - **Take control of one tab**: expand **Chrome tabs** to see all tabs available to the conversation and the last Agent known to be working in each one. Use **Take control** to keep a tab open and stop the extension from reading or acting there. **Return to Agent** restores access within the existing Chrome permissions, from any side panel on the same conversation. Other tabs keep working. The choice survives a service worker restart, an extension update and a Chrome restart.
   - **Safety first**: top-layer notch (`popover="manual"` + closed Shadow DOM) with `isTrusted` Approve/Decline/Stop/Continue buttons, automatic blocking & handoff on password/card/OTP fields, and instant debugger detachment whenever the Side Panel closes.

4. **Models that train on data**:
   - Before a message or a step in Chrome goes out, the Side Panel asks the server which model answers it, and refuses the free models known to use the data to improve or train. The list is `packages/model-policy`, which the server uses too.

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
- `storage`: stores preferences and authenticated session state in trusted extension contexts (`TRUSTED_CONTEXTS`) and managed background tab metadata in `chrome.storage.session`. The address of a page the person took control of stays in `chrome.storage.local`, on this computer only, so it is recognized after Chrome restarts. It goes when they return or close the page or, if the page does not come back after a restart, at the next one; never for private windows. A reply on X that mentions `@mexericabot` waits here until the Side Panel sends it, only for the account signed in; it is deleted on sign-out, on another sign-in and when the option is turned off.
- `scripting` and `activeTab`: injects on-demand page capture, visual annotation pins (`#1..#10`), read-only framework probes, and top-layer approval/handoff overlays only when invoked.
- `tabs` and `tabGroups`: reads active tab metadata and isolates background browsing into color-coded tab groups or a dedicated unfocused window.
- `debugger`: enables real-browser CDP inspection, DevTools console/network logs (with secret redaction), and user-approved interactions; detached automatically whenever the Side Panel closes.
- `identity`: enables one-click Mexerica social sign-in (Google/Apple) via RFC 8252 PKCE `chrome.identity.launchWebAuthFlow`.
- `host_permissions` (`<all_urls>`): enables on-demand visual screen annotation (`tabs.captureVisibleTab` from a Side Panel tab without requiring a fresh toolbar-icon click after every navigation), user-triggered page reading/automation across arbitrary sites, dynamic content-script registration on `x.com`/`twitter.com` for configurable `@mexericabot` reply capture (only while signed in; disclosed on the welcome screen, where it can be turned off, as in Settings); the extension never posts on X itself, and after a save the Mexerica server (not the extension) may answer the person's `@mexericabot` reply from the bot account, only when that reply comes from the X account the person linked in Settings (a one-time sign-in to X; no X token is kept), and connections to Mexerica Cloud, self-hosted servers, and presigned attachment storage URLs.
- `optional_permissions` (`notifications`): requested only when the user enables desktop approval notifications in Settings.
- `optional_permissions` (`downloads`): requested only when the user chooses **Use my Chrome**; it tells the Agent the name and folder of a file that a page it controls downloaded. Refusing it keeps everything else working.
