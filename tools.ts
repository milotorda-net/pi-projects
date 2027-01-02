// The project's tools for its agents, behind code mode in the kind's namespace (`milo__projects__coordinator`), by what
// the session is to the project: its coordinator runs the threads and may change the goal, instructions and context files, a thread
// flags itself, and every session keeps notes. All but `recall` are the main agent's (`scope: "main"`). Each opens the
// coordinator for its call as the agents; the server decides again who may.

import {
	agentTool,
	arr,
	bool,
	described,
	EpochMs,
	int,
	obj,
	oneOf,
	opt,
	SessionId,
	str,
	TypedPath,
} from "@earendil-works/pi-roam/v1";
import { ControlAnswer } from "@earendil-works/pi-roam/v1/sessions";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, getThingWith, type HarnessTool } from "@earendil-works/pi-roam/v1/worker/harness";
import {
	ContextNote,
	ContextPath,
	type CoordinatorId,
	CoordinatorKind,
	Goal,
	InstructionsText,
	Link,
	NoteName,
	NoteText,
	type ProjectRole,
	READ_ENTRIES,
	READ_ENTRIES_MAX,
	ThreadFlag,
	ThreadMessage,
	ThreadRun,
	ThreadTitle,
} from "./contract.ts";

/** The namespace's one line in every request. */
export const DESCRIPTION = "This project: its threads (start, message, read, resolve) and its notes.";

/** A change's answer: nothing more. */
const DONE = {};

/** Where a thread's id comes from, as the tools' descriptions say it. */
const THREAD_FROM = "`thread` from the threads tool, a start's answer or a report";

/** A tool's name in the kind's namespace. */
const named = (verb: string) => agentTool(CoordinatorKind.name, verb);

/** The tools of a session that is `role` to project `coordinator`. */
export function projectTools(coordinator: CoordinatorId, role: ProjectRole): HarnessTool[] {
	const notes = [remember(coordinator), forget(coordinator), recall(coordinator)];
	switch (role) {
		case "coordinator":
			return [
				start(coordinator),
				threads(coordinator),
				read(coordinator),
				message(coordinator),
				stop(coordinator),
				resolve(coordinator),
				brief(coordinator),
				attach(coordinator),
				detach(coordinator),
				...notes,
			];
		case "thread":
			return [flag(coordinator), ...notes];
		case "member":
			return notes;
	}
}

function start(coordinator: CoordinatorId) {
	return defineTool({
		name: named("start"),
		description:
			"Starts a thread: a new session of the project that does `task` and reports back here by itself. " +
			"Answers `{ thread }` at once. Refused while as many threads work as the project allows.",
		parameters: obj({
			title: described(
				ThreadTitle,
				"A few words naming the work, for its tab and lists. A tab shows about 25 characters: stay within them, " +
					"the words that tell it from the other threads first (`Checkout: slow query`, not `Look into why ...`).",
			),
			task: described(ThreadMessage, "The whole task: the thread reads nothing of this chat."),
			folder: opt(
				described(TypedPath, "The full path it works in, when not the project's folder (a git worktree)."),
			),
		}),
		structuredOutputSchema: obj({ thread: SessionId }),
		scope: "main",
		// A call seen again after a restart names the same task, which the server starts once.
		replay: "safe",
		execute: async (args, api, context) =>
			answered(
				await chord(async (ctx) => {
					const project = await getThingWith(CoordinatorKind, coordinator, "work", ctx);
					const { session } = await project.startThread({ ...args, call: String(api.taskId) }, ctx);
					return { thread: session };
				}, context),
			),
	});
}

function threads(coordinator: CoordinatorId) {
	return defineTool({
		name: named("threads"),
		description:
			"Lists the project's threads, newest first: what each does now (`run`), what it waits for (`flag`, with its " +
			"`note` and `link`) and whether it is resolved. Resolved ones only with `resolved: true`.",
		parameters: obj({ resolved: opt(described(bool(), "true: the resolved ones too.")) }),
		structuredOutputSchema: arr(
			obj({
				thread: SessionId,
				title: str(),
				run: ThreadRun,
				flag: ThreadFlag,
				note: str(),
				link: str(),
				resolved: bool(),
				startedAt: EpochMs,
			}),
		),
		replay: "safe",
		execute: async ({ resolved: all }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const project = await getThingWith(CoordinatorKind, coordinator, "read", ctx);
					return project.threads.value
						.filter(({ resolved }) => all === true || !resolved)
						.map(({ session, ...thread }) => ({ thread: session, ...thread }));
				}, context),
			),
	});
}

