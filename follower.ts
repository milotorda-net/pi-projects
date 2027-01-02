// The follower on the server: watches every project's sessions and brings its threads' news to its chat. It works from
// state, never from events: each change of a project's children (and each start of the server) compares what the store
// knows of every thread with its session's row (`reconcile.ts`) and carries out the difference, so news that came
// while the server was down, the project was paused or a worker failed to start is delivered later, once.
//
// A place that can't be watched (archived, or gone until its cleanup) is tried again every `RETRY_MS`.

import {
	type Context,
	contribute,
	type FacetHost,
	type PiRoamPrincipal,
	type Reference,
	reportError,
	type SessionId,
	sleep,
	until,
	untilAborted,
	Workspace,
	type WorkspaceId,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import type { SessionSummary } from "@earendil-works/pi-roam/v1/sessions";
import { type CoordinatorId, READ_ENTRIES } from "./contract.ts";
import { WHOLE } from "./coordination.ts";
import { projectsPlugin } from "./plugin.ts";
import { changeOf, type SeenSession } from "./reconcile.ts";
import { answersOf, isLive, placeOf, type Runtime, say } from "./sending.ts";
import { ProjectsStore } from "./store.ts";
import { addedNews, addedText, reportNews, reportText } from "./words.ts";

/** How long until a place that couldn't be watched, or a report that couldn't be delivered, is tried again. */
const RETRY_MS = 30_000;

/** What the follower works with. */
type Tools = {
	readonly store: Reference<typeof ProjectsStore>;
	readonly things: Reference<typeof Things>;
	readonly runtime: Runtime;
};

/** One project being followed: where, a nudge to look again, and its end. */
type Followed = { readonly place: WorkspaceId; readonly look: () => void; readonly cancel: () => void };

/** Runs the follower on `host` (see the file's head). */
export function serveFollower(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, projectsPlugin.id("follower"), (self) => {
		const store = self.get(ProjectsStore, {});
		const things = self.get(Things, {});
		const runtime = self.registry(ServerRuntime);
		const projects = self.liveQuery(store.projects.all, {}, { first: WHOLE });
		self.onLive(async (ctx) => {
			const followed = new Map<CoordinatorId, Followed>();
			const sync = () => {
				const rows = new Map(projects.value.rows.map((row) => [row.coordinator, row]));
				for (const [coordinator, { place, cancel }] of followed) {
					if (rows.get(coordinator)?.place === place) continue;
					cancel();
					followed.delete(coordinator);
				}
				for (const { coordinator, place } of rows.values()) {
					const known = followed.get(coordinator);
					// Its settings changed (resumed, a new chat): news held back goes out.
					if (known !== undefined) known.look();
					else followed.set(coordinator, follow({ store, things, runtime }, coordinator, place, ctx));
				}
			};
			const watch = await projects.watch(ctx);
			try {
				watch.start(async () => sync());
				sync();
				await untilAborted(ctx);
			} finally {
				await watch.stop();
				for (const { cancel } of followed.values()) cancel();
			}
		});
	});
}

/** Follows project `coordinator` at `place` until cancelled. */
function follow(tools: Tools, coordinator: CoordinatorId, place: WorkspaceId, parent: Context): Followed {
	const { context, cancel } = withCancel(parent);
	const nudge = new Nudge();
	const aborted = () => context.abortSignal?.aborted === true;
	const run = async () => {
		while (!aborted()) {
			try {
				await watchPlace(tools, coordinator, place, nudge, context);
			} catch (error) {
				if (aborted()) return;
				// An archived place refuses its hold: expected, and quiet.
				if (await isPlaceLive(tools, place, context))
					reportError(`projects: ${coordinator} could not be followed`, error, context);
			}
			await sleep(RETRY_MS, context);
		}
	};
	void run().catch((error: unknown) => {
		if (context.abortSignal?.aborted !== true)
			reportError(`projects: ${coordinator}'s follower ended`, error, parent);
	});
	return { place, look: () => nudge.give(), cancel };
}

/** Looks at the project's threads at each change of its place's children and each nudge, while the place is live. */
async function watchPlace(
	tools: Tools,
	coordinator: CoordinatorId,
	place: WorkspaceId,
	nudge: Nudge,
	context: Context,
): Promise<void> {
	await tools.runtime.value.host.root(async (root) => {
		const held = await root.get(Workspace, { workspace: place });
		const children = await held.children.watch(root);
		let over = false;
		void until(held.state, (state) => state.kind === "failed" || state.kind === "ended", root).then(
			() => {
				over = true;
				nudge.give();
			},
			() => {},
		);
		try {
			children.start(async () => nudge.give());
			nudge.give();
			while (!over) {
				await nudge.taken(root);
				if (over) return;
				const seen = new Map<string, SeenSession>();
				for (const { workspace, name, presence } of held.children.value.rows) {
					if (presence.kind !== "present" || presence.summary === null) continue;
					// The sessions plugin's own summary, on the rows of its own kind; another kind's names no thread.
					const { run, busy, answeredAt } = presence.summary as SessionSummary;
					seen.set(workspace, { name, run, busy, answeredAt });
				}
				if (await lookAt(tools, { coordinator, place }, seen, root)) continue;
				// Something is still to be delivered: again after a while, or at the next change.
				await nudge.taken(root, RETRY_MS);
				nudge.give();
			}
		} finally {
			await children.stop();
		}
	}, context);
}

