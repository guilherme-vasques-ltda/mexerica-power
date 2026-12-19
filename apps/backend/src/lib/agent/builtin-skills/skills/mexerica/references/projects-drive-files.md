# Projects, Drive / Documents / Wiki & Files and Storage

## Projects
Group related GitHub repositories, team instructions, memory, and visibility into one place. Requires the Mexerica GitHub App installed on the repository owner's account or organization.
- **Limits:** up to **20 GitHub repositories** per project (cloned under `Mexerica/<folder>/<repo>`; renaming the project does not change the folder), up to **8,000 characters** of team instructions.
- **Visibility:** `team` (everyone in the team), `private` (owner only), or `members` (selected members).
- **Shared project memory:** up to **24 notes** (max 800 chars each) and **24 decisions** (max 500 chars each), searchable with hybrid search. Plaintext credentials are rejected automatically.
- **Private project notes ("Only me"):** end-to-end encrypted with **`A256GCM`** using your **Vault** key — the server never reads or indexes them. Requires this computer to be enrolled in your Vault.
- **Project connectors** (when enabled): scope supported toolkits (such as Sentry or PostHog with organization/region/project ID) directly to a project.
- **Project Area** (personal grouping inside a project, visible only to you): up to **50 groups** (80 chars name) and **2,000 positioned items**; ungrouped items appear in **Loose** (*Soltas*).

## Drive, Documents & Wiki
Separate from raw file storage — a structured Markdown library for **personal**, **team**, **group**, and **Bot** documents.
- Features folders, templates, live preview, autosave, version history, comments, **Ask about selection** (send a highlighted passage straight to a Bot), and publishing pages to **Wiki** (with withdrawal support).
- **Limits:** title 1–160 chars, folder path max 256 chars, content max **250,000 chars**, comment max 2,000 chars, up to **50 sharing grants** per document, up to **20 automatic snapshots** and **1,000 history entries**.
- **Storage destinations:** own bucket, payer's computer, operator-managed bucket, or server disk (controlled by server flags).

## Evidence checks in chat
When the app supports evidence check cards, a Bot can display important claims with confidence badges (**Confirmed**, **In conflict**, **Conditional**, **Refuted**, or **No proof**), linked sources, and a list of points to review.
- Internal sources (Wiki pages, documents, project records, and Notebook notes) must match items actually read during that turn — unverified references are refused before the card is shown. Unverified web sources are marked for review and cannot produce **Confirmed** on their own.
- Expired notes and quoted-only channel notes cannot back a claim by themselves and are flagged under **Points to review**.
- When comparing sources, each claim checks for at least **2 distinct valid sources** and is downgraded when fewer are available.
- The card only renders after the server validates it; older apps and text-only channels automatically receive the server-generated summary in plain Markdown (never a Bot-written fallback).

## Files and Storage (Bot Storage)
Available under **Settings → Files and storage** and in the Bot sidebar (**Files**) when the server administrator turns it on.
- **Storage backends:** operator-managed S3/R2 bucket, server disk (self-hosted default `~/.mexerica/storage`), your own S3-compatible bucket (AWS S3, Cloudflare R2, Backblaze B2, or allowlisted endpoints like MinIO), or your own computer (when enabled). Shared group/team spaces are controlled by server flag.
- **Connect my storage** (Desktop: **Settings → Files and storage → Connect my storage**; shown only when the server allows your own bucket): pick **Cloudflare R2**, **Amazon S3**, **Backblaze B2**, **Bunny Storage** (marked *Being tested*, since Bunny still lists its S3 access as a preview) or **Mamute Cloud**, then fill in the bucket name, the address (or the region, for Amazon S3) and the access key ID and secret. Each field says where to find the value in the service's panel. **Test and save** writes, reads back and deletes a small test file before anything is saved; the secret never comes back to the app (only the last 4 characters of the key ID are shown). From then on, new files go to that bucket. **Change** replaces the bucket or keys (the secret must be typed again); **Disconnect** sends new files back to Mexerica storage, while the files already in the bucket stay there and keep opening (nothing in the bucket is deleted). One connection per person per team. Bunny's address is `https://<region>-s3.storage.bunnycdn.com` (the zone must be created with S3 compatibility on; the key ID is the zone name and the secret is the zone password).
- **Upload file:** the **Upload file** button in a Bot's **Files** sends a file from the computer into the open folder (not in Trash). The file size limit below applies.
- **On iPhone and Android:** in a Bot's **Files**, the "Where new files go" card has **Connect my storage** (or **Change** once connected), which opens the same page: pick the service, fill in the fields with the same help, test and save, change or disconnect. **Upload file** sends a file (on iPhone also a photo or video) to the folder you are in, when you can write to it. Shown only when the server supports it.
- **Moving files:** migrate existing files to a new storage destination with **Move my files here** (can be stopped midway; old copies are deleted only after explicit confirmation).
- **Quotas & limits:**
  - Max file size: default **100 MiB** (server-configurable 1–5,120 MiB).
  - Trash retention: default **30 days** (1–365 days). Files in Trash still count toward your quota; permanent deletion accepts up to **100 files** per request.
  - Free managed quota: default **1 GiB (1,024 MiB)** per person on operator-managed storage (files stored in your own S3 bucket or on your own computer do not count toward operator quota).
- **In the terminal (CLI):** `mexerica files upload BOT FILE [--folder FOLDER]` sends a file from the computer into the Bot's folder (`recebidos` by default). `mexerica storage` says whether the server offers your own storage and where to connect it in the app; for safety, bucket keys are entered only in the signed-in app, never in the terminal.
