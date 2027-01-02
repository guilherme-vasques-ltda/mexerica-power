# Pending orders interaction rehearsal (MEP-2952)

Run `node --test scripts/mexerica/orders-rehearsal.test.mjs`. To try the two controls, serve only this directory locally with `python3 -m http.server --bind 127.0.0.1 --directory scripts/mexerica 27552` and visit http://127.0.0.1:27552/orders-rehearsal.html. This is a synthetic exercise outside the product. It has no real account or plugin access.

From the same initial list, show overdue orders, then orders due today. Repeat in the other view. Revoke access and refresh. Record actions, elapsed time from seeing the task until the right list is visible, errors and whether old results disappear. Alternate presentation order between participants.

| Task                            | Card                           | Private view                     |
| ------------------------------- | ------------------------------ | -------------------------------- |
| Pick a common filter by pointer | One button                     | Open selector and pick one entry |
| Repeat the same query           | Same button                    | Refresh                          |
| Return to all                   | Not offered by the two buttons | Select All                       |

A local Chromium rehearsal returned B then A in both, with no mismatches. Revocation hid both lists. One automated run took 57 and 30 ms for button clicks and 8 and 4 ms for programmatic selection. Selection bypasses the popup, so these are harness timings only. Human completion time has not been measured.

Keep the card for the two common questions. Consider a separate view only if people repeatedly need more filters or the unfiltered list. A future real view must bind a specific private version to an approved read through the existing plugin mediator. Recheck the grant and current identity at the host before and after every read. Never embed credentials or inherited access in a shared page. Any future write would return to the app for a separate, single-use confirmation of destination and contents. The simulated grant here is a test fixture, not a permission boundary.
