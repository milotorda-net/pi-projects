// The overview's groups: what a thread needs from the person comes first.

import type { Thread } from "./contract.ts";

/** The groups in the order the overview shows them. */
export const GROUPS = ["review", "waiting", "working", "idle", "resolved"] as const;

/** One of the overview's groups (see `GROUPS`). */
export type Group = (typeof GROUPS)[number];

/** The group of `thread`: a failed one waits on the person, as one that asked for an answer. */
export function groupOf({ run, flag, resolved }: Pick<Thread, "run" | "flag" | "resolved">): Group {
	if (resolved) return "resolved";
	if (run === "working") return "working";
	if (run === "failed" || flag === "answer") return "waiting";
	return flag === "review" ? "review" : "idle";
}

/** How many of `threads` need the person: to answer, to look into a failure, or to review. */
export function waitingOnPerson(threads: readonly Thread[]): number {
	return threads.filter((thread) => groupOf(thread) === "waiting" || groupOf(thread) === "review").length;
}
