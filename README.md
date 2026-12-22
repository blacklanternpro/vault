# vault

**VAULT** (`VAULT_`) is BAD FORM's list of work: folders, tasks and subtasks that one person and every Claude he works with write to. A mono directory and a board of glass cards show the same rows; one is open, the other tucked beside it. Everything can be done by mouse, by key or by typing a command.

The board lives in your browser and needs no account. A helper on your PC can share it with local agents; a connector for Claude is built and not yet live.

## Run it

```
npm install
npm run dev        # http://localhost:5173
```

The other commands, and where the code is: [`AGENTS.md`](AGENTS.md).

## Your data

Saved in this browser's `localStorage` (`vault:doc`) on every change, with snapshots beside it (the newest 10, then one a day for 14 days, then one a week for 8 weeks). **Export to a file is the real backup**: clearing browser data clears the board. A save that can't be read is set aside, never overwritten. Nothing leaves the browser unless you turn on the PC helper ([`agent/README.md`](agent/README.md)).

## Read more

- [`docs/LAW.md`](docs/LAW.md): the rules
- [`docs/HANDOFF.md`](docs/HANDOFF.md): where things stand
- [`docs/ACTIONS.md`](docs/ACTIONS.md): every action by mouse, key and command
- [`docs/VOICE.md`](docs/VOICE.md): every string
- [`DESIGN.md`](DESIGN.md): colours, type, sizes
- [`PRODUCT.md`](PRODUCT.md): who it is for
- [`THIRD-PARTY.md`](THIRD-PARTY.md): credits
