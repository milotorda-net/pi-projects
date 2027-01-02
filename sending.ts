// Acting on the project's sessions as the server, through the sessions plugin's `SessionControl`, which takes the server
// alone: the kind's methods and the follower decided whom it acts for.

import {
	type Context,
	type Reference,
	type SessionId,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { type ControlAnswer, SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { type ThreadNews, ThreadNewsEntry } from "./contract.ts";
import { projectsPlugin } from "./plugin.ts";

/** The server's host, read at each use: a registry's value is never kept. */
export type Runtime = { readonly value: ServerRuntime };

/**
 * Who says something to a session: another session's agent, the plugin itself, or the plugin bringing the news of a
 * thread, signed with its title. A Stop drops an agent's message that waits behind the run, as its sender can send it
 * again; nobody sends a thread's news again, and a plugin's input is kept for the next run.
 */
export type Sender = { readonly session: SessionId; readonly name: string } | { readonly newsOf: string } | "project";

/**
 * Puts `text` in front of session `to`'s agent, after the run under way; the same `requestId` is placed once. With
 * `news` people see that as a card in place of the text, which the agent reads all the same.
 */
export async function say(
	runtime: Runtime,
	{
		to,
		from,
		text,
		news,
		requestId,
	}: { to: SessionId; from: Sender; text: string; news?: ThreadNews; requestId: string },
	context: Context,
): Promise<void> {
	const author =
		from === "project" || "newsOf" in from
			? ({
					kind: "plugin",
					plugin: projectsPlugin.name,
					name: from === "project" ? "Project" : from.newsOf,
				} as const)
			: ({ kind: "agent", session: from.session, name: from.name } as const);
	await runtime.value.host.root(async (root) => {
		const control = await root.get(SessionControl, { session: to });
		const entry = news === undefined ? {} : { entry: { kind: ThreadNewsEntry.kind, data: news } };
		await control.send({ text, author, requestId, whenBusy: "followUp", ...entry }, root);
	}, context);
}

/** Session `session`'s final answers among its newest `entries` entries, and whether it works now. */
export function answersOf(
	runtime: Runtime,
	session: SessionId,
	entries: number,
	context: Context,
): Promise<ControlAnswer> {
	return runtime.value.host.root(
		async (root) => (await root.get(SessionControl, { session })).answer({ entries }, root),
		context,
	);
}

/** Stops what session `session`'s agent does now. */
export function stop(runtime: Runtime, session: SessionId, context: Context): Promise<{ stopped: boolean }> {
	return runtime.value.host.root(
		async (root) => (await root.get(SessionControl, { session })).stop({}, root),
		context,
	);
}

/** The place session `session` is right below now. */
export function placeOf(runtime: Runtime, session: SessionId, context: Context): Promise<WorkspaceId | null> {
	return runtime.value.host.root(async (root) => {
		const held = await root.get(Workspace, { workspace: session });
		return (await until(held.info, () => true, root)).parent;
	}, context);
}

/** Whether session `session` is there and not archived. */
export async function isLive(things: Reference<typeof Things>, session: SessionId, context: Context): Promise<boolean> {
	return (await things.archivedOf({ workspaces: [session] }, context))[0]?.archived === false;
}
