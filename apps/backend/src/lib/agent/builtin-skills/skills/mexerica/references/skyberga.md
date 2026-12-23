# Skyberga (macOS Screen Assistant)

Skyberga is Mexerica's floating screen assistant for **macOS only** (its screen-control component ships inside the app, with telemetry and auto-update off). It is **on** for every account, so the **Open Skyberga** button and its settings are in sight from the start. Being on opens nothing by itself: no session and no microphone starts until you ask, and macOS still asks for its permissions the first time you open it. Turn it off in **Settings → Skyberga** or with its button on the side bar, and it stays off. On Windows and Linux, Settings says that it runs only on the Mac for now.

## macOS Permissions Required
- **Screen Recording:** lets Skyberga see what you point at (requires reopening the app after granting).
- **Accessibility:** needed to click or type in **Background** or **Act** mode.
- **Microphone:** needed for the panel's microphone button and for **Skyberga Live**.
- **Speech Recognition:** needed for **Voice on this Mac**. macOS asks for it the first time you hold the microphone button.

## Three Modes & Controls
With **Allow the modes that act** on (the default), every session starts in **Act**. With it off, sessions start in **Show me** and Skyberga only shows. You can switch modes in the HUD at any time:
1. **Show me (`show`):** reads and draws visual callouts on your screen to guide you where to click — performs **zero** clicks or typing.
2. **Background (`background`):** works inside a target window via Accessibility/process events without hijacking your physical mouse cursor.
3. **Act (`act`):** clicks, types (up to 8,192 chars), scrolls, or navigates an isolated browser.

**No per-action approval:** in Background and Act, Skyberga acts right away. It stops and asks you (approval card with a "Why" line) only at the **fixed lock**, which cannot be turned off: a **password field**, the **Vault** (or a verification / one-time code field), and **payments** (buttons and links that finish a purchase or move money, such as "Buy now", "Place your order" or "Transfer", on any site or app; a closed list of payment and bank sites and apps; and card fields such as card number, CVV or expiry). Live keys, scrolling, opening apps and opening sites never ask: on a locked target they simply stop and tell you that part is yours.
- **Emergency stop:** press **`Esc` twice (`Esc Esc`)** anytime to stop immediately. Moving your physical mouse/keyboard or entering a macOS Secure Input (password) field also pauses Skyberga automatically.

## Asking for Several Things at Once
Type one request in the panel that crosses apps and sites ("fill in the form, tell Ana it is done, write it in my note") and the Bot does all of it, one step after another, without asking at each step.
- **It waits for a slow screen** and tries again once when nothing was sent. If a step still does not work, the Bot reads the window and looks for another way.
- **Pause keeps your place.** Continue goes on from the step that was next.
- **Three seconds before sending or deleting for good.** It goes on by itself unless you press `Esc` or pause. Several sends in one request share one wait. If you ask only to write something, it stays written and is not sent.
- **It never sends twice on a doubt.** When it cannot confirm that something went out, it stops and tells you instead of sending again.
- **Change your mind midway:** stop the Bot, or write to it while it works, and the steps still left are dropped right away. The Bot then reads what you wrote.
- **Scroll until you say so:** "keep scrolling until I say stop" goes on until you pause it, or the page ends.
- A new request takes the place of what was left of the one before.
- The Bot gets the names of the buttons and fields of the window in front, never passwords or what is typed in them. In the panel it still stops at the fixed lock.
- Needs Act or Background, **Open and use apps** on, and an up-to-date Mexerica on the computer.

## Features Inside Skyberga
- **Listen while you point** (on by default; settings already saved with it off keep it off): with the shortcut held, what you say becomes the text of the question, for you to check. It works once the microphone is allowed; pointing never asks for the permission.
- **Point and Ask (`Ctrl+Shift`):** hold shortcut to click UI elements or drag a region (min `16×16` pt), drop up to **5 pins**, inspect crops (60 s TTL in memory), copy answers, or paste into the target (Act mode only, never into protected surfaces).
- **Draw on screen (`ink`, on by default, in Show me and Act):** draws boxes, arrows, highlights, numbered steps, and answer cards directly over the screen (`6 s` default TTL, `15 s` for answers). Strips links/HTML and blocks secret/OTP/password requests.
- **Skyberga Quick (`Settings → Skyberga`):**
  - *Draw on screen* (on by default).
  - *Instant commands* (on by default): closed grammar (`clear`, `pause`, `stop`, `cancel`, `open_url` http/https without credentials, and in Act mode `open_app`, scroll, tabs, zoom, back/forward and find). Find only opens the search bar (⌘F); Skyberga does not type the term for you. Quick never types or pastes. Other commands, including OCR click-by-label, go to the AI model you chose, so they are not handled only on this computer.
  - *Voice on this Mac* (on by default): hold the microphone button in the panel, talk and let go. The Mac itself turns your speech into text and the sound never leaves it. In English and Portuguese, the instant commands above happen right away ("stop", "pause", "open mexerica.app", "scroll down"); anything else becomes text in the box, and you send it. Turned off, the button uses the voice from **Settings → Voice**. If this Mac has no on-device speech for your language, Skyberga says so and sends no audio anywhere: add the language in System Settings › Keyboard › Dictation, or turn this off.
  - *Answer when I say “Skyberga”* (off by default): keeps the microphone open while the panel is open. Say “Skyberga” and then what you want: a command happens right away and anything else is sent to the conversation. You may pause for up to 6 seconds after the name; if no request comes, the panel says so. A request that goes past 15 seconds is not sent: the panel says so and leaves what it heard in the box, for you to check and send. What is said without the name is thrown away on the Mac. Any voice near the Mac counts, even one in a video. The microphone closes when Live starts, the session ends, the screen locks or the Mac sleeps.
  - *Block Live mode* (off by default): disables Skyberga Live (does not affect Voice on this Mac or normal chat dictation).
