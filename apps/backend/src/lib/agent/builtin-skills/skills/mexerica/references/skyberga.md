# Skyberga (macOS Screen Assistant)

Skyberga is Mexerica's floating screen assistant for **macOS only** (uses the packaged `cua-driver >= 0.76.0` engine; telemetry and auto-update off). Server flag `MEXERICA_SKYBERGA_ENABLED` is on by default, while each new account starts with Skyberga **off** until you turn it on in **Settings → Skyberga**.

## macOS Permissions Required
- **Screen Recording:** lets Skyberga see what you point at (requires reopening the app after granting).
- **Accessibility:** needed to click or type in **Background** or **Act** mode.
- **Microphone:** needed only for **Skyberga Live** voice sessions.

## Three Modes & Controls
Every session starts safely in **Show me**:
1. **Show me (`show`):** reads and draws visual callouts on your screen to guide you where to click — performs **zero** clicks or typing.
2. **Background (`background`):** works inside a target window via Accessibility/process events without hijacking your physical mouse cursor; still requires explicit mode switch and per-action approval.
3. **Act (`act`):** clicks, types (up to 8,192 chars), scrolls, or navigates an isolated browser — always gated by per-action approval.
- **Emergency stop:** press **`Esc` twice (`Esc Esc`)** anytime to stop immediately. Moving your physical mouse/keyboard or entering a macOS Secure Input (password) field also pauses Skyberga automatically.

## Features Inside Skyberga
- **Point and Ask (`Ctrl+Shift`):** hold shortcut to click UI elements or drag a region (min `16×16` pt), drop up to **5 pins**, inspect crops (60 s TTL in memory), copy answers, or paste into the target (Act mode only, never into protected surfaces).
- **Draw on screen (`ink`, on by default in Show me):** draws boxes, arrows, highlights, numbered steps, and answer cards directly over the screen (`6 s` default TTL, `15 s` for answers). Strips links/HTML and blocks secret/OTP/password requests.
- **Skyberga Quick (`Settings → Skyberga`):**
  - *Draw on screen* (on by default).
  - *Instant commands* (on by default): closed grammar (`clear`, `pause`, `stop`, `cancel`, `open_url` http/https without credentials, `open_app` in Act mode). Scroll, tab hotkeys, find, and OCR click-by-label are not wired in production yet.
  - *Block Live mode* (off by default): disables Skyberga Live (does not affect normal chat dictation).
- **Skyberga Live:** live voice + screen (max 1 fps, 960 px) with 4 providers and no silent fallback:
  - `gemini_live` (~$0.023/min voice, ~$0.038/min voice+screen — Cloud or BYOK)
  - `openai_realtime` (~$0.05/min voice, ~$0.07/min voice+screen — Cloud or BYOK)
  - `gemini_duplex` (natural conversation beta, **BYOK only**, charges even in silence)
  - `openai_live` (**BYOK only**, voice only)
  - Spend cap: default **$1.00** (min $0.10, max $20.00, warning at **80%**).
- **Floating HUD (`Ctrl+Shift+Space`):** sits in the bottom-right corner (`setContentProtection(true)`), auto-closes after **12 s** idle; session TTL **5 min**.

## Protected Apps & Safety Boundaries
- **Always blocked from reading/acting:** password managers (1Password, Bitwarden, Keychain Access, Passwords, KeePass, LastPass, Dashlane, Proton Pass), System Settings, Privacy & Security, banking apps/sites (Nubank, Itaú, Bradesco, Santander, Chase, HSBC, Revolut, Wise, Inter, Caixa, etc.), Mexerica itself, and terminals (Terminal, iTerm2, Warp, Ghostty, Alacritty, Kitty — Show me only). You can block up to **100 additional `.app`s**.
- **Action security:** blocks destructive commands (`sudo`, `rm`, `dd`, `diskutil`, `chmod`, `git reset|push`, `drop table`). Approval tickets are single-use HMAC-SHA-256 with a **20 s** TTL and require a fresh screen snapshot.
