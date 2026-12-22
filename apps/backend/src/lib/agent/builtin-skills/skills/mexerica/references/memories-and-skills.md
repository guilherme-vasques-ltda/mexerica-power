# Memories & Skills

## Memories and instructions (`Desktop → Settings → Memories and instructions`)
Memories are what Bots remember. Instructions are rules they should follow. The settings are in one place, but memories and instructions keep their own access and controls.

- **Personal → Memories:** private facts and preferences used for you in this team. **Personal instructions** are your own rules for your Bots and tasks in this team. If you use **Sync my setup**, the instructions from `CLAUDE.md` also appear here; a later sync can update them. Account information is still in **Profile**.
- **Personal → Preferences:** **Pause personal memory** stops recording, recall, and reviews in this team (also pauses Autopilot operational rule suggestions). **Periodic reviews** toggles suggestions in **Reviews**. **Private tasks** supports up to **100 blocked sources** and **100 temporary tasks** that neither read nor save memories.
- **Team → Memories:** knowledge visible to the team; who can change a memory depends on their access. Members can read **Team instructions**, but only administrators and editors can change them.
- **Notebooks:** structured private Bot notebooks or shared channel notebooks (`Note`, `Decision`, `Summary`, `Deadline`, `Responsibility`, `Pending item`). States: `Active`, `Expired`, `Forgotten` (supports Restore or Erase permanently). Channel notebooks let you share with current members and show reader count.
- **Reviews:** personal cleanup suggestions (`stale`, `duplicate`, `conflict`, `correction`, `recurring`). Nothing changes until you explicitly accept or dismiss each suggestion.
- **Methods:** reusable personal workflows from Team Playbooks or repeated patterns accepted in Reviews. Requires **3 confirmations on completed private tasks** before approval, after which you can turn a Method into a **Personal Skill** (or revoke it later).
- **Projects:** project memories synced across devices with explicit owner/reader controls and manual selection of what text goes to the server.

In **Personal → Memories** and **Team → Memories**, switch from **Active** to **Removed** to find removed memories in that scope. Older clients may still show separate settings entries.

### Memory governance
On any memory entry you can mark it **Useful** or **Incorrect**, **Correct** its text (up to 2,000 chars — turns off automatic recall for corrected personal memories), set a future **Validity** date, view **Version history**, **Remove** reversibly (with optional reason up to 300 chars), or **Forget permanently** (erases memory + history and blocks automatic re-entry).
- **Default freshness flags:** memories are never deleted automatically, but older records without a manual validity date are flagged as **stale** so you and Bots know to re-verify them first — **facts: 90 days**, **artifacts: 30 days**, **episodes: 14 days**. Pinned profile memories and preference/rule/policy memories never go stale by default.