/** Compares every thread with its session's row in `seen` and carries out what changed; whether all of it went through. */
async function lookAt(
	tools: Tools,
	{ coordinator, place }: { readonly coordinator: CoordinatorId; readonly place: WorkspaceId },
	seen: ReadonlyMap<string, SeenSession>,
	context: Context,
): Promise<boolean> {
	const { store, things } = tools;
	const project = await store.project({ coordinator }, context);
	if (project === null) return true;
	const chat =
		project.chat !== "" && !project.paused && (await isLive(things, project.chat, context))
			? project.chat
			: undefined;
	const { items } = await store.threads.ofProject.page({ coordinator }, WHOLE, context);
	let done = true;
	for (const thread of items) {
		const { session } = thread;
		const now = seen.get(session);
		if (now === undefined) {
			if (await isArchived(things, session, context)) {
				// Archived by hand: out of the way until it is restored and works again.
				if (!thread.resolved) await store.update({ coordinator, session, resolved: true }, context);
			} else if (await hasLeft(tools, session, place, context)) {
				// Moved elsewhere: this project's agents reach it no longer.
				await store.dropThread({ coordinator, session }, context);
			}
			continue;
		}
		const { fields, report } = changeOf(thread, now);
		if (Object.keys(fields).length > 0) await store.update({ coordinator, session, ...fields }, context);
		if (report === "none" || chat === undefined) continue;
		try {
			await deliver(
				tools,
				{
					coordinator,
					chat,
					session,
					title: now.name,
					startedAt: thread.startedAt,
					since: thread.reportedAt,
					now,
					report,
				},
				context,
			);
		} catch (error) {
			if (context.abortSignal?.aborted === true) throw error;
			reportError(`projects: thread ${session}'s report was not delivered`, error, context);
			done = false;
		}
	}
	return done;
}

/** One report to bring: from thread `session` (`title`) to `chat`, what came after `since`. */
type Delivery = {
	readonly coordinator: CoordinatorId;
	readonly chat: SessionId;
	readonly session: SessionId;
	readonly title: string;
	readonly startedAt: number;
	readonly since: number;
	readonly now: SeenSession;
	readonly report: "added" | "answer" | "failure";
};

/** Brings a report to the chat and records it: placed once, however often this runs (its request id). */
async function deliver(
	{ store, runtime }: Tools,
	{ coordinator, chat, session, title, startedAt, since, now, report }: Delivery,
	context: Context,
): Promise<void> {
	const thread = { session, title };
	const from = { session, name: title };
	if (report === "failure") {
		const text = reportText(thread, { kind: "failed", reason: "" });
		const news = reportNews(thread, { kind: "failed" });
		const requestId = `failed:${session}:${now.answeredAt}:${since}`;
		await say(runtime, { to: chat, from, text, news, requestId }, context);
		await store.update({ coordinator, session, failureTold: true }, context);
		return;
	}
	const { answers } = await answersOf(runtime, session, READ_ENTRIES, context);
	if (report === "added") {
		const newest = answers.findLast(({ at }) => at <= now.answeredAt)?.text ?? "";
		const state = now.run === "busy" || now.busy > 0 ? "working" : now.run;
		const requestId = `added:${session}:${startedAt}`;
		const text = addedText(thread, state, newest);
		const news = addedNews(thread, state, newest);
		await say(runtime, { to: chat, from, text, news, requestId }, context);
		await store.update(
			{
				coordinator,
				session,
				unannounced: false,
				reportedAt: now.answeredAt,
				failureTold: state === "failed",
			},
			context,
		);
		return;
	}
	const fresh = answers.filter(({ at }) => at > since && at <= now.answeredAt);
	// Its answer further back than was read (much went on after it): the newest there is.
	const said = (fresh.length > 0 ? fresh : answers.slice(-1)).map(({ text }) => text).join("\n\n");
	const text = reportText(thread, { kind: "answered", text: said === "" ? "It finished without words." : said });
	const news = reportNews(thread, { kind: "answered", text: said });
	await say(runtime, { to: chat, from, text, news, requestId: `report:${session}:${now.answeredAt}` }, context);
	await store.update({ coordinator, session, reportedAt: now.answeredAt }, context);
}

/** Whether session `session` is archived (one removed for good is not: its rows go by themselves). */
async function isArchived(things: Reference<typeof Things>, session: SessionId, context: Context): Promise<boolean> {
	return (await things.archivedOf({ workspaces: [session] }, context))[0]?.archived === true;
}

/** Whether session `session`, not among place `place`'s children as last seen, is in another place now. */
async function hasLeft({ runtime }: Tools, session: SessionId, place: WorkspaceId, context: Context): Promise<boolean> {
	try {
		return (await placeOf(runtime, session, context)) !== place;
	} catch (error) {
		// Gone, or going: its rows go by themselves.
		if (context.abortSignal?.aborted === true) throw error;
		return false;
	}
}

/** Whether place `place` is there and not archived. */
async function isPlaceLive({ things }: Tools, place: WorkspaceId, context: Context): Promise<boolean> {
	return (await things.archivedOf({ workspaces: [place] }, context))[0]?.archived === false;
}

/** A nudge given any number of times and taken once: changes that come during a look fold into the next one. */
class Nudge {
	#given = false;
	#wake: (() => void) | undefined;

	/** Gives the nudge. */
	give(): void {
		this.#given = true;
		this.#wake?.();
	}

	/** Waits for a nudge and takes it; with `most`, at most that many milliseconds. */
	async taken(context: Context, most?: number): Promise<void> {
		const { promise, resolve } = Promise.withResolvers<void>();
		this.#wake = resolve;
		if (this.#given) resolve();
		const { context: waiting, cancel } = withCancel(context);
		try {
			const ends = [promise, untilAborted(waiting)];
			if (most !== undefined) ends.push(sleep(most, waiting).catch(() => {}));
			await Promise.race(ends);
			context.abortSignal?.throwIfAborted();
		} finally {
			cancel();
			this.#wake = undefined;
			this.#given = false;
		}
	}
}
