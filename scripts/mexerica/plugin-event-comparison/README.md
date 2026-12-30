# Google event comparison pilot

Run the comparison and tests from the repository root.

```sh
node scripts/mexerica/plugin-event-comparison/run.mjs
node --test scripts/mexerica/plugin-event-comparison/pilot.test.mjs
```

The command reads synthetic Gmail and Calendar responses and synthetic Composio receipts. It has no credentials, network requests, job registration, or path that starts an Agent. The report pairs events by account, subscription or calendar, event type, and provider object ID. It shows the difference between receipt times, records present in one source only, and repeated deliveries. Calendar updates with the same ID are paired by receipt time because the projected Composio event has no shared source revision.

Gmail keeps the history cursor as a string. It follows all pages and prepares the next cursor and notices in a single result, so a failed page leaves the preceding state available for retry. The pilot uses one cursor per mailbox and keys notices by account, message and subscription. For an expired cursor, it captures a new history fence before scanning the mailbox and drains changes from that fence after the scan. The first scan is silent. A recovery scan uses message IDs and the previous observation time to find messages that are still available, and reports older unknown messages separately. A full scan cannot establish whether a message arrived and disappeared during the gap. Gmail search expressions and sender filters are outside this pilot.

Calendar follows all pages until the final sync token and silently establishes the first snapshot. Incremental cancellation tombstones remove pending reminders. Moving an occurrence changes its reminder time. Expired sync tokens trigger a full snapshot and reconciliation against the previous state. The synthetic source models expanded Calendar instances, and starting-soon notices apply to timed occurrences. The clock emits a reminder once while the occurrence is still in the future.

The pilot does not prove real account parity, live receipt times, durable cursor storage, Google quotas, or production recovery after process termination. A live comparison needs a test account, a persisted cursor and notice log, an approved read-only ingestion path, and a capture window long enough to measure drift and omissions. Existing trigger activation is independent of this command.

[Google Gmail sync](https://developers.google.com/workspace/gmail/api/guides/sync) · [Google Calendar sync](https://developers.google.com/workspace/calendar/api/guides/sync) · [Power Composio events](../../../apps/backend/src/lib/composio-triggers.ts)
