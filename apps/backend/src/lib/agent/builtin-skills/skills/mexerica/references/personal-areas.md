# Personal Areas: My Tasks, People & Notes

All three areas are **strictly private per person and team**, synced across your devices when online (no offline write queue). Each area can be enabled or hidden in **Plugins** / settings (availability also depends on server flags).

## My Tasks (*Minhas tarefas*)
- Custom lists plus a default **Inbox** list (pressing Enter in quick-add sends items there).
- Views: **Overdue**, **Scheduled**, **Whenever**, **Later**, **Completed**, **Archived**, **Next 7 days**, and **Today's progress**.
- Supports priority, due date/time with time zone, and recurrence (completing a recurring item generates the next one).
- **Limits:** up to **50 lists** and **500 tasks** per person per team.

## People (*Pessoas*)
- Personal contact book separate from team channels: relationship, contact info, notes, important dates, and follow-up routines.
- **Complete details (*Completar dados*):** optional action that checks your own saved Notes for missing contact info (such as an email mentioned in a meeting note), shows the match for your confirmation, and fills **only empty fields** — never overwriting details you already typed.
- **Limits:** up to **500 people**, **20 important dates** per person, and **20 routines** per person.

## Notes (*Notas*)
- Card wall or list view, built-in categories including **Meetings (*Reuniões*)**, colors, pinning, archiving, and search across titles and bodies. Local drafts survive brief disconnects while the tab stays open.
- **Local meeting recording:** inside Notes on Desktop, **Record meeting** captures your microphone directly on your computer (no visible bot in the call, up to 20 minutes) after explicit participant consent, keeps recording across app navigation, transcribes with your configured transcription service when available, and saves the transcript and excerpt as a note under **Meetings** (with recovery actions to retry, copy text, or download audio if saving or transcription fails).
- **Personal Insights:** inside Notes, **Insights** summarizes your active (non-archived) meetings and notes in local time over **7 days**, **30 days**, or **All time** (active days, median duration, weekday distribution once you have at least 5 meetings in the range, and simple local milestone badges).
- **Limits:** up to **1,000 notes**, **100,000 characters** per note, up to **50 search results** (query max 200 chars).
- **Privacy note:** Personal Notes are private to your account and team on the server, **not** end-to-end encrypted with the Vault (unlike **Project private notes ("Only me")**, which are Vault-encrypted with `A256GCM`).

## How Berga and Bots use Personal Areas
- When an area is enabled, Berga and your private Bots have **6 tools** to look up and add entries right away with no approval needed: list/create tasks, find/create people, and find/create notes.
- **Editing or deleting:** agents never edit or delete personal entries; they point you to the area to make changes.
- **Strict privacy gate:** these tools work **only** in your **private 1:1 chat** during a direct turn you sent — never in group chats, external channels (Slack/WhatsApp), scheduled triggers, or automatic wakes. No teammate or other person's Bot can ever read them.