- **Skyberga Live:** live voice + screen (max 1 fps, 960 px). In one session it listens, sees the screen, talks and, in Act, does things for you:
  - clicks, right-clicks, types and scrolls on a control;
  - presses keys, including Enter, ⌘A, ⌘C, ⌘V, Delete, ⌘W and ⌘Q (never lock screen, log out or force quit, and never on Mexerica itself). It does not type in terminal apps, and in a code editor or another window that may have a terminal inside it leaves Enter to you after pasting or picking an earlier command;
  - scrolls the whole window, opens or switches apps, and opens http/https sites. Opening an app or a site also works with no window open, or with Mexerica in front;
  - works in the person's own browser (Safari, Chrome and other browsers that tell macOS their page address): fills in fields and presses buttons and links in the page in front. It stays out of Mexerica's own pages, banks and payment sites, password managers on the web, browser settings, saved passwords, extension pages and local files, and out of any page whose address the browser does not tell. With **Keep bots out of browsers** turned on, it stays out of the person's browser altogether;
  - points at things with an arrow and a short note such as "click here", in Show me and Act.
  - draws freely over the window while it explains: circles, boxes, lines, arrows, freehand paths and a few words, up to 8 at a time. The drawing fades by itself.
  - The HUD shows **You / Skyberga / Now** lines, for example "Now: Clicking Send". When something fails, Live says it aloud and the Now line shows the reason in plain words.
  - Live follows the window or app you switch to without asking again. While you switch, or when no window it may see is in front, Live keeps listening and the picture waits for the next window; it does not pause.
  - Pausing Skyberga also takes Live off the air, and one **Resume** brings both back, with the microphone and the screen you had on; choose **End Live** first to keep it off. Live reconnects as a new conversation, so tell it again what you were in the middle of. It stays off if you ended it, if it had already stopped for another reason (a cost cap, for example), or if it uses GPT-Live 1.2 through your saved OpenAI connection, which asks for a new click each time.
  - If macOS has not given Mexerica **Screen Recording**, Live pauses with "Screen Recording is off" and an **Open Screen Recording** button. Once you turn Mexerica on there, Live comes back by itself.
  - With voice on, Live stays on **Preparing Live…** until the Mac receives usable microphone audio and the provider connects. The first audio sample is a local check and is not sent. A pause mentions only the media you chose; GPT-Live 1.2 does not send the screen.
  - For a **microphone permission** pause, check System Settings › Privacy & Security › Microphone. If the **microphone is not available**, check System Settings › Sound › Input and select a working microphone. If **audio failed on this Mac**, try again or quit and reopen Mexerica if it persists. These are not provider disconnections. Nothing is sent while paused. Click **Continue Live** or **End Live**; it does not resume on its own after an audio problem.
  - Seeing the screen needs only the computer's **Screen** switch. Acting in Act also needs **Open and use apps** on in Computer settings; with it off, Live still sees and talks, and says that acting needs that switch.
  - Providers (4, with no silent fallback):
    - `gemini_live` (voice, or voice + screen — Cloud or BYOK)
    - `openai_realtime` (voice, or voice + screen — Cloud or BYOK)
    - `gemini_duplex` (natural conversation beta, **BYOK only**, charges even in silence)
    - **GPT-Live 1.2** (your own OpenAI account, voice only). On supported Macs and servers, choose your saved OpenAI connection from **Settings → Voice** instead of entering a local key. The two options are separate. The app never reads the key from a different installation or automatically switches to another account.
      - Check the payer and approve each call. OpenAI bills the account linked to your selected key. The server authorizes the session without sending that key to your Mac. Microphone audio and spoken replies travel directly between your Mac and OpenAI. This does not grant access to the screen, files, or Bot tools.
      - To stop, end Live in the app. The app renews authorization every 5 seconds and stops audio if it cannot renew within 15 seconds. Removing the connection on another device is not an instant remote hang-up. Sleep ends the call; returning requires a new confirmation. Each call lasts at most 5 minutes.
      - This option is off by default. When enabled, it respects your monthly Voice limit before starting a call. The estimate counts time confirmed at check-ins and when you end the call. It can miss the last interval if contact is lost. Check OpenAI for the actual charge.
      - If the saved connection is unavailable, check that you are signed into the right account and server, that the OpenAI connection is valid in **Voice**, and that the server supports this feature. A local key remains a separate choice.
  - Price: Mexerica is not selling Live minutes yet, so never quote a price for Cloud. With your own key (BYOK), the provider bills you at its own rates: see Google's Gemini API pricing (ai.google.dev/gemini-api/docs/pricing) and OpenAI's API pricing (openai.com/api/pricing).
  - Spend cap: default **$1.00** (min $0.10, max $20.00, warning at **80%**).
  - For Gemini Live Duplex, the estimate counts billed audio and screen time (including silence), plus background reasoning. The elapsed time on screen is not the provider's billed time. Live can stop early to leave room for usage not yet reported (the notice says **close to the cost cap** and shows the estimate; raise the cap in Settings › Skyberga to go on), or pause if usage updates stop arriving (the notice says the provider **stopped reporting usage**; this is not a dropped connection, and **Continue Live** starts a fresh, metered stream). The cap is an estimate, not a guarantee of the final bill.