function read(coordinator: CoordinatorId) {
	return defineTool({
		name: named("read"),
		description:
			`Reads a thread's final answers (${THREAD_FROM}) among its newest \`entries\` entries (${READ_ENTRIES} by ` +
			"default), oldest first, and whether it works now.",
		parameters: obj({
			thread: SessionId,
			entries: opt(described(int({ min: 1, max: READ_ENTRIES_MAX }), "How many newest entries to look at.")),
		}),
		structuredOutputSchema: ControlAnswer,
		replay: "safe",
		execute: async ({ thread, entries = READ_ENTRIES }, _api, context) =>
			answered(
				await chord(
					async (ctx) =>
						(await getThingWith(CoordinatorKind, coordinator, "work", ctx)).readThread(
							{ session: thread, entries },
							ctx,
						),
					context,
				),
			),
	});
}

function message(coordinator: CoordinatorId) {
	return defineTool({
		name: named("message"),
		description:
			`Sends \`message\` to a thread (${THREAD_FROM}): more work in its area, an answer it waits for, a correction. ` +
			"It reads it after the run under way, and reports back by itself.",
		parameters: obj({ thread: SessionId, message: ThreadMessage }),
		structuredOutputSchema: obj({}),
		scope: "main",
		// Placed once per call, as a start.
		replay: "safe",
		execute: async ({ thread, message }, api, context) => {
			await chord(
				async (ctx) =>
					(await getThingWith(CoordinatorKind, coordinator, "work", ctx)).messageThread(
						{ session: thread, message, call: String(api.taskId) },
						ctx,
					),
				context,
			);
			return answered(DONE);
		},
	});
}

function stop(coordinator: CoordinatorId) {
	return defineTool({
		name: named("stop"),
		description: `Stops a thread's run (${THREAD_FROM}). Answers \`{ stopped }\`: false when nothing ran.`,
		parameters: obj({ thread: SessionId }),
		structuredOutputSchema: obj({ stopped: bool() }),
		scope: "main",
		execute: async ({ thread }, _api, context) =>
			answered(
				await chord(
					async (ctx) =>
						(await getThingWith(CoordinatorKind, coordinator, "work", ctx)).stopThread({ session: thread }, ctx),
					context,
				),
			),
	});
}

function resolve(coordinator: CoordinatorId) {
	return defineTool({
		name: named("resolve"),
		description:
			`Marks a thread's work as taken (${THREAD_FROM}), or open again with \`resolved: false\`. It keeps its session; ` +
			"a message to it opens it again.",
		parameters: obj({ thread: SessionId, resolved: opt(bool()) }),
		structuredOutputSchema: obj({}),
		scope: "main",
		execute: async ({ thread, resolved = true }, _api, context) => {
			await chord(
				async (ctx) =>
					(await getThingWith(CoordinatorKind, coordinator, "work", ctx)).resolveThread(
						{ session: thread, resolved },
						ctx,
					),
				context,
			);
			return answered(DONE);
		},
	});
}

function brief(coordinator: CoordinatorId) {
	return defineTool({
		name: named("brief"),
		description:
			"Replaces the project's `goal` or `instructions`, which every session of it reads: only when the person asks. " +
			"Both are in your project section; a field left out stays.",
		parameters: obj({ goal: opt(Goal), instructions: opt(InstructionsText) }),
		structuredOutputSchema: obj({}),
		scope: "main",
		execute: async ({ goal, instructions }, _api, context) => {
			await chord(async (ctx) => {
				const project = await getThingWith(CoordinatorKind, coordinator, "work", ctx);
				if (goal !== undefined) await project.setGoal({ goal }, ctx);
				if (instructions !== undefined) await project.setInstructions({ instructions }, ctx);
			}, context);
			return answered(DONE);
		},
	});
}

