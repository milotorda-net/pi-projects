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
