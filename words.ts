// What the server says to the project's agents: a thread's report to the coordinator, and the project's first message.
// Plain English, never messages: only models read it.

import type { SessionId } from "@earendil-works/pi-roam/v1";

/** How much of one report reaches the coordinator: it reads the rest with the `read` tool. */
export const REPORT_MAX = 8_000;

/** `text` with what markup reads escaped: names and answers are anyone's text. */
function escaped(text: string): string {
	return text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

/** A thread's report: what it answered (its end left out past `REPORT_MAX`), or that its run failed. */
export function reportText(
	thread: { readonly session: SessionId; readonly title: string },
	outcome: { readonly kind: "answered"; readonly text: string } | { readonly kind: "failed"; readonly reason: string },
): string {
	const head = `<thread-report thread="${thread.session}" title="${escaped(thread.title)}" state="${outcome.kind}">`;
	const body =
		outcome.kind === "failed"
			? `Its run failed${outcome.reason === "" ? "" : `: ${escaped(outcome.reason)}`}.`
			: cut(outcome.text);
	return `${head}\n${body}\n</thread-report>`;
}

/** That a person added a session as a thread: how it stands, and its newest answer (`""`: none yet). */
export function addedText(
	thread: { readonly session: SessionId; readonly title: string },
	state: "working" | "idle" | "failed" | "stopped",
	answer: string,
): string {
	const head = `<thread-added thread="${thread.session}" title="${escaped(thread.title)}" state="${state}">`;
	return `${head}\n${answer === "" ? "It has not answered anything yet." : cut(answer)}\n</thread-added>`;
}

/** `text` escaped, its end left out past `REPORT_MAX`. */
function cut(text: string): string {
	return text.length <= REPORT_MAX
		? escaped(text)
		: `${escaped(text.slice(0, REPORT_MAX))}\n[cut: read the rest with the read tool]`;
}

/** The first message of a project made with a goal: look around, then propose. */
export const FIRST_MESSAGE =
	"This project was just set up with the goal in your project section. Take a short look at its folder to understand " +
	"what is there, then propose up to three first threads that move the goal forward, one line each. Start none of " +
	"them yet: ask which to start.";