function attach(coordinator: CoordinatorId) {
	return defineTool({
		name: named("attach"),
		description:
			"Links a file or folder into the project's context, which every session of it reads of, with a line on what it " +
			"is for: only when the person asks. It is linked, never copied. A path linked already gets the new `note`.",
		parameters: obj({
			path: described(ContextPath, "Its full path on the project's machine; it must be there."),
			note: opt(described(ContextNote, "One line: what it is and when to read it.")),
		}),
		structuredOutputSchema: obj({}),
		scope: "main",
		// The same path is linked once.
		replay: "safe",
		execute: async (file, _api, context) => {
			await chord(
				async (ctx) => (await getThingWith(CoordinatorKind, coordinator, "work", ctx)).addContext(file, ctx),
				context,
			);
			return answered(DONE);
		},
	});
}

function detach(coordinator: CoordinatorId) {
	return defineTool({
		name: named("detach"),
		description:
			"Takes a file or folder out of the project's context (`path` as your project section names it); the file " +
			"itself stays. Only when the person asks. Answers `{ dropped }`: false when it wasn't linked.",
		parameters: obj({ path: ContextPath }),
		structuredOutputSchema: obj({ dropped: bool() }),
		scope: "main",
		execute: async (file, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await getThingWith(CoordinatorKind, coordinator, "work", ctx)).dropContext(file, ctx),
					context,
				),
			),
	});
}

function flag(coordinator: CoordinatorId) {
	return defineTool({
		name: named("flag"),
		description:
			"Says what you wait for when your run ends, on the project's overview: `answer` (a person must decide or " +
			"provide something), `review` (finished work to look at) or `none`. It clears by itself once you work again.",
		parameters: obj({
			flag: oneOf("none", "answer", "review"),
			note: opt(described(str({ max: 300 }), "One line: what exactly is needed, or what is ready.")),
			link: opt(described(Link, "Where to look: a web address, such as a pull request's.")),
		}),
		structuredOutputSchema: obj({}),
		scope: "main",
		execute: async ({ flag, note = "", link = "" }, _api, context) => {
			await chord(
				async (ctx) =>
					(await getThingWith(CoordinatorKind, coordinator, "work", ctx)).flagThread({ flag, note, link }, ctx),
				context,
			);
			return answered(DONE);
		},
	});
}

function remember(coordinator: CoordinatorId) {
	return defineTool({
		name: named("remember"),
		description:
			"Keeps a note in the project's memory, which every session of the project reads from its next request on: a " +
			"decision, a requirement, a pitfall. The same `name` replaces the note.",
		parameters: obj({
			name: described(NoteName, "A short name for it."),
			text: described(NoteText, "The note, so that it stands alone."),
		}),
		structuredOutputSchema: obj({}),
		scope: "main",
		execute: async (note, _api, context) => {
			await chord(
				async (ctx) => (await getThingWith(CoordinatorKind, coordinator, "work", ctx)).remember(note, ctx),
				context,
			);
			return answered(DONE);
		},
	});
}

function forget(coordinator: CoordinatorId) {
	return defineTool({
		name: named("forget"),
		description: "Drops note `name` from the project's memory. Answers `{ forgotten }`: false when there is none.",
		parameters: obj({ name: NoteName }),
		structuredOutputSchema: obj({ forgotten: bool() }),
		scope: "main",
		execute: async (note, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await getThingWith(CoordinatorKind, coordinator, "work", ctx)).forget(note, ctx),
					context,
				),
			),
	});
}

function recall(coordinator: CoordinatorId) {
	return defineTool({
		name: named("recall"),
		description: "Reads the project's notes whole, also those your project section only names.",
		parameters: obj({}),
		structuredOutputSchema: arr(obj({ name: str(), text: str(), updatedAt: EpochMs })),
		replay: "safe",
		execute: async (_args, _api, context) =>
			answered(
				await chord(
					async (ctx) => [...(await getThingWith(CoordinatorKind, coordinator, "read", ctx)).notes.value],
					context,
				),
			),
	});
}
