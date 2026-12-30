// The line in Pi's Move dialog for a session moved into a coordinated project: it becomes one of the project's threads.
// Offered, on at first, only where the project itself has a coordinator the mover may edit. The dialog says beside it
// what the move takes from the session.

import {
	type Context,
	forbidden,
	type Host,
	idOf,
	type PiRoamPrincipal,
	type Reference,
	sessionOf,
	ThingsList,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { MoveOption } from "@earendil-works/pi-roam/v1/web";
import { type CoordinatorId, CoordinatorKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** The move option (see the file's head). */
export const movedIsThread: MoveOption = {
	kinds: [SessionWorkspace.name],
	offer: async ({ workspace, to, host }, context) => {
		const thing = await coordinatorAt(host, to, context);
		if (thing === undefined) return undefined;
		const at = { workspace: to, thing };
		if (!(await held(host, at, async (ref) => withTicks(ref, "edit") !== undefined, context))) return undefined;
		return {
			label: messages.message("moveAddsThread"),
			byDefault: true,
			run: (ctx) =>
				held(
					host,
					at,
					async (ref) => {
						// Edit may be gone since the offer.
						const edit = withTicks(ref, "edit");
						if (edit === undefined)
							throw forbidden(`projects: may not edit ${thing} any more`, {
								message: messages.message("refusedEdit"),
							});
						await edit.addThread({ session: sessionOf(workspace) }, ctx);
					},
					ctx,
				),
		};
	},
};

/** The coordinator living in `place` itself, if the reader is let in on it. */
async function coordinatorAt(
	host: Host<PiRoamPrincipal>,
	place: WorkspaceId,
	context: Context,
): Promise<CoordinatorId | undefined> {
	const things = await host.get(ThingsList, { workspace: place, kind: CoordinatorKind.name, from: "" }, context);
	try {
		// The list is sent only while followed: one look, then let go.
		const watch = await things.list.watch(context);
		const row = watch.value.rows.findLast(({ from, hidden, letIn }) => from === null && !hidden && letIn);
		await watch.stop();
		return row === undefined ? undefined : idOf(CoordinatorKind, row);
	} finally {
		things.release();
	}
}

/** What `use` makes of the coordinator, held for the call. */
async function held<T>(
	host: Host<PiRoamPrincipal>,
	params: { readonly workspace: WorkspaceId; readonly thing: CoordinatorId },
	use: (coordinator: Reference<typeof CoordinatorKind.contract>) => Promise<T>,
	context: Context,
): Promise<T> {
	const ref = await host.get(CoordinatorKind.contract, params, context);
	try {
		return await use(ref);
	} finally {
		ref.release();
	}
}
