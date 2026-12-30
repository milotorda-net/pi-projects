// The projects store on the server (`ProjectsStore`): one row per coordinator (what the project is set to, where it is
// and whom its threads are made for), its threads and its notes, all keyed by the coordinator and cleared with it. It
// checks no caller: the kind's methods decide.

import {
	bool,
	EpochMs,
	epochNow,
	eq,
	evolveTable,
	type FacetHost,
	int,
	method,
	NO_TIME,
	nul,
	obj,
	opt,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	str,
	type Tx,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import {
	CONTEXT_MAX,
	ContextFile,
	ContextKind,
	CoordinatorId,
	PARALLEL_START,
	type ThreadFlag,
	ThreadRun,
	type Thread as ThreadShown,
} from "./contract.ts";
import { projectsPlugin } from "./plugin.ts";

/** One row per coordinator; `chat` is `""` until its session is made. */
const Projects = projectsPlugin.table("projects", {
	version: 1,
	columns: {
		coordinator: CoordinatorId,
		place: WorkspaceId,
		owner: PersonId,
		goal: str(),
		instructions: str(),
		paused: bool(),
		parallel: int(),
		chat: str<SessionId | "">(),
	},
	key: ["coordinator"],
});

/** The threads as version 1 kept them, for the history. */
export const ThreadsV1 = projectsPlugin.table("threads", {
	version: 1,
	columns: {
		coordinator: CoordinatorId,
		session: SessionId,
		call: str(),
		title: str(),
		run: str<ThreadRun>(),
		flag: str<ThreadFlag>(),
		note: str(),
		link: str(),
		resolved: bool(),
		startedAt: EpochMs,
		reportedAt: EpochMs,
		failureTold: bool(),
	},
	key: ["coordinator", "session"],
	indexes: { by_start: ["coordinator", "startedAt", "session"], by_session: ["session"] },
});

/**
 * One row per thread. `call` is the tool call that started it (`""`: a session added by hand); `reportedAt` the time of
 * the newest answer the coordinator got; `failureTold` whether it was told of the failure the thread is in;
 * `unannounced` whether it still has to hear of a session added by hand.
 */
const Threads = evolveTable(ThreadsV1, (t) => t.add("unannounced", bool({ default: false })));

/** One row per file or folder of the project's context, by its path. */
const Context = projectsPlugin.table("context", {
	version: 1,
	columns: {
		coordinator: CoordinatorId,
		path: str(),
		machine: str<MachineId>(),
		kind: str<ContextFile["kind"]>(),
		note: str(),
		addedAt: EpochMs,
	},
	key: ["coordinator", "path"],
});

/** One row per note, by its name. */
const Notes = projectsPlugin.table("notes", {
	version: 1,
	columns: { coordinator: CoordinatorId, name: str(), text: str(), updatedAt: EpochMs },
	key: ["coordinator", "name"],
});

const ProjectRow = obj({
	coordinator: CoordinatorId,
	place: WorkspaceId,
	owner: PersonId,
	goal: str(),
	instructions: str(),
	paused: bool(),
	parallel: int(),
	chat: str<SessionId | "">(),
});

/** A thread as the follower and the methods read it. */
const ThreadRow = obj({
	coordinator: CoordinatorId,
	session: SessionId,
	call: str(),
	title: str(),
	run: ThreadRun,
	flag: str<ThreadFlag>(),
	note: str(),
	link: str(),
	resolved: bool(),
	startedAt: EpochMs,
	reportedAt: EpochMs,
	failureTold: bool(),
	unannounced: bool(),
});

const NoteRow = obj({ name: str(), text: str(), updatedAt: EpochMs });

const Of = { coordinator: CoordinatorId };
const OfThread = { ...Of, session: SessionId };

/** The projects' data (server code of this plugin): see the file's head. */
export const ProjectsStore = projectsPlugin.local("store", {
	version: 2,
	params: {},
	members: {
		projects: queries(ProjectRow, { one: obj(Of), all: obj({}) }),
		threads: queries(ThreadRow, { ofProject: obj(Of) }),
		notes: queries(NoteRow, { ofProject: obj(Of) }),
		context: queries(ContextFile, { ofProject: obj(Of) }),
		start: method(obj({ ...Of, place: WorkspaceId, owner: PersonId, goal: str(), instructions: str() })),
		project: method(obj(Of), union([ProjectRow, nul()])),
		/** Sets the fields given, on a row still there. */
		set: method(
			obj({
				...Of,
				goal: opt(str()),
				instructions: opt(str()),
				paused: opt(bool()),
				parallel: opt(int()),
				chat: opt(str<SessionId | "">()),
			}),
		),
		thread: method(obj(OfThread), union([ThreadRow, nul()])),
		/** The thread tool call `call` started, if it did. */
		startedBy: method(obj({ ...Of, call: str() }), union([SessionId, nul()])),
		/** Records a thread just made, unless its project went meanwhile. */
		add: method(obj({ ...OfThread, call: str(), title: str() })),
		/**
		 * Makes session `session` a thread, to be announced to the coordinator, and takes it from any other project it
		 * was a thread or the chat of; one that is a thread here already is opened again.
		 */
		adopt: method(obj({ ...OfThread, title: str() })),
		/** Takes a thread off the project. */
		dropThread: method(obj(OfThread)),
		/** Sets the fields given of a thread still there. */
		update: method(
			obj({
				...OfThread,
				title: opt(str()),
				run: opt(ThreadRun),
				flag: opt(str<ThreadFlag>()),
				note: opt(str()),
				link: opt(str()),
				resolved: opt(bool()),
				reportedAt: opt(EpochMs),
				failureTold: opt(bool()),
				unannounced: opt(bool()),
			}),
		),
		/** Links a file or folder, or sets a linked one's note; `false`: the project has as many as it may. */
		putContext: method(obj({ ...Of, path: str(), machine: MachineId, kind: ContextKind, note: opt(str()) }), bool()),
		dropContext: method(obj({ ...Of, path: str() }), bool()),
		putNote: method(obj({ ...Of, name: str(), text: str() })),
		dropNote: method(obj({ ...Of, name: str() }), bool()),
		/** Forgets a session removed for good, as a thread and as a chat. */
		forgetSession: method(obj({ session: SessionId })),
		clear: method(obj(Of)),
	},
});

/** A thread as people and agents see it. */
export function shownThread(row: {
	readonly session: SessionId;
	readonly title: string;
	readonly run: ThreadRun;
	readonly flag: ThreadFlag;
	readonly note: string;
	readonly link: string;
	readonly resolved: boolean;
	readonly startedAt: EpochMs;
}): ThreadShown {
	const { session, title, run, flag, note, link, resolved, startedAt } = row;
	return { session, title, run, flag, note, link, resolved, startedAt };
}

/** Serves `ProjectsStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(ProjectsStore, (_params, self) => {
		const projects = self.table(Projects);
		const threads = self.table(Threads);
		const notes = self.table(Notes);
		const files = self.table(Context);
		/** Takes `session` from every project it is the chat or a thread of. */
		const release = async (tx: Tx, session: SessionId) => {
			const chats: CoordinatorId[] = [];
			for await (const row of tx.rows(projects, query(Projects))) {
				if (row.chat === session) chats.push(row.coordinator);
			}
			for (const coordinator of chats) tx.update(projects, { coordinator }, { chat: "" });
			// `by_session`.
			tx.deleteWhere(threads, (row) => eq(row.session, session));
		};
		return {
			projects: self.queries(
				projects,
				{
					map: (row) => ({ ...row }),
					reads: ["coordinator", "place", "owner", "goal", "instructions", "paused", "parallel", "chat"],
				},
				{
					// The key, both.
					one: ({ coordinator }: { coordinator: CoordinatorId }) =>
						query(Projects).where((row) => eq(row.coordinator, coordinator)),
					all: (_args: Record<never, never>) => query(Projects),
				},
			),
			threads: self.queries(
				threads,
				{
					map: (row) => ({ ...row }),
					reads: [
						"coordinator",
						"session",
						"call",
						"title",
						"run",
						"flag",
						"note",
						"link",
						"resolved",
						"startedAt",
						"reportedAt",
						"failureTold",
						"unannounced",
					],
				},
				{
					// `by_start`: the newest thread first.
					ofProject: ({ coordinator }: { coordinator: CoordinatorId }) =>
						query(Threads)
							.where((row) => eq(row.coordinator, coordinator))
							.orderBy((row) => row.startedAt, "desc")
							.orderBy((row) => row.session, "desc"),
				},
			),
			notes: self.queries(
				notes,
				{ map: ({ name, text, updatedAt }) => ({ name, text, updatedAt }), reads: ["name", "text", "updatedAt"] },
				{
					// The key: the notes by name.
					ofProject: ({ coordinator }: { coordinator: CoordinatorId }) =>
						query(Notes)
							.where((row) => eq(row.coordinator, coordinator))
							.orderBy((row) => row.name, "asc"),
				},
			),
			context: self.queries(
				files,
				{
					map: ({ path, machine, kind, note, addedAt }) => ({ path, machine, kind, note, addedAt }),
					reads: ["path", "machine", "kind", "note", "addedAt"],
				},
				{
					// The key: the files by path.
					ofProject: ({ coordinator }: { coordinator: CoordinatorId }) =>
						query(Context)
							.where((row) => eq(row.coordinator, coordinator))
							.orderBy((row) => row.path, "asc"),
				},
			),
			start: ({ coordinator, place, owner, goal, instructions }, ctx) =>
				self.tx(async (tx) => {
					tx.put(projects, {
						coordinator,
						place,
						owner,
						goal,
						instructions,
						paused: false,
						parallel: PARALLEL_START,
						chat: "",
					});
					return null;
				}, ctx),
			project: ({ coordinator }, ctx) =>
				self.tx(async (tx) => (await tx.get(projects, { coordinator })) ?? null, ctx),
			set: ({ coordinator, ...fields }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(projects, { coordinator })) !== undefined)
						tx.update(projects, { coordinator }, fields);
					return null;
				}, ctx),
			thread: ({ coordinator, session }, ctx) =>
				self.tx(async (tx) => (await tx.get(threads, { coordinator, session })) ?? null, ctx),
			startedBy: ({ coordinator, call }, ctx) =>
				self.tx(async (tx) => {
					const own = query(Threads).where((row) => eq(row.coordinator, coordinator));
					for await (const row of tx.rows(threads, own)) if (row.call === call) return row.session;
					return null;
				}, ctx),
			add: ({ coordinator, session, call, title }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(projects, { coordinator })) === undefined) return null;
					tx.put(threads, {
						coordinator,
						session,
						call,
						title,
						run: "working",
						flag: "none",
						note: "",
						link: "",
						resolved: false,
						startedAt: epochNow(),
						reportedAt: NO_TIME,
						failureTold: false,
						unannounced: false,
					});
					return null;
				}, ctx),
			adopt: ({ coordinator, session, title }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(projects, { coordinator })) === undefined) return null;
					if ((await tx.get(threads, { coordinator, session })) !== undefined) {
						tx.update(threads, { coordinator, session }, { resolved: false });
						return null;
					}
					await release(tx, session);
					tx.put(threads, {
						coordinator,
						session,
						call: "",
						title,
						// The follower sees how it really stands.
						run: "idle",
						flag: "none",
						note: "",
						link: "",
						resolved: false,
						startedAt: epochNow(),
						reportedAt: NO_TIME,
						failureTold: false,
						unannounced: true,
					});
					return null;
				}, ctx),
			dropThread: (thread, ctx) =>
				self.tx(async (tx) => {
					tx.delete(threads, thread);
					return null;
				}, ctx),
			update: ({ coordinator, session, ...fields }, ctx) =>
				self.tx(async (tx) => {
					const key = { coordinator, session };
					if ((await tx.get(threads, key)) !== undefined) tx.update(threads, key, fields);
					return null;
				}, ctx),
			putNote: ({ coordinator, name, text }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(projects, { coordinator })) !== undefined)
						tx.put(notes, { coordinator, name, text, updatedAt: epochNow() });
					return null;
				}, ctx),
			dropNote: ({ coordinator, name }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(notes, { coordinator, name })) === undefined) return false;
					tx.delete(notes, { coordinator, name });
					return true;
				}, ctx),
			putContext: ({ coordinator, path, machine, kind, note }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(projects, { coordinator })) === undefined) return true;
					const known = await tx.get(files, { coordinator, path });
					if (known !== undefined) {
						tx.update(files, { coordinator, path }, { machine, kind, note: note ?? known.note });
						return true;
					}
					let count = 0;
					for await (const _row of tx.rows(
						files,
						query(Context).where((row) => eq(row.coordinator, coordinator)),
					))
						count++;
					if (count >= CONTEXT_MAX) return false;
					tx.put(files, { coordinator, path, machine, kind, note: note ?? "", addedAt: epochNow() });
					return true;
				}, ctx),
			dropContext: ({ coordinator, path }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(files, { coordinator, path })) === undefined) return false;
					tx.delete(files, { coordinator, path });
					return true;
				}, ctx),
			forgetSession: ({ session }, ctx) =>
				self.tx(async (tx) => {
					await release(tx, session);
					return null;
				}, ctx),
			clear: ({ coordinator }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(projects, { coordinator });
					tx.deleteWhere(threads, (row) => eq(row.coordinator, coordinator));
					tx.deleteWhere(notes, (row) => eq(row.coordinator, coordinator));
					tx.deleteWhere(files, (row) => eq(row.coordinator, coordinator));
					return null;
				}, ctx),
		};
	});
}
