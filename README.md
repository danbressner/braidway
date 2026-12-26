<p align="center">
  <img src="assets/braidway-logo.jpeg" alt="Braidway: a river that braids into many channels, with the name set across it" width="720">
</p>

# Braidway

Braidway is a Claude Code plugin that draws a session as a living map in your
browser. The path you took runs left to right up to a NOW line; branches you
rewound away from stay on the map; and the roads still open fan out ahead as
suggestions you can preview, send, or try for real.

**Experimental.** This is a personal project being built in the open. Much of
it has been tested with stand-in data rather than long real sessions, nobody
else has reviewed it, and things will break. Use it at your own risk.

## What it does

- **The map.** Every prompt is a turn on the path. Rewinds become branches, and
  branches left behind are kept, including across the new session files a
  rewind creates. Long plain stretches fold into named chapters.
- **Roads ahead.** After each turn a small model call (Haiku) suggests five
  kinds of next message: go deeper, challenge, step sideways, zoom out, and a
  wildcard. Each shows the message you would send. Press 1 to 5 to load one
  and Enter to send it. "Chart with full context" asks your session's own
  model instead.
- **Preview before you choose.** Tick up to three roads and Claude drafts where
  each would lead, side by side. Nothing is sent. In a git repository you can
  also try roads for real: an agent does each one's work in its own worktree.
- **Work from the map.** Send messages, run slash commands, attach files, stop
  a turn, read replies as they stream, see each turn's file edits as a diff,
  and answer Claude's questions, all from the page.
- **Find your way back.** Pin turns with notes, go back to any turn in a
  click, compare branches side by side, merge a branch you left into where you
  are, and ask for a summary of where the session stands.
- **Steer it.** Say what the session should steer toward. Claude is told it
  with every message you send, the suggested roads are weighed against it, and
  the map says when the conversation has drifted. Turn a road down and similar
  ones stop being offered.
- **Keep roads for later.** Roads you passed over in the last few turns stay
  within reach beside the ones ahead. Star one to hold it there. A road from
  an earlier turn can be sent from where you are now, without rewinding, and
  the map draws an arc from where the idea came from.
- **Pick up where you left off.** Reopen a session after a break and the map
  opens with a short recap and the roads you left open.

## Requirements

- Claude Code, in an interactive session.
- Node.js on your PATH (the map's local bridge runs on it).
- A desktop browser.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install braidway --marketplace danbressner/braidway
```

Or from a shell:

```
claude plugin install braidway --marketplace danbressner/braidway
```

Answer `y` to add the marketplace, then choose a scope. To work on it instead,
clone the repository into `~/.claude/skills/braidway`, where Claude Code loads
it for every session and reloads it as you save.

## Use

| Command | What it does |
| --- | --- |
| `/braidway` | Opens the map in your browser |
| `/braidway auto` | Opens the map whenever a session starts |
| `/braidway manual` | Opens the map only when asked |
| `/braidway off` | Closes the map's bridge for this session |
| `/braidway break 30` | Sets how many minutes away count as a break (45 by default) |
| `/braidway-pane` | Opens the smaller tree view in a terminal pane |

On the map: drag to pan, pinch or use the wheel to zoom, `f` to fit, `n` for
now, `/` to search, arrow keys to walk between turns, `1` to `5` to load a
road, Enter to send, and Esc to close what is open.

## What it changes about Claude

Braidway mostly watches. It changes what Claude does in one case: when you set
something to steer toward, that text is added, unseen, beside every prompt you
send, from the map or the terminal, and Claude is asked to work toward it.
Clear it and nothing is added.

## What it does with your data

- It reads the session's transcript files from Claude Code's project folder.
- It sends short digests of the conversation to the model through your
  session's own Claude account: your recent prompts, the gist of the replies,
  the tools and file names used, your CLAUDE.md and memory index, and any goal
  you set. Nothing goes to any other service.
- It runs a web server on `127.0.0.1` only. Every request needs a random token,
  and requests from another site or host name are refused.
- It keeps charted roads, pins, goals and notes in the plugin's own store, and
  attached files in the plugin's data folder.
- A map you save with "Share" is a single HTML file holding your prompts and,
  if you choose, Claude's replies. It goes only where you send it. Because the
  suggestions are written with your notes in view, some name things from your
  life: before saving, the map counts the roads that do and offers to leave
  them out. The check is a word match, not a guarantee, and it looks at
  suggested roads only, not at your prompts or Claude's replies.

## What it costs

Every model call goes through your Claude Code session and counts toward it.
The header shows a running total.

- One small Haiku call per turn while suggestions are on auto.
- "Chart with full context", each preview, and the summary each cost about one
  reading of the conversation on your main model.
- The welcome-back recap is one more small Haiku call, once a session.
- Trying a road for real costs whatever the agent's work costs.

## Limits

- **Permission prompts are answered in Claude Code, not on the map.** The map
  shows that Claude is waiting and what for; approving stays where the action
  runs.
- Commands that open a panel open it in the terminal.
- Previews are drafts written without tools; the real answer can differ.
- Attached files are kept in the plugin's data folder and are not cleaned up.

## Developing

```
npx -p typescript tsc -p .          # type-check
claude plugin test .                # the plugin's tests
node dev/smoke.mjs /tmp/out         # click-through checks in headless Chrome
node dev/smoke2.mjs /tmp/out        # (and smoke3 to smoke7)
```

The click-through checks start the real bridge and drive the page with real
mouse and key events. They need Google Chrome; set `CHROME` to its path if it
is not in the default macOS location.

Layout: `hooks/register.tsx` is the plugin, `map/server.mjs` the local bridge,
`map/index.html` the page, and `types/index.d.ts` the plugin's state contract.

## Licence

MIT. See [LICENSE](LICENSE).