- **Floating HUD (`Ctrl+Shift+Space`):** sits in the bottom-right corner (`setContentProtection(true)`), auto-closes after **12 s** idle. The session closes after **30 min** without use; while you use it, it stays open.
- **Every step is checked:** after each click, key, scroll or opening, Skyberga looks at the screen again. It says a step worked only when it saw something change (**Checked: …**). When it saw nothing change, it says **I could not confirm the result** and asks you to check; it never repeats on its own a step that may already have worked. Typing counts as done only when the field itself shows it. A change in the window is a sign that the step landed, not a promise that the whole task is right.
- **When a step fails:** the session goes on. The panel says why, and the next request works right away, without starting again.

## Quick decisions (Desktop)
**Settings → Skyberga → Quick decisions** helps Skyberga choose between similar buttons on the screen. You pick one provider and use your own key; nothing is sent until you add that provider's key and turn on **Send screen labels** (switching providers turns it off, so you allow it again for the new one).
- **TypeSafe** (Jev): recommended and chosen by default.
- **Gemini** (Google's Decisions API, Gemini Decision 2). A key from Google's free tier may let Google use the labels to improve its products; the permission asks you to confirm.
- **OpenAI** (OpenAI's Decisions API).
- **OpenRouter**: one key, with only decision models listed (Jev by TypeSafe or Gemini Decision 2). OpenRouter passes the labels to the maker of the chosen model.
- Only common button and menu words from a fixed Mexerica list are sent, with the type of each control and the action requested. Any other text, such as names, numbers and titles, is covered first; never what you typed. Each provider bills you at its own rates.
- The key window says which provider the key is for, links to the page where you create it, tests it and saves it only in the Keychain on this Mac. A saved key shows only its last four characters and can be replaced or removed.
- If the Keychain cannot save a Live key you entered, the window clears the key and tells you to close it. This is not a provider rejection. Do not reset the Mac’s Keychain or keep trying to save the key; if the problem persists, contact support without sharing the key.
- If two controls look the same once names are covered (**Send to Ana Souza** and **Send to Ana Lima**), Skyberga touches neither and asks which one. It also asks when the button chosen does not carry the name you said (**Send to Bruno** with only **Send to Ana Souza** on screen), when the only match would send to a similar name (**Send to Ana** and **Send to Anabela**), and when the button does the opposite (**Save** and **Don't save**) or deletes and you did not say so (**Move** and **Move to trash**). A list item that starts with the name you said, such as a conversation, still opens even if its preview mentions deleting. These checks stay on your computer. A short request still finds a button that does none of this: **File** finds **Open file**. Say the full name on the button. A Bot sees this as `target_changed`: it asks the person which one, and never guesses.
- If the chosen provider fails, Skyberga says so and decides only with what the Mac resolves; it never switches provider on its own.

## Protected Apps & Safety Boundaries
- **Always blocked from reading/acting:** password managers (1Password, Bitwarden, Keychain Access, Passwords, KeePass, LastPass, Dashlane, Proton Pass), System Settings, Privacy & Security, banking apps/sites (Nubank, Itaú, Bradesco, Santander, Chase, HSBC, Revolut, Wise, Inter, Caixa, etc.), Mexerica itself, and terminals (Terminal, iTerm2, Warp, Ghostty, Alacritty, Kitty — Show me only). You can block up to **100 additional `.app`s**.
- **Bots on your own computer:** the same fixed lock (password, verification code and card fields, password apps, Mexerica itself) also guards your Bots when they use this computer's screen and apps. Browsers are no longer off limits to your Bots by default; turn on **Keep bots out of browsers** in the computer's settings ("How free your bots are here") to keep them out. A team computer keeps the stricter mode. See the AI and computers guide.
- **Action security:** blocks destructive commands (`sudo`, `rm`, `dd`, `diskutil`, `chmod`, `git reset|push`, `drop table`). Approval tickets used at the fixed lock are single-use HMAC-SHA-256 with a **20 s** TTL and require a fresh screen snapshot.
