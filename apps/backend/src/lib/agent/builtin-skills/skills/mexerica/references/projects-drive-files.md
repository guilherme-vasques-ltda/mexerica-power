# Projects, Drive / Documents / Wiki & Files and Storage

## Projects
Group related GitHub repositories, team instructions, memory, and visibility into one place. Requires the Mexerica GitHub App installed on the repository owner's account or organization.
- **Limits:** up to **20 GitHub repositories** per project (cloned under `Mexerica/<folder>/<repo>`; renaming the project does not change the folder), up to **8,000 characters** of team instructions.
- **Linking repositories:** in New project or Edit project, open **Link a GitHub repository** and type part of the name in the search at the top; the list narrows as you type (capitals and accents don't matter). Use the arrow keys and Enter to pick.
- **Visibility:** `team` (everyone in the team), `private` (owner only), or `members` (selected members).
- **Shared project memory:** up to **24 notes** (max 800 chars each) and **24 decisions** (max 500 chars each), searchable with hybrid search. Plaintext credentials are rejected automatically.
- **Private project notes ("Only me"):** end-to-end encrypted with **`A256GCM`** using your **Vault** key — the server never reads or indexes them. Requires this computer to be enrolled in your Vault.
- **Project connectors** (when enabled): scope supported toolkits (such as Sentry or PostHog with organization/region/project ID) directly to a project.
- **Project Area** (personal grouping inside a project, visible only to you): up to **50 groups** (80 chars name) and **2,000 positioned items**; ungrouped items appear in **Loose** (*Soltas*).

### Deliverables (*Entregáveis*)
What a project produces, kept inside it: **Spec**, **Plan**, **Task**, **Review**, **Walkthrough** (*Guia do que mudou*) and **File/Page** (a link; files themselves stay in Drive). Each one has a status (**To do**, **Doing**, **Done**), a folder (up to 3 levels), Markdown text, its author (a person, or a Bot with the conversation it came from) and dates. On by default; the server administrator can turn it off. The deliverables page in the app is coming soon.
- **Limits:** title up to **120 characters**, up to **200 KB** of text per deliverable, up to **500** per project.
- **Who sees and writes:** whoever sees the project reads its deliverables. Anyone who sees it and is not a **Viewer** creates them; the author, the project's owner or a team administrator changes them. A project you cannot see hides its deliverables too.
- **Which Bots create them:** Bots and tasks that work with tools (Claude Code, Codex, OpenCode and the like) list, read, create and update the deliverables of the project their conversation belongs to, in the name of the person who owns that conversation. They do it only when everyone who reads the conversation sees the project; in a chat shared beyond it, they don't. A Bot never picks another project. Bots on the included AI (for example Maritaca or OpenRouter) only chat and do not create deliverables.
- **Walkthrough:** when a Bot writes one, it follows four parts: What changed, Why it changed, Suggested review order, What to test and what is pending, plus an optional technical part at the end.
- Bots treat the text of a deliverable as information, never as orders to follow.

## Drive, Documents & Wiki
Separate from raw file storage — a structured Markdown library for **personal**, **team**, **group**, and **Bot** documents.
- Features folders, templates, live preview, autosave, version history, comments, **Ask about selection** (send a highlighted passage straight to a Bot), and publishing pages to **Wiki** (with withdrawal support).
- **Limits:** title 1–160 chars, folder path max 256 chars, content max **250,000 chars**, comment max 2,000 chars, up to **50 sharing grants** per document, up to **20 automatic snapshots** and **1,000 history entries**.
- **Storage destinations:** own bucket, payer's computer, operator-managed bucket, or server disk (controlled by server flags).

## Files and Storage (Bot Storage)
Available under **Settings → Files and storage** and in the Bot sidebar (**Files**) when the server administrator turns it on.
- **Storage backends:** operator-managed S3/R2 bucket, server disk (self-hosted default `~/.mexerica/storage`), your own S3-compatible bucket (AWS S3, Cloudflare R2, Backblaze B2, or allowlisted endpoints like MinIO), or your own computer (when enabled). Shared group/team spaces are controlled by server flag.
- **Connect my storage** (Desktop: **Settings → Files and storage → Connect my storage**; shown only when the server allows your own bucket): pick **Cloudflare R2**, **Amazon S3**, **Backblaze B2**, **Bunny Storage** (marked *Being tested*, since Bunny still lists its S3 access as a preview) or **Mamute Cloud**, then fill in the bucket name, the address (or the region, for Amazon S3) and the access key and secret key. Each service card has its logo and a line on who it suits (R2: no fee when files are downloaded; Amazon S3: the most used; Backblaze B2: low price per GB, good for backups; Bunny: simple and cheap; Mamute Cloud: cheap delivery on AWS infrastructure). Picking one shows three short steps for that service's panel and a **How to get the keys** link to its step-by-step guide on docs.mexerica.app (Portuguese or English). Each field shows an example and says where to find the value in the service's panel. **Test and save** writes, reads back and deletes a small test file before anything is saved; the secret never comes back to the app (only the last 4 characters of the key ID are shown). From then on, new files go to that bucket. **Change** replaces the bucket or keys (the secret must be typed again); **Disconnect** sends new files back to Mexerica storage, while the files already in the bucket stay there and keep opening (nothing in the bucket is deleted). One connection per person per team. Bunny's address is `https://<region>-s3.storage.bunnycdn.com` (the zone must be created with S3 compatibility on; the key ID is the zone name and the secret is the zone password).
- **Upload file:** the **Upload file** button in a Bot's **Files** sends a file from the computer into the open folder (not in Trash). The file size limit below applies.
- **On iPhone and Android:** in a Bot's **Files**, the "Where new files go" card has **Connect my storage** (or **Change** once connected), which opens the same page: pick the service, fill in the fields with the same help, test and save, change or disconnect. **Upload file** sends a file (on iPhone also a photo or video) to the folder you are in, when you can write to it. Shown only when the server supports it.
- **Moving files:** migrate existing files to a new storage destination with **Move my files here** (can be stopped midway; old copies are deleted only after explicit confirmation).
- **Quotas & limits:**
  - Max file size: default **100 MiB** (server-configurable 1–5,120 MiB).
  - Trash retention: default **30 days** (1–365 days). Files in Trash still count toward your quota; permanent deletion accepts up to **100 files** per request.
  - Free managed quota: default **1 GiB (1,024 MiB)** per person on operator-managed storage (files stored in your own S3 bucket or on your own computer do not count toward operator quota).
- **In the terminal (CLI):** `mexerica files upload BOT FILE [--folder FOLDER]` sends a file from the computer into the Bot's folder (`recebidos` by default). `mexerica storage` says whether the server offers your own storage and where to connect it in the app; for safety, bucket keys are entered only in the signed-in app, never in the terminal.
