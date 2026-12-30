// What changed about one thread, decided from what the store last knew and what its session's row says now. Pure: the
// follower (`follower.ts`) reads both and carries it out.
//
// A session's row says how its run stands and when its newest final answer was written. An answer newer than the last
// one reported is a report; so is a failure, once. A session added by hand is announced first, as it stands. A thread that starts working again after a pause has been answered:
// what it waited for is cleared, and a resolved one is open again.

import type { EpochMs } from "@earendil-works/pi-roam/v1";
import type { ThreadFlag, ThreadRun } from "./contract.ts";

/** What the store knows of a thread. */
export type KnownThread = {
	readonly title: string;
	readonly run: ThreadRun;
	readonly resolved: boolean;
	readonly reportedAt: EpochMs;
	readonly failureTold: boolean;
	readonly unannounced: boolean;
};

/** What a session's row says now. */
export type SeenSession = {
	readonly name: string;
	readonly run: "idle" | "busy" | "failed" | "stopped";
	readonly busy: number;
	readonly answeredAt: EpochMs;
};

/** The fields to store, and what to tell the coordinator. */
export type Change = {
	readonly fields: {
		title?: string;
		run?: ThreadRun;
		flag?: ThreadFlag;
		note?: string;
		link?: string;
		resolved?: boolean;
		failureTold?: boolean;
	};
	readonly report: "none" | "added" | "answer" | "failure";
};

/** What changed about thread `known` now that its session looks like `seen`. */
export function changeOf(known: KnownThread, seen: SeenSession): Change {
	const run = runOf(known, seen);
	const fields: Change["fields"] = {};
	if (seen.name !== known.title) fields.title = seen.name;
	let resolved = known.resolved;
	let failureTold = known.failureTold;
	if (run !== known.run) {
		fields.run = run;
		if (run === "working") {
			Object.assign(fields, { flag: "none", note: "", link: "", failureTold: false } satisfies Change["fields"]);
			failureTold = false;
			if (resolved) fields.resolved = false;
			resolved = false;
		}
	}
	const report = resolved
		? "none"
		: known.unannounced
			? "added"
			: run === "working"
				? "none"
				: seen.answeredAt > known.reportedAt
					? "answer"
					: run === "failed" && !failureTold
						? "failure"
						: "none";
	return { fields, report };
}

/** How the thread's run stands: a session that never ran is still starting, as the store has it. */
function runOf(known: KnownThread, seen: SeenSession): ThreadRun {
	if (seen.run === "busy" || seen.busy > 0) return "working";
	if (seen.run === "idle" && seen.answeredAt === 0) return known.run;
	return seen.run;
}
