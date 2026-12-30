// Making a session that is there already a thread of the project, on the server: it is right below the project (moved
// there first, by Pi's own move), it isn't the project's chat, and a person adds only a session they may write to. The
// coordinator reads what a thread answers and writes to it, so adding one hands that on.

import {
	type Caller,
	type Ctx,
	callerKeyOf,
	forbidden,
	type PiRoamPrincipal,
	type SessionId,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type ServerRuntime, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { messages } from "./messages.ts";

/**
 * The name of session `session`, once `caller` may make it a thread of the project at `place` whose chat is `chat`;
 * refused otherwise.
 */
export async function addable(
	runtime: { readonly value: ServerRuntime },
	{ session, place, chat }: { session: SessionId; place: WorkspaceId; chat: SessionId | "" },
	caller: Caller,
	context: Ctx<PiRoamPrincipal>,
): Promise<string> {
	if (session === chat) throw forbidden("projects: the project's chat is no thread of it");
	return runtime.value.host.root(async (root) => {
		// First, so that a refusal tells nothing of a session they don't reach.
		const access = await root.get(SessionAccess, { session, callerKey: callerKeyOf(caller) });
		if (access.answer.value?.ticks.includes("send") !== true)
			throw forbidden(`projects: may not write to ${session}`, { message: messages.message("refusedSession") });
		const held = await root.get(Workspace, { workspace: session });
		const { kind, name, parent } = await until(held.info, () => true, root);
		if (kind !== SessionWorkspace.name || parent !== place)
			throw forbidden(`projects: ${session} is no session of this project`, {
				message: messages.message("refusedElsewhere"),
			});
		return name;
	}, context);
}