## Skills (`Settings → Skills`)
Reusable instruction packages that teach Bots how your team works. Skills guide behavior — they never grant extra tools or permissions beyond what a Bot already has.
- **Scopes:** **Team** (shared with everyone; overrides a Personal skill with the same name) and **Personal** (used only in your own turns on your Bots and Tasks). Requires skills storage configured on the server.
- **Ways to add skills:**
  - Ask a Bot (**Create a skill for me**) or upload/edit files in the detail panel.
  - **Import from this computer** (or mirror continuously via **Settings → Sync my setup**).
  - **Install & update from GitHub.**
  - **Link to GitHub** (when enabled, on by default): links a skill to a GitHub repo/branch/folder, tracks commits, lets you pick **Tell me and wait for my review** or **Do not check**, review changed/executable files, skip a version, or unlink.
  - **Skill packs** (when enabled on the server): official curated packs downloaded from reviewed GitHub commits (up to **50 skills** per install/update; locally edited skills are never overwritten). Current packs:
    - **Matt Pocock skills** (MIT): engineering and productivity skills for coding agents.
    - **Cinetic** (MIT, by Leonxlnx): motion design for launch films, product demos and explainer videos rendered from code. Pick **cinetic-studio** for new films; it needs Python 3.10+ with NumPy (the Bot installs NumPy in the film's own Python environment) and FFmpeg with ffprobe. On a server or self-hosted Bot computer, FFmpeg installs by itself the first time the Bot runs it (about 430 MB, needs network access). On a Mac, Windows or Linux computer running Mexerica Desktop, install FFmpeg there first (for example `brew install ffmpeg` on a Mac). The older **cinetic** skill renders with Remotion and Node 22+; Remotion has its own license, paid for companies with more than 3 people.
  - **Discover skills** (on by default): search the public `skills.sh` catalog through your server, preview files, and install from the author's GitHub after confirming a safety checkbox (nothing executes during install).
- **Approval of team skills** (on by default; the server admin can turn it off): the **Approval** button on the Team skills toolbar opens a page where an administrator picks what happens when anyone, or a Bot, adds a new team skill or changes one that exists:
  - **Allow** (default, as before): new skills and changes work right away.
  - **Ask for approval:** a new skill is saved but waits on that page, with a count on the button. It does not run and Bots do not see it until an administrator approves it. A member's change to an existing skill (from the app, a Bot or a GitHub update) becomes a **new version** that waits the same way, marked "New version waiting" in the list: the approved version keeps running, and Bots keep getting it, until an administrator approves the new one. The administrator sees who added or changed it (or that a Bot did), its files, and for a new version which files it adds, changes or removes, one at a time ("1 of N"), and picks **Approve** or **Decline**. Declining a new skill removes it; declining a new version discards only the new version. If the skill changes while it is being reviewed, it must be reviewed again.
  - **Block:** no one can add a new team skill (from the app, a Bot, GitHub, Discover, packs or moving a personal skill to the team), and only an administrator can change skills that already exist.
  - Under **Ask for approval** and **Block**, only an administrator can delete a team skill or one of its files; a member, a Bot or a scheduled task cannot. A new skill still waiting for approval can still be deleted.
  - An administrator's own changes in the app go straight in under every setting. Only an administrator in the app changes the setting or decides; members see the page read-only, and a Bot never approves. A change or deletion made by a Bot, a task or a CLI login counts as a member's, even when it belongs to an administrator. Personal skills are not affected. Older apps follow the setting too, since the server enforces it. A new skill waiting for approval is left out of the team export.
- **Security scan (Policy v2):** runs on every uploaded/imported skill (max **1,000 files**, **25 MB total**, **10 MB per file**, **2 s** scan timeout):
  - **Blocked:** embedded secrets, unsafe file paths (`..`, control chars, `.merge-fingerprint`), or instructions to exfiltrate credentials/tokens.
  - **Requires review:** instructions trying to bypass permissions/approvals or remote code execution (`curl | bash`).
  - **Incomplete:** binary/non-UTF-8 files (including PDF/GIF), missing/empty `SKILL.md`, or size/timeout limits.
- **Readiness check (non-blocking warnings):** when a skill passes the security scan, the skill upload and GitHub preview/install APIs and Bot skill create/update tools also return advisory warnings (not yet shown as a card in the Desktop UI) if `SKILL.md` is missing YAML frontmatter (`name` and `description`), its `name` does not match the skill folder, its `description` exceeds **100 characters**, or its body references a `scripts/<file>` helper missing from the skill package. Warnings never block saving, installing, or delivering legacy skills.

## Connections and skills per Bot
The owner of a Bot can decide how the Bot sees each thing it may already use: connected tool servers, Mexerica Plugins connections, connected accounts such as Titanos, and team skills. Built-in skills are not in the list. Open the Bot's settings and look for **Connections and skills** (it only appears when the server offers it, and only for the Bot's owner):
- **Always** (the default, as before): ready every time.
- **On request**: the Bot sees one short line about it and loads it only when needed, by asking for it by name. It shows from the Bot's next message in that chat, stays for that chat only, and the Bot can drop it again (it stops working right away and leaves the Bot's instructions from its next message). A pack loaded in a message only works from the next message.
- **Off**: hidden from the Bot. The Bot cannot load it either.
Servers and connections that are Off, or On request and not loaded, are also refused if the Bot tries to use them. **Team skills are different:** On request and Off only stop offering the skill to the Bot, from its next message; they do not block the skill's files, so do not use them to keep a skill's content secret from a Bot.
When someone else talks to the Bot in its own shared conversation, the owner's connections are not named in the short list. In a group chat the Bot works on its owner's behalf, so an On request connection can be named and loaded there; one that is Off is still refused.
A Mexerica Plugins connection carried over from an older setup is not in the list and keeps working as before.
Choosing a state never gives the Bot new access: it can only narrow what it already has. Approvals and permissions stay exactly the same (a tool that asks for approval still asks). Another chat or another Bot does not inherit what was loaded, and if the Bot loses access to something, it is removed the next time. The short list is kept small (about 40 entries and 4 KB), and with no "On request" items there is no list at all.
