# VAULT evolve: roadmap

Branch `evolve/foundation`. Started 22 Dec 2026 from `a5d0a3e`. Nothing merges to `main` without Jake's yes.

**Where this ends:** Jake says "vault it" on his phone, the task is on his board, his own words are never overwritten, and the board is on his account, not in one browser.

| Phase | What Jake gets | Plan | Needs from Jake |
| --- | --- | --- | --- |
| 1. Trust | Rows that never swap identity, undo that survives a second tab, blue that marks and doesn't flood, capture with no folder, a phone page that isn't broken | `2026-12-22-evolve-1-trust.md` | a look at the branch preview |
| 2. One app | The old board gone, agent reports in the new inbox, one set of verbs, one short law | `2026-12-22-evolve-2-one-app.md` | yes to merge |
| 3. The connector | "vault it" from anywhere, the board online with history, "while you were out" | `2026-12-22-evolve-3-connector.md` | a passphrase, a yes to go live |
| 4. The look | Lanes that use the room, headings that stay, the card said once, pictures per project | `2026-12-22-evolve-4-look.md` | approve the mocks |

Order: 1 → 2 → 3. Phase 4 is mocked alongside and built once approved; its lane work must land before the phone app.

## Decided (Jake, 22 Dec)

1. The old board goes, once agent reports show in the new home. Tag `classic-last` first.
2. Online board: one private file on Vercel with dated copies beside it. No database.
3. Claude's mark is a blue `←` on an ink row. Blue marks; it never paints.
4. Claude never changes a field Jake filled. It adds and fills blanks; a change waits in `inbox/` for `y` or `n`.
5. The look goes to pictures per project with light by the hour. Three projects first.
6. The repo goes private, and every fixture is invented.
7. Phase 1 comes before the connector.

Standing from 13 Dec: **agreed in chat is the yes.** Work Jake and a Claude settle in conversation lands in that project's folder. Only what Claude turns up unprompted waits in `inbox/`.

## Rulings made while planning

- **Unfiled tasks go to a real folder, `unsorted/`, not `inbox/`.** A real row keeps its lane, date, next step and card, and `m` files it. `inbox/` stays for things waiting on a yes. Cost if wrong: one string and one function.
- **A lane move Jake asked for is not "changing his field".** Marking something done in chat is the point of the connector. It is logged in the trail and named in the receipt.
- **Batch actions on 200 rows get their own speed budget** (median 100 ms). Single keys keep 50 ms. GitHub's runner has been red on this since 11 Dec; the work is made faster first, then the budget is set.

## How it is built

Opus 5.6 agents, one per task, each in its own worktree with its own files. A second agent reviews every task against the plan. The full suites run at every join. Rulings and results go in `docs/HANDOFF.md`.
