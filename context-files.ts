// The project's context files on the server: files and folders of the machine its sessions work on, linked by their full
// path, so what the agents read is always the file as it is now. A path is linked by who may use that machine, and only
// while it is there; one that goes missing later stays linked, and the overview says so.

import {
	type Caller,
	type Context,
	type Ctx,
	checkValue,
	forbidden,
	type PiRoamPrincipal,
	type Reference,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing, type Things } from "@earendil-works/pi-roam/v1/server";
import {
	checkMachine,
	type MachineKeep,
	machineAnswer,
	reachMachine,
} from "@earendil-works/pi-roam/v1/server/environments";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { type ContextFile, ContextPath } from "./contract.ts";
import { messages } from "./messages.ts";

/** Where the sessions made in `place` work: their machine, and their folder unless each gets a new one. */
export async function startOf(
	place: WorkspaceId,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<{ machine: MachineId; folder?: string }> {
	const start = (await nearestDefaults(place, ctx)).location;
	if (start === null) return { machine: await thisDevice(ctx) };
	return start.kind === "folder" ? { ...start.location } : { machine: start.machine };
}

/** This device's machine; refused where there is none. */
async function thisDevice(ctx: Ctx<PiRoamPrincipal>): Promise<MachineId> {
	const device = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value;
	if (device === "") throw forbidden("projects: this project has no machine to work on");
	// This device's one thing implements the machine interface.
	return device as MachineId;
}

/** What `path` names on `machine`, links resolved, for `caller` acting at `workspace`; refused when nothing is there. */
export async function linked(
	{ things, keep }: { readonly things: Reference<typeof Things>; readonly keep: MachineKeep },
	{ workspace, machine, path }: { workspace: WorkspaceId; machine: MachineId; path: string },
	caller: Caller,
	context: Context,
): Promise<Pick<ContextFile, "path" | "machine" | "kind">> {
	checkMachine(machine, caller, await machineAnswer(things, workspace, machine, caller, context));
	const missing = () =>
		forbidden(`projects: nothing is at ${path}`, { message: messages.message("refusedMissing", path) });
	const at = await reachMachine(things, keep, workspace, machine, context);
	if (at === undefined) throw missing();
	const real = await at.env.canonicalPath(path, context);
	if (!real.ok) throw missing();
	const info = await at.env.fileInfo(real.value, context);
	if (!info.ok) throw missing();
	// A link may lead to a path longer than a prompt should carry.
	checkValue(ContextPath, real.value);
	return { path: real.value, machine, kind: info.value.kind === "directory" ? "folder" : "file" };
}
