// The work of the coordinator kind's methods on the server (`Coordination`): making the project's chat and its threads.
// Both are ordinary sessions right below the project, made for the person who made the coordinator (they are Admin of
// them), so they start from the project's session defaults like any session there. That person must still be allowed to
// make sessions in the project when one is made.
//
// One at a time per project: two callers asking for the chat at once get one chat, and two threads started at once
// both count against the limit.

import {
	type Context,
	type Ctx,
	callerKeyOf,
	type FacetHost,
	forbidden,
	invalid,
	method,
	obj,
	opt,
	type PersonId,
	type PiRoamPrincipal,
	reportError,
	SessionId,
	sessionOf,
	str,
	TypedPath,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, OneThing, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { checkMachine, machineAnswer } from "@earendil-works/pi-roam/v1/server/environments";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { CoordinatorId, messages } from "./contract.ts";
import { projectsPlugin } from "./plugin.ts";
import { isLive, say } from "./sending.ts";
import { ProjectsStore } from "./store.ts";
import { FIRST_MESSAGE } from "./words.ts";

/** Makes the project's sessions (server code of this plugin): see the file's head. */
export const Coordination = projectsPlugin.local("coordination", {
	version: 1,
	params: {},
	members: {
		/** The project's chat: the one there, else a new one, which gets the first message when there is a goal. */
		chat: method(obj({ coordinator: CoordinatorId }), obj({ session: SessionId })),
		/** Starts a thread on `task` for the project's chat; `folder` a folder on the project's machine. */
		start: method(
			obj({ coordinator: CoordinatorId, title: str(), task: str(), folder: opt(TypedPath), call: str() }),
			obj({ session: SessionId }),
		),
	},
});

/** Serves `Coordination` on `host`. */
export function serveCoordination(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Coordination, (_params, self) => {
		const store = self.get(ProjectsStore, {});
		const things = self.get(Things, {});
		const runtime = self.registry(ServerRuntime);
		/** Each project's work under way; the next waits for it. */
		const turns = new Map<CoordinatorId, Promise<unknown>>();
		const inTurn = <T>(coordinator: CoordinatorId, work: () => Promise<T>): Promise<T> => {
			const run = (turns.get(coordinator) ?? Promise.resolve()).then(work, work);
			const settled = run.then(
				() => {},
				() => {},
			);
			turns.set(coordinator, settled);
			void settled.then(() => {
				if (turns.get(coordinator) === settled) turns.delete(coordinator);
			});
			return run;
		};
		const projectOf = async (coordinator: CoordinatorId, ctx: Context) => {
			const project = await store.project({ coordinator }, ctx);
			if (project === null) throw invalid("args", "projects: this project coordinator is gone");
			return project;
		};
		/** Refuses to make a session in `place` for `owner` once they may make none there. */
		const checkOwner = async (place: WorkspaceId, owner: PersonId, ctx: Context) => {
			const callerKey = callerKeyOf({ kind: "person", person: owner });
			const answer = await things.answerOf({ workspace: place, thing: place, callerKey }, ctx);
			if (answer?.makes?.includes(SessionWorkspace.name) !== true)
				throw forbidden("projects: the person this project works for may no longer make sessions in it");
		};
		return {
			chat: ({ coordinator }, ctx) =>
				inTurn(coordinator, async () => {
					const project = await projectOf(coordinator, ctx);
					if (project.chat !== "" && (await isLive(things, project.chat, ctx))) return { session: project.chat };
					await checkOwner(project.place, project.owner, ctx);
					const name = messages
						.in(undefined)
						.render(messages.message("chatName", await nameOf(runtime, project.place, ctx)));
					const by = { kind: "person", person: project.owner } as const;
					const made = await makeWorkspace(
						things,
						SessionWorkspace,
						{ workspace: project.place, name, input: {}, by },
						ctx,
					);
					const session = sessionOf(made.workspace);
					await store.set({ coordinator, chat: session }, ctx);
					// The chat is there either way: a first message that can't be placed (no model yet) is only said.
					if (project.goal !== "" && !project.paused)
						await say(
							runtime,
							{ to: session, from: "project", text: FIRST_MESSAGE, requestId: "first" },
							ctx,
						).catch((error: unknown) => reportError("projects: the first message was not placed", error, ctx));
					return { session };
				}),
			start: ({ coordinator, title, task, folder, call }, ctx) =>
				inTurn(coordinator, async () => {
					const known = await store.startedBy({ coordinator, call }, ctx);
					if (known !== null) return { session: known };
					const project = await projectOf(coordinator, ctx);
					if (project.paused) throw paused();
					if (project.chat === "") throw forbidden("projects: this project has no chat");
					const own = await store.threads.ofProject.page({ coordinator }, WHOLE, ctx);
					const working = own.items.filter(({ run, resolved }) => run === "working" && !resolved).length;
					if (working >= project.parallel)
						throw forbidden(
							`projects: ${working} threads work now, as many as this project allows at once: wait for a report, ` +
								"or send this to a thread already working in that area",
						);
					await checkOwner(project.place, project.owner, ctx);
					const location =
						folder === undefined
							? undefined
							: { machine: await machineFor(project.chat, project.place, ctx), folder };
					const made = await makeWorkspace(
						things,
						SessionWorkspace,
						{
							workspace: project.place,
							name: title,
							input: location === undefined ? {} : { location: { kind: "folder", location } },
							by: { kind: "person", person: project.owner },
						},
						ctx,
					);
					const session = sessionOf(made.workspace);
					// Before its task: the thread's worker reads its role as it starts.
					await store.add({ coordinator, session, call, title }, ctx);
					const from = { session: project.chat, name: await nameOf(runtime, project.chat, ctx) };
					try {
						await say(runtime, { to: session, from, text: task, requestId: `start:${call}` }, ctx);
					} catch (error) {
						await store.update({ coordinator, session, run: "failed", failureTold: true }, ctx);
						throw error;
					}
					return { session };
				}),
		};
	});
}

/** The most threads one read takes: a project's whole list, far above what one collects. */
export const WHOLE = 1_000;

/** The refusal while a project is paused. */
export function paused() {
	return forbidden("projects: this project is paused; a person resumes it in the project's settings", {
		message: messages.message("refusedPaused"),
	});
}

/** The name of workspace `workspace` now. */
async function nameOf(
	runtime: { readonly value: ServerRuntime },
	workspace: WorkspaceId,
	context: Context,
): Promise<string> {
	return runtime.value.host.root(async (root) => {
		const held = await root.get(Workspace, { workspace });
		return (await until(held.info, () => true, root)).name;
	}, context);
}

/**
 * The machine a thread's own folder is on: the one the project's sessions start on, where the agents of chat `chat`
 * must be allowed to work themselves (a thread never reaches further than the coordinator that starts it).
 */
async function machineFor(chat: SessionId, place: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<MachineId> {
	const start = (await nearestDefaults(place, ctx)).location;
	const machine =
		start === null ? await thisDevice(ctx) : start.kind === "folder" ? start.location.machine : start.machine;
	const caller = { kind: "agent", session: chat } as const;
	checkMachine(machine, caller, await machineAnswer(await ctx.get(Things, {}), chat, machine, caller, ctx));
	return machine;
}

/** This device's machine; refused where there is none. */
async function thisDevice(ctx: Ctx<PiRoamPrincipal>): Promise<MachineId> {
	const device = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value;
	if (device === "") throw forbidden("projects: no machine for this thread's folder");
	// This device's one thing implements the machine interface.
	return device as MachineId;
}
