## [Unreleased]

### Changed

- A thread's report, and a session added as a thread, is a card in the project's chat: how it stands, its answer with its formatting, and a button that opens the thread beside the chat. What the coordinator reads stays the same. Reports already in a chat stay as text, and Pi's message search finds new ones in their thread only.
- A thread's tab shows the thread's whole name above its session while the pane is too narrow for it.
- The coordinator gives threads short titles that fit a tab, the words that tell them apart first.

### Fixed

- A thread's report, its failure or an added session that waited behind the coordinator's run was lost when you pressed Stop. It now stays queued, starts nothing by itself, and reaches the coordinator with its next run. The line above such a card shows a plugin's icon in place of an agent's.

## [0.3.0]

### Added

- Threads beside the chat: a thread pressed on the overview opens as a tab next to the conversation, its whole session with its message box, a tab per thread.

## [0.2.0]

### Added

- Sessions that are there already become threads: a line in Pi's Move dialog, and Add as thread on the overview and under the session's composer. The coordinator starts from the session's newest answer.
- Context: files and folders linked into the project, each with a line on what it is for, that every session of it knows about. The coordinator links them too, with `attach` and `detach`.
- Remove, on a resolved thread: it leaves the project's list, its session stays.

### Changed

- A thread moved out of the project leaves its list.

## [0.1.0]

### Added

- First version: the coordinator and its chat, threads that report back, the overview, the project's memory, goal and instructions, and Pause.
