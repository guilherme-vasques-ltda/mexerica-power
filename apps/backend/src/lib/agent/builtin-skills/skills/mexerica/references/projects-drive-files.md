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
- **Moving files:** migrate existing files to a new storage destination with **Move my files here** (can be stopped midway; old copies are deleted only after explicit confirmation).
- **Quotas & limits:**
  - Max file size: default **100 MiB** (server-configurable 1–5,120 MiB).
  - Trash retention: default **30 days** (1–365 days). Files in Trash still count toward your quota; permanent deletion accepts up to **100 files** per request.
  - Free managed quota: default **1 GiB (1,024 MiB)** per person on operator-managed storage (files stored in your own S3 bucket or on your own computer do not count toward operator quota).
