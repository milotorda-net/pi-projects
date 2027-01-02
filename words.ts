// What the server says to the project's agents: a thread's report to the coordinator, and the project's first message.
// Plain English, never messages: only models read it. Beside a report's text goes what the chat's card draws of it
// (`ThreadNews`): the same facts, its words as the thread wrote them.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ThreadNews, ThreadRun } from "./contract.ts";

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

/** A report as the chat draws it: what the thread answered (`""`: it finished without words), or that its run failed. */
export function reportNews(
	{ session, title }: { readonly session: SessionId; readonly title: string },
	outcome: { readonly kind: "answered"; readonly text: string } | { readonly kind: "failed" },
): ThreadNews {
	const answer = outcome.kind === "answered" ? outcome.text : "";
	return { thread: session, title, added: false, state: outcome.kind, ...drawn(answer) };
}

/** That a person added a session as a thread, as the chat draws it (see `addedText`). */
export function addedNews(
	{ session, title }: { readonly session: SessionId; readonly title: string },
	state: ThreadRun,
	answer: string,
): ThreadNews {
	return { thread: session, title, added: true, state, ...drawn(answer) };
}

/** As much of `answer` as the model reads, unescaped, and whether that is less than all. */
function drawn(answer: string): Pick<ThreadNews, "answer" | "cut"> {
	return { answer: answer.slice(0, REPORT_MAX), cut: answer.length > REPORT_MAX };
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
