// The plugin on the server: the coordinator kind (`thingServer`) over its store, the making of its sessions
// (`coordination.ts`) and the follower that brings the threads' news to the chat (`follower.ts`).
//
// The things layer admits the caller by their rung; which of the project's agents may do what is decided here by the
// session that calls: the chat's agents run the threads and may change the goal and instructions, a thread flags
// itself, and any session of the project keeps notes.

import {
	type Caller,
	type Ctx,
	defineFacet,
	forbidden,
	type PiRoamPrincipal,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, thingServer } from "@earendil-works/pi-roam/v1/server";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { type Brief, CoordinatorKind, type ProjectRole } from "./contract.ts";
import { Coordination, paused, serveCoordination, WHOLE } from "./coordination.ts";
import { serveFollower } from "./follower.ts";
import { answersOf, say, stop } from "./sending.ts";
import { ProjectsStore, serveStore, shownThread } from "./store.ts";

/** What a coordinator whose rows are gone shows for the moment it is still held. */
const NO_BRIEF: Brief = { goal: "", instructions: "", paused: false, parallel: 1, chat: null };

export default defineFacet((host, self) => {
	serveStore(host);
	serveCoordination(host);
	serveFollower(host);
	self.contribute(SessionRemoved, async (session, ctx) => {
		await (await ctx.get(ProjectsStore, {})).forgetSession({ session }, ctx);
	});
	thingServer(host, CoordinatorKind, {
		implement: ({ thing: coordinator, caller, self }) => {
			const store = self.get(ProjectsStore, {});
			const coordination = self.get(Coordination, {});
			const runtime = self.registry(ServerRuntime);
			const project = () => self.liveQuery(store.projects.one, { coordinator }, { first: 1 });
			const threads = () => self.liveQuery(store.threads.ofProject, { coordinator }, { first: WHOLE });
			/** Refuses an agent that isn't the chat's; people passed their rung. */
			const asCoordinator = async (ctx: Ctx<PiRoamPrincipal>) => {
				const row = await store.project({ coordinator }, ctx);
				if (row === null) throw forbidden("projects: this project coordinator is gone");
				if (caller.kind === "agent" && caller.session !== row.chat)
					throw forbidden("projects: only the project's coordinator, the agent of its chat, may do this");
				return row;
			};
			/** The thread `session` of this project; refused for any other session. */
			const threadOf = async (session: SessionId, ctx: Ctx<PiRoamPrincipal>) => {
				const thread = await store.thread({ coordinator, session }, ctx);
				if (thread === null) throw forbidden(`projects: ${session} is no thread of this project`);
				return thread;
			};
			return {
				brief: () =>
					self.derive([project()], ([{ rows }]) => {
						const row = rows[0];
						if (row === undefined) return NO_BRIEF;
						const { goal, instructions, paused, parallel, chat } = row;
						return { goal, instructions, paused, parallel, chat: chat === "" ? null : chat };
					}),
				threads: () => self.derive([threads()], ([{ rows }]) => rows.map(shownThread)),
				notes: () =>
					self.derive([self.liveQuery(store.notes.ofProject, { coordinator }, { first: WHOLE })], ([{ rows }]) => [
						...rows,
					]),
				role: () =>
					self.derive([project(), threads()], ([{ rows: projects }, { rows }]) =>
						roleOf(caller, projects[0]?.chat, rows),
					),
				openChat: (_args, ctx) => coordination.chat({ coordinator }, ctx),
				setGoal: async ({ goal }, ctx) => {
					await asCoordinator(ctx);
					return store.set({ coordinator, goal }, ctx);
				},
				setInstructions: async ({ instructions }, ctx) => {
					await asCoordinator(ctx);
					return store.set({ coordinator, instructions }, ctx);
				},
				setParallel: ({ parallel }, ctx) => store.set({ coordinator, parallel }, ctx),
				setPaused: async ({ paused }, ctx) => {
					await store.set({ coordinator, paused }, ctx);
					if (!paused) return null;
					const row = await store.project({ coordinator }, ctx);
					const { items } = await store.threads.ofProject.page({ coordinator }, WHOLE, ctx);
					const working = items.filter(({ run }) => run === "working").map(({ session }) => session);
					const sessions = row === null || row.chat === "" ? working : [row.chat, ...working];
					// Every one is asked to stop, whatever becomes of the others; then the first failure is said.
					const asked = await Promise.allSettled(sessions.map((session) => stop(runtime, session, ctx)));
					const failed = asked.find((result) => result.status === "rejected");
					if (failed !== undefined) throw failed.reason;
					return null;
				},
				remember: ({ name, text }, ctx) => store.putNote({ coordinator, name, text }, ctx),
				forget: async ({ name }, ctx) => ({ forgotten: await store.dropNote({ coordinator, name }, ctx) }),
				resolveThread: async ({ session, resolved }, ctx) => {
					await asCoordinator(ctx);
					await threadOf(session, ctx);
					return store.update({ coordinator, session, resolved }, ctx);
				},
				startThread: async (args, ctx) => {
					await asCoordinator(ctx);
					return coordination.start({ coordinator, ...args }, ctx);
				},
				messageThread: async ({ session, message, call }, ctx) => {
					const { chat, paused: held } = await asCoordinator(ctx);
					await threadOf(session, ctx);
					if (held) throw paused();
					if (chat === "") throw forbidden("projects: this project has no chat");
					const from = { session: chat, name: "Project coordinator" };
					await say(runtime, { to: session, from, text: message, requestId: `message:${call}` }, ctx);
					return null;
				},
				stopThread: async ({ session }, ctx) => {
					await asCoordinator(ctx);
					await threadOf(session, ctx);
					return stop(runtime, session, ctx);
				},
				readThread: async ({ session, entries }, ctx) => {
					await asCoordinator(ctx);
					await threadOf(session, ctx);
					return answersOf(runtime, session, entries, ctx);
				},
				flagThread: async ({ flag, note, link }, ctx) => {
					if (caller.kind !== "agent") throw forbidden("projects: a thread flags itself");
					await threadOf(caller.session, ctx);
					return store.update({ coordinator, session: caller.session, flag, note, link }, ctx);
				},
			};
		},
		making: async ({ thing: coordinator, workspace: place, input, by }, ctx) => {
			// The kind is people's to make: its threads are made for its maker.
			if (by.kind !== "person") throw forbidden("projects: a person makes a project coordinator");
			const { goal = "", instructions = "" } = input;
			const store = await ctx.get(ProjectsStore, {});
			await store.start({ coordinator, place, owner: by.person, goal, instructions }, ctx);
		},
		made: async ({ thing: coordinator }, ctx) => {
			await (await ctx.get(Coordination, {})).chat({ coordinator }, ctx);
		},
		deleted: async (coordinator, ctx) => {
			await (await ctx.get(ProjectsStore, {})).clear({ coordinator }, ctx);
		},
	});
});

/** What `caller`'s session is to the project; anyone who is no agent is a member. */
function roleOf(
	caller: Caller,
	chat: SessionId | "" | undefined,
	threads: readonly { readonly session: SessionId }[],
): ProjectRole {
	if (caller.kind !== "agent") return "member";
	if (caller.session === chat) return "coordinator";
	return threads.some(({ session }) => session === caller.session) ? "thread" : "member";
}
