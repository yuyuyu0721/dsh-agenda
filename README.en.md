# dsh-agenda

**The agenda band** — so the agent stops interrupting you over small things.

While working, an agent keeps tripping over small decisions: *"port 3000 okay?"*, or it quietly picks a default — *"I initialised the project under MIT."* Normally it has to stop and ask, and one question breaks the whole rhythm.

`dsh-agenda` parks everything that does **not** block the work into a quiet agenda band under the composer. Let the agent finish first; when you get around to it, expand the band, answer everything in one batch, and the agent reads your answers on its next turn and corrects course.

Chinese documentation: [README.md](README.md)

## What it looks like

- One row under the composer: `🧺 Agenda 2 · Decisions 1 · Questions 1 ⌄`. It **never renders** when the list is empty, and it is a solid card, so it never overlaps the conversation text.
- The sidebar footer carries the same entry (icon + count). Clicking it expands the composer band and refreshes both; both places read the same list. When the sidebar collapses to the narrow rail, the label is dropped and only the icon and count remain.
- Expanded, you get two kinds of small cards:
  - **Decision** — the agent already continued with option A. The options are chips, the default one carries a *default* badge, one click switches to another, or type your own under "Other".
  - **Question** — a single-line input, answer it inline.
- **Submit & wake** delivers every answer as one message, and the session picks up right away. *Skip all* requires a second click on *Confirm skip all* (it reverts after 6 seconds), so a stray click cannot wipe the list. Each card also has its own *Skip* toggle in its top-right corner: skipped cards grey out and cross out, and *Unskip* restores them.
- UI strings follow the DSH language (Chinese / English) and switch live with the interface.

## Delivery semantics

- On submit, if the session's agent is online, `wakeMode: wake` (the default) queues the answers through `followup`; the agent reads them on its next turn.
- `wakeMode: store` switches to `inject`: the answers are queued into the session without waking it, so an idle session is not interrupted. They apply when the agent next runs on its own.
- If the session is not running at all, the answers are written to disk first and delivered automatically the next time that session actually starts — nothing is lost.
- Answered items are kept (30 items / 30 days) for traceability. A session with no agenda activity for 30 days is reclaimed.

## Install

Install the local bundle from the DSH plugin manager:

```
plugin_manager install_bundle target=/path/to/dsh-agenda
```

Or drop the directory into the profile's `node_modules` and `insert` an entry with `id: dsh-agenda` in `cordis.yml`.

## Configuration

| Key | Default | Meaning |
| --- | --- | --- |
| `maxOpen` | `6` | Maximum items parked at once per session (1–12). When full, `park` refuses and asks the agent to fold the item into a normal reply. |
| `wakeMode` | `wake` | `wake`: wake the session on submit. `store`: queue only, apply on the next run. |
| `parkPerTurn` | `2` | Maximum items parked per turn per session (1–6). The budget resets on each `turn/start`. |
| `dataDir` | `~/.dsh/storages/dsh-agenda` | Where the list is stored. One `agenda.json`, partitioned by session, written atomically. |

## Rules the model sees

The plugin tells the model, through the system prompt and the `park` tool description:

1. Nothing in the current step needs an answer → `park` it and keep working. Genuinely blocking questions still go to `ask_user_question`.
2. A reasonable default was applied → park a `decision` with 2–4 options, the applied default first, so it is one click to override.
3. At most `parkPerTurn` items per turn, and close the reply with a one-line note that N items are waiting.

## Privacy and safety

- Data stays on this machine, under the plugin directory in `DSH_HOME`. Nothing goes over the network.
- The HTTP endpoints are registered on the host `webServer` and inherit the host's trust fence. Writes additionally require an `x-dsh-agenda: 1` header, which forces a CORS preflight, so a cross-site page cannot forge a submission; only same-origin pages can call them.

## Development

Host-side behaviour can be verified without starting DSH (store, `park` tool, HTTP routes, offline redelivery, both wake modes):

```
node scripts/smoke.mjs
```

The script asserts 40 checks and exits non-zero on the first mismatch. Client-side rendering can be checked the same way, without a browser:

```
node scripts/ui.mjs
```

## License

MIT
