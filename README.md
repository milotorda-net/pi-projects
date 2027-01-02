# Project coordinator

Turns a project into one ongoing conversation. You send work to the project's chat as it comes up; a coordinator
starts a thread for each piece, the threads run in parallel, and each reports back to the chat by itself. The overview
shows what is ready for review, what waits on you and what is still working.

It brings the idea of the new version of Claude's Projects to Pi Roam, on Pi's own projects and sessions.

## Use it

- **New project**: **New coordinated project** below New in the sidebar, or in Cmd+K: a name, a folder and, if you like,
  a goal. With a goal, the coordinator looks around once and proposes first threads.
- **An existing project**: its **+ New**, then **Project coordinator**.
- **The chat**: the project's session named "<project> chat". Send tasks, bug reports, loose thoughts; quick questions
  are answered in place. Tell it how you want it run ("propose threads first", "at most two at a time").
- **The overview**: the coordinator's own view, and the **Project** button under the composer of every session of the
  project. It groups the threads (Ready for review, Waiting on you, Working, Idle, Resolved) and has the project's
  context files, memory and settings: goal, instructions, how many threads work at once, and Pause.
- **A thread** is an ordinary session of the project: open it to read everything, steer it or answer it.
- **Reports**: a thread's report stands in the chat as a card: whether it finished or failed, its answer with its
  formatting, folded when long, and **Open thread**, which opens the thread beside the chat. A session added as a thread
  arrives the same way. One that waits while the coordinator works stays there when you press **Stop**, for its next run.
- **Side by side**: in the project's chat press **Project**, then a thread: it opens as a tab beside the chat, with its own
  transcript and message box, and the chat stays. Each thread gets a tab; drag one to an edge of the pane to see two
  threads at once. Pi cuts a long name on its tab, so a thread without room for its name shows it whole above its
  session. `Cmd` or `Ctrl` with the click still opens the thread in a browser tab of its own. On a phone a thread opens
  in place of the chat.
- **A session you have already**: move it into the project with Pi's own **Move to…** and leave **Add as a thread of the
  project** on. One that is in the project already has **Add as thread** under its composer and on the overview. The
  coordinator reads its newest answer, and from then on each new one. To undo it: **Resolve**, then **Remove**; the
  session stays.
- **Context files**: on the overview's **Context** tab, **Add file** or **Add folder**, and a line on what it is for. Every
  session of the project reads the list and opens what its task needs. They are links: nothing is copied, a change to a
  file counts at once, and one that was moved or deleted is marked.

## What the agents get

Every session of a project with a coordinator reads its goal, instructions, list of context files, and notes. By what the session is, its main
agent also has tools in `milo__projects__coordinator`:

| Session | Tools |
| --- | --- |
| the project's chat | `start`, `threads`, `read`, `message`, `stop`, `resolve`, `brief`, `attach`, `detach`, and the notes' |
| a thread | `flag` (waits for an answer, or ready for review), and the notes' |
| any other | the notes': `remember`, `forget`, `recall` |

The server decides again at each call: only the agent of the project's chat runs threads.

## Good to know

- Threads work in the project's folder, at the same time. The coordinator is told not to let two of them change the same
  files, and may give a thread a folder of its own (a git worktree). That is an instruction, not a lock.
- A thread is made for the person who made the coordinator, and has the rights of any session they make in the project.
  The limit on threads working at once is enforced; it starts at 4.
- A session is added only by who may write to it: the coordinator reads its answers from then on. A thread moved out of
  the project leaves its list.
- Context files are paths on the project's machine (50 at most); a thread on another machine can't open them.
- Pi's message search finds a report in its thread, not its card in the chat; the coordinator's own search of its
  earlier messages leaves the cards out too. Reports from before the cards stay as they were, as text.
- Each report wakes the coordinator, so a project uses more of your model budget than one session.
- Removing the coordinator keeps its chat and threads as ordinary sessions, and deletes the goal, instructions, notes and
  the list of context files (never the files).

## Not here yet

Scheduled tasks, pull request states (a thread links its pull request with `flag`), and usage by thread. Projects can
message each other through Pi's own Agent to agent tools.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

`npm run test:page` needs Chrome or Chromium (`CHROMIUM_BIN` names one it doesn't find by itself). The tests run from a
copy outside the repository; `scripts/staged-test.mjs` says why.
