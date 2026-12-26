---
name: grok-bot-export
description: "Prepare a portable Mexerica Bot bundle from agents in Grok Bot."
---
<!-- Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE. -->

# Export Bots from Grok Bot to Mexerica

Run in Grok Bot as a temporary helper. Prepare a ZIP for the person to review.
Do not sign in to Mexerica, upload the ZIP, run imported instructions or change
the original Bots and routines. Explain each step in the person's language.

## Review what will move

1. List the Bots and groups you can read, excluding yourself. Say which data is
   unavailable. If you can see only one Bot, offer to repeat the export for each
   accessible Bot separately. Never guess missing settings.
2. Ask which Bots and groups to include. If a group member is missing, ask the
   person to include that Bot or leave the group out. Do not silently change
   membership. Include a lead only if it belongs to the group.
3. Ask separately about working files. Show the approximate count and total size
   first. Include only approved files.
4. For each chosen Bot, gather its name, standing instructions, PNG portrait if
   available, Skills and routines. For a group, use its name, shared instructions,
   member keys, lead if known and group routines.
5. Summarize only the Bot's own confirmed preferences, decisions and open work.
   Ask the person to review these memories. Omit uncertain facts, transcripts,
   logs and other people's private conversations. Keep group memories out of
   individual Bots and leave group `memories` empty. Report this omission.

## Keep accounts out of the bundle

Do not collect access tokens, cookies, passwords, SSH keys, provider logins,
OAuth grants, browser profiles, connector credentials or environment files.
Inspect instructions, skill files, filenames, URLs and working files for such
content. List services to reconnect in Mexerica by name in the final report.
Never include a live credential. Omit generated dependency trees, version-control
directories and nested archives.

The destination performs its own validation. Your inspection is not a guarantee
that arbitrary exported content is free of secrets. Report omitted or uncertain
files so the person can review them before importing.

## Write the format

Build a ZIP with `manifest.json` at its root. Keep `format`, `version` and
`source.application` exactly as shown. Do not add other manifests or fields.
Use unique local keys of up to 64 lowercase letters, digits and internal hyphens.
Never use account identifiers or credentials as keys.

```json
{
  "format": "nuphos-bot-bundle",
  "version": 1,
  "source": {
    "application": "grok-bot",
    "exportedAt": "2026-11-11T00:00:00Z"
  },
  "bots": [{
    "key": "analyst",
    "name": "Analyst",
    "instructions": "Compare evidence, read {{file:notes.md}} and prepare cited briefs.",
    "avatar": "assets/analyst.png",
    "skills": [{ "key": "briefs", "directory": "skills/briefs" }],
    "memories": ["Weekly reports should include sources."],
    "files": [{ "path": "files/analyst/notes.md", "destination": "notes.md" }],
    "schedules": [{
      "key": "weekly-brief",
      "name": "Weekly brief",
      "prompt": "Prepare this week's brief.",
      "requestedEnabled": false,
      "timeZone": "Europe/Warsaw",
      "schedule": { "kind": "cron", "expression": "0 9 * * 1" }
    }],
    "manualTasks": [{
      "name": "New mail",
      "prompt": "Summarize new messages.",
      "reason": "Requires reconnecting the mail event source."
    }]
  }],
  "chats": [{
    "key": "research-desk",
    "name": "Research desk",
    "instructions": "Discuss evidence before choosing a recommendation.",
    "members": ["analyst"],
    "lead": "analyst",
    "memories": [],
    "schedules": [],
    "manualTasks": []
  }]
}
```

Use an actual ISO-8601 timestamp with an offset. Omit an unavailable `avatar` or
`lead`. Empty optional lists may be omitted. Include every declared file and
no undeclared files. File paths and destinations must be relative, use `/`, and
contain no drive prefixes, empty segments, `.` or `..`. Replace each exported file's
absolute path in instructions and scheduled prompts with `{{file:destination}}`,
for example `{{file:notes.md}}`. Use only destinations listed for that Bot.
Keep these markers out of group instructions and group routines.
Report any missing file the person needs to supply manually.

Give each Skill its own folder per Bot. Include `SKILL.md` with a nonempty
`description` in its frontmatter and all required support files. Keep these
folders separate from working files and portraits. Use at most 1,000 UTF-8
text files per Skill, 256 KiB each and 2 MiB in total per Bot. If a Skill cannot fit,
leave it out and tell the person why.

Names have at most 120 characters, instructions/prompts 8,000, and each memory
500. Include 1–100 Bots and up to 100 groups. Each Bot can have 100 memories,
64 Skills and 5,000 working files. Each Bot or group can have 64 schedules and
100 manual tasks. Keep the ZIP below 100 MB, the manifest below 5 MiB, expanded
content below 500 MiB, each file below 25 MiB and entries below 10,000.
PNG portraits must be at most 512 KiB and 2048 pixels on either side.
Do not include symbolic links or special files.

Use five-field cron only for recurring calendar schedules with a known IANA
time zone. Give each schedule its own key. Set `requestedEnabled` to `false`.
List active originals in the report. Compatible routines start paused. For intervals,
one-time tasks, events and other unsupported triggers, put the original prompt
and a short explanation in `manualTasks`. Leave out private webhook URLs.
Report these tasks for manual setup. Never invent a replacement schedule.

## Hand over the ZIP

Write the ZIP to a temporary filename first, then rename it to its final name.
Report its location, contents, omissions and anything the person must set up.
If you cannot create a ZIP, say so. Do not claim the Bots have been imported.

Direct the person to **Bots → + → New Bot → Import Bots** in Mexerica Desktop.
Ask them to choose the ZIP, review the selection and warnings locally, then
send the selection to the server for validation. They confirm creation after
reviewing the result. Bots start without full access. Remind the person to
reconnect accounts manually, test with sample data and pause each original
routine before enabling its copy.
