// The project coordinator (`milo.projects.coordinator`): one per project, it turns the project into one ongoing
// conversation. It keeps the project's goal, instructions and notes, which every session of the project reads, and the
// threads its coordinating session started. People edit it at Editor; the project's agents reach it as Participants,
// and which of them may do what (the coordinator starts threads, a thread flags itself) is decided by the session that
// calls, on the server. Data only: every facet imports it.

import {
	arr,
	bool,
	EpochMs,
	editor,
	type IdOf,
	int,
	method,
	nul,
	obj,
	oneOf,
	opt,
	participant,
	SessionId,
	type Static,
	str,
	TypedPath,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { ControlAnswer } from "@earendil-works/pi-roam/v1/sessions";
import { messages } from "./messages.ts";
import { projectsPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations.
export { messages } from "./messages.ts";

/** The longest goal, instructions and note, in UTF-16 code units: all three go into prompts. */
export const GOAL_MAX = 2_000;
export const INSTRUCTIONS_MAX = 16_000;
export const NOTE_MAX = 4_000;

/** How many context files a project has at most, and how long a path and its note may be: all go into prompts. */
export const CONTEXT_MAX = 50;
export const CONTEXT_PATH_MAX = 1_000;
export const CONTEXT_NOTE_MAX = 300;

/** How many threads may work at once: what a new project starts with, and the most a person may set. */
export const PARALLEL_START = 4;
export const PARALLEL_MAX = 20;

/** How many of a thread's newest entries `readThread` looks at when the caller names none, and at most. */
export const READ_ENTRIES = 20;
export const READ_ENTRIES_MAX = 100;

export const Goal = str({ max: GOAL_MAX });
export const InstructionsText = str({ max: INSTRUCTIONS_MAX });
export const NoteName = str({ min: 1, max: 80 });
export const NoteText = str({ min: 1, max: NOTE_MAX });
export const ThreadTitle = str({ min: 1, max: 120 });
export const ThreadMessage = str({ min: 1, max: 60_000 });
export const Link = str({ max: 2_000, pattern: "^(https?://\\S+)?$" });

/** What a project is set to; `chat` is its coordinating session, `null` until it is made. */
export const Brief = obj({
	goal: str(),
	instructions: str(),
	paused: bool(),
	parallel: int(),
	chat: union([SessionId, nul()]),
});

/** What a project is set to (see `Brief`). */
export type Brief = Static<typeof Brief>;

/** What a thread's run does now, as the project last saw it. */
export const ThreadRun = oneOf("working", "idle", "failed", "stopped");

/** What a thread's run does now (see `ThreadRun`). */
export type ThreadRun = Static<typeof ThreadRun>;

/** What a thread says it waits for: nothing, a person's answer, or a person's review. */
export const ThreadFlag = oneOf("none", "answer", "review");

/** What a thread says it waits for (see `ThreadFlag`). */
export type ThreadFlag = Static<typeof ThreadFlag>;

/** One thread: a session of the project that does one piece of work and reports back. */
export const Thread = obj({
	session: SessionId,
	title: str(),
	run: ThreadRun,
	flag: ThreadFlag,
	note: str(),
	link: str(),
	resolved: bool(),
	startedAt: EpochMs,
});

/** One thread (see `Thread`). */
export type Thread = Static<typeof Thread>;

/**
 * What a thread's message in the project's chat draws (`ThreadNewsEntry`): a report of its run (`answered` or `failed`),
 * or that a person `added` the session as a thread and how it stood then. `answer` is as the thread wrote it (`""`: it
 * said nothing), `cut` whether its end was left out.
 */
export const ThreadNews = obj({
	thread: SessionId,
	title: str(),
	added: bool(),
	state: oneOf("answered", "working", "idle", "failed", "stopped"),
	answer: str(),
	cut: bool(),
});

/** What a thread's message in the project's chat draws (see `ThreadNews`). */
export type ThreadNews = Static<typeof ThreadNews>;

/** A thread's message in the project's chat, as its transcript stores it: a changed shape is a new entry kind. */
export const ThreadNewsEntry = projectsPlugin.entry<ThreadNews>("thread-news");

/** One note of the project's memory. */
export const Note = obj({ name: str(), text: str(), updatedAt: EpochMs });

/** One note (see `Note`). */
export type Note = Static<typeof Note>;

/** What a context file is. */
export const ContextKind = oneOf("file", "folder");

/** One file or folder of the project's context: linked where it is, never copied. */
export const ContextFile = obj({
	path: str(),
	machine: MachineId,
	kind: ContextKind,
	note: str(),
	addedAt: EpochMs,
});

/** One file or folder of the project's context (see `ContextFile`). */
export type ContextFile = Static<typeof ContextFile>;

/** A context file's path as a caller names it, and what it is for. */
export const ContextPath = str({ min: 1, max: CONTEXT_PATH_MAX, pattern: "^[^\\x00-\\x1f\\x7f]+$" });
export const ContextNote = str({ max: CONTEXT_NOTE_MAX });

/** What the calling session is to the project: its coordinator, one of its threads, or another session in it. */
export const ProjectRole = oneOf("coordinator", "thread", "member");

/** What the calling session is to the project (see `ProjectRole`). */
export type ProjectRole = Static<typeof ProjectRole>;

/** What `startThread` takes: `call` is the tool call's task, so a call seen again starts nothing twice. */
export const StartThread = obj({
	title: ThreadTitle,
	task: ThreadMessage,
	folder: opt(TypedPath),
	call: str({ min: 1, max: 100 }),
});

/** What `flagThread` takes: what the calling thread waits for, in a line, and where to look. */
export const FlagThread = obj({ flag: ThreadFlag, note: str({ max: 300 }), link: Link });

/** What a make hands over. */
export const CoordinatorInput = obj({ goal: opt(Goal), instructions: opt(InstructionsText) });

/** The coordinator's own view: the project at a glance (`milo.projects.overview`). */
export const OverviewView = projectsPlugin.view("overview");

const InThread = { session: SessionId };

/** Version 1: without the context files, and with no way to add a session that is there already. */
const CoordinatorKindV1 = projectsPlugin.thing("coordinator", {
	version: 1,
	// People's only: the threads are made for the person who made it.
	make: { atLeast: editor, for: "people" },
	// One per place, never in a session: it holds sessions.
	override: true,
	appliesOnlyBelow: true,
	state: {
		brief: Brief,
		threads: arr(Thread),
		notes: arr(Note),
		role: ProjectRole,
	},
	methods: {
		/** The project's chat, made anew if it is gone. */
		openChat: method(obj({}), obj({ session: SessionId })),
		setGoal: method(obj({ goal: Goal })),
		setInstructions: method(obj({ instructions: InstructionsText })),
		setParallel: method(obj({ parallel: int({ min: 1, max: PARALLEL_MAX }) })),
		/** Pausing stops the chat and every working thread; nothing starts or reports until it is resumed. */
		setPaused: method(obj({ paused: bool() })),
		remember: method(obj({ name: NoteName, text: NoteText })),
		forget: method(obj({ name: NoteName }), obj({ forgotten: bool() })),
		resolveThread: method(obj({ ...InThread, resolved: bool() })),
		startThread: method(StartThread, obj(InThread)),
		messageThread: method(obj({ ...InThread, message: ThreadMessage, call: str({ min: 1, max: 100 }) })),
		stopThread: method(obj(InThread), obj({ stopped: bool() })),
		readThread: method(obj({ ...InThread, entries: int({ min: 1, max: READ_ENTRIES_MAX }) }), ControlAnswer),
		flagThread: method(FlagThread),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["brief", "threads", "notes", "role"],
			atLeast: viewer,
		},
		edit: {
			label: messages.message("tickEdit"),
			for: "people",
			gives: [
				"read",
				"openChat",
				"setGoal",
				"setInstructions",
				"setParallel",
				"setPaused",
				"remember",
				"forget",
				"resolveThread",
				"stopThread",
			],
			atLeast: editor,
		},
		work: {
			label: messages.message("tickWork"),
			for: "agents",
			gives: [
				"read",
				"setGoal",
				"setInstructions",
				"remember",
				"forget",
				"resolveThread",
				"startThread",
				"messageThread",
				"stopThread",
				"readThread",
				"flagThread",
			],
			atLeast: participant,
		},
	},
	input: CoordinatorInput,
});

/** What version 1's `edit` and `work` give, kept as they were. */
const EDIT = [
	"read",
	"openChat",
	"setGoal",
	"setInstructions",
	"setParallel",
	"setPaused",
	"remember",
	"forget",
	"resolveThread",
	"stopThread",
] as const;
const WORK = [
	"read",
	"setGoal",
	"setInstructions",
	"remember",
	"forget",
	"resolveThread",
	"startThread",
	"messageThread",
	"stopThread",
	"readThread",
	"flagThread",
] as const;

/** The project coordinator (see the file's head). */
export const CoordinatorKind = CoordinatorKindV1.evolve((e) =>
	e
		.addState("context", arr(ContextFile))
		/** Makes a session already in the project one of its threads: for who may write to it. */
		.addMethod("addThread", obj(InThread), nul())
		/** Takes a thread off the project's list; its session stays as it is. */
		.addMethod("removeThread", obj(InThread), nul())
		/** Where the project's sessions work: what a file picker opens at. */
		.addMethod("contextStart", obj({}), obj({ machine: MachineId, folder: opt(str()) }))
		/** Links a file or folder of the project's machine; a `note` left out keeps the one there. */
		.addMethod("addContext", obj({ path: ContextPath, note: opt(ContextNote) }), nul())
		.addMethod("dropContext", obj({ path: ContextPath }), obj({ dropped: bool() }))
		.changeTick("read", { gives: ["brief", "threads", "notes", "role", "context"] })
		.changeTick("edit", {
			gives: [...EDIT, "addThread", "removeThread", "contextStart", "addContext", "dropContext"],
		})
		.changeTick("work", { gives: [...WORK, "addContext", "dropContext"] }),
);

/** A project coordinator's id. */
export type CoordinatorId = IdOf<typeof CoordinatorKind>;

/** A project coordinator's id as a schema. */
export const CoordinatorId = str<CoordinatorId>();
