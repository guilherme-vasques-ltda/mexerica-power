# Memories & Skills

## Memories (`Settings → Memories`)
Organized into **7 tabs**:
1. **Personal:** private facts and preferences stored only for you in this team.
2. **Team shared:** shared team knowledge visible across the team.
3. **Notebooks:** structured private Bot notebooks or shared channel notebooks (`Note`, `Decision`, `Summary`, `Deadline`, `Responsibility`, `Pending item`). States: `Active`, `Expired`, `Forgotten` (supports Restore or Erase permanently). Channel notebooks let you share with current members and show reader count.
4. **Reviews:** personal cleanup suggestions (`stale`, `duplicate`, `conflict`, `correction`, `recurring`). Nothing changes until you explicitly accept or dismiss each suggestion.
5. **Methods:** reusable personal workflows from Team Playbooks or repeated patterns accepted in Reviews. Requires **3 confirmations on completed private tasks** before approval, after which you can turn a Method into a **Personal Skill** (or revoke it later).
6. **Projects:** project memories synced across devices with explicit owner/reader controls and manual selection of what text goes to the server.
7. **Preferences:**
   - **Pause personal memory:** stops recording, recall, and reviews in this team (also pauses Autopilot operational rule suggestions).
   - **Periodic reviews:** toggles suggestions in the Reviews tab.
   - **Private tasks:** up to **100 blocked sources** and **100 temporary tasks** that neither read nor save memories.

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
- **Security scan (Policy v2):** runs on every uploaded/imported skill (max **1,000 files**, **25 MB total**, **10 MB per file**, **2 s** scan timeout):
  - **Blocked:** embedded secrets, unsafe file paths (`..`, control chars, `.merge-fingerprint`), or instructions to exfiltrate credentials/tokens.
  - **Requires review:** instructions trying to bypass permissions/approvals or remote code execution (`curl | bash`).
  - **Incomplete:** binary/non-UTF-8 files (including PDF/GIF), missing/empty `SKILL.md`, or size/timeout limits.
- **Readiness check (non-blocking warnings):** when a skill passes the security scan, the skill upload and GitHub preview/install APIs and Bot skill create/update tools also return advisory warnings (not yet shown as a card in the Desktop UI) if `SKILL.md` is missing YAML frontmatter (`name` and `description`), its `name` does not match the skill folder, its `description` exceeds **100 characters**, or its body references a `scripts/<file>` helper missing from the skill package. Warnings never block saving, installing, or delivering legacy skills.
