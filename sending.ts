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
import { projectsPlugin } from "./plugin.ts";

/** The server's host, read at each use: a registry's value is never kept. */
export type Runtime = { readonly value: ServerRuntime };

/** Who says something to a session: another session's agent, or the plugin itself. */
export type Sender = { readonly session: SessionId; readonly name: string } | "project";

/** Puts `text` in front of session `to`'s agent, after the run under way; the same `requestId` is placed once. */
export async function say(
	runtime: Runtime,
	{ to, from, text, requestId }: { to: SessionId; from: Sender; text: string; requestId: string },
	context: Context,
): Promise<void> {
	const author =
		from === "project"
			? ({ kind: "plugin", plugin: projectsPlugin.name, name: "Project" } as const)
			: ({ kind: "agent", session: from.session, name: from.name } as const);
	await runtime.value.host.root(async (root) => {
		const control = await root.get(SessionControl, { session: to });
		await control.send({ text, author, requestId, whenBusy: "followUp" }, root);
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
