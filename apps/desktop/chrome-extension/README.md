# Mexerica for Chrome

1. In `apps/desktop`, run `pnpm chrome-extension:build`. Packaged Desktop builds include the extension.
2. In Desktop, open **Settings → This computer → Local exec → Chrome profile** and select **Open extension folder**.
3. In the Chrome profile you want to use, open `chrome://extensions`, enable Developer mode, select **Load unpacked**, and choose the extension folder.
4. Open the Mexerica popup and add the exact origins you want to use. Chrome asks for host access at this step.
5. Copy a pairing invitation in Desktop. In the popup, focus **Paste invitation from Desktop** and paste within 60 seconds. Confirm the list of origins in Desktop.

Pairing lasts up to 15 minutes. A conversation's tab control expires after 60 seconds of inactivity. A tab handed to the person for manual interaction stays available for hand-back until the pairing ends. Changing the allowed sites requires a fresh pairing. Stop is available on managed pages and in the popup. Disconnect in Desktop also revokes the pairing. Pages remain open when control ends.

Only tabs created by the extension are available to the agent. Chrome uses the sign-in already present in the selected profile. Exact-origin checks apply to the top document and every ancestor of a frame before the extension can read or interact. The extension releases control after a prohibited top-level navigation. Chrome may load that destination before the extension observes it. Browser default actions that require trusted events can require hand-back. Use the popup to return control after manual interaction.

While the Chrome profile is connected, legacy `local_cua` JavaScript, captures and input are paused. Discovery, the Dock browser and the separately authorized terminal keep their own access controls. Keyboard input by macOS process excludes browsers.

## macOS keyboard

Enable Accessibility from the same Desktop settings section. A keyboard call with a PID defaults to background. The helper validates the process identity and reports whether it posted events. App behavior determines whether those events take effect. When a particular window cannot be verified as the focused window of that process, the call fails closed.

Enabling foreground keyboard input in Desktop permits an explicitly requested fallback until the account session changes or Desktop closes. Foreground activation can be visible. The helper only attempts to restore focus when its own activation is still in effect and the previous app and window can be verified.
