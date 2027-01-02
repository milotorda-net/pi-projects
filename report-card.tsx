// A thread's news in the project's chat (`ThreadNews`), the body of its message: the transcript draws the bubble and, as
// its sender, the thread's title; this draws how the thread stands, its answer and the way to the thread. The words are
// anyone's text: HTML in them shows as written (but for a few plain formatting tags Markdown draws, `<kbd>`) and no
// picture loads by itself. An entry's data is not checked on its way here: one this version can't read says so, and the
// chat stays.

import { imageLinks, Markdown, type MarkdownHeadingProps } from "@earendil-works/elanor-markdown/react";
import { ButtonLink, Heading, Message, Text } from "@earendil-works/elanor-react";
import { checkValue } from "@earendil-works/pi-roam/v1";
import { useLinks, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { EntryRendererProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { ThreadNews } from "./contract.ts";
import { messages } from "./messages.ts";
import { useOpenBeside } from "./overview.tsx";
import styles from "./projects.module.css";

/** How a thread stands, in words. */
const STATES = {
	answered: "finished",
	failed: "failed",
	working: "groupWorking",
	idle: "groupIdle",
	stopped: "stopped",
} as const satisfies Record<ThreadNews["state"], string>;

/** An answer's headings, smaller than a page's: they stand in a message. */
const HEADINGS = { 1: 5, 2: 6, 3: 6, 4: 6, 5: 6, 6: 6 } as const;

/** How an answer's parts are drawn: one object, so that no block is drawn anew. */
const PARTS = {
	...imageLinks,
	heading: ({ depth, children }: MarkdownHeadingProps) => (
		<Heading dir="auto" level={HEADINGS[depth]} size={HEADINGS[depth]}>
			{children}
		</Heading>
	),
};

/** A thread's news (see the file's head). */
export function ReportCard({ entry }: EntryRendererProps<ThreadNews>) {
	const { t } = useMessages(messages);
	if (checkValue(ThreadNews, entry.data) !== undefined)
		return <Text className={styles.quiet}>{t("reportUnreadable")}</Text>;
	return <Card news={entry.data} />;
}

function Card({ news }: { readonly news: ThreadNews }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const { thread, title, added, state, answer, cut } = news;
	const openBeside = useOpenBeside(thread);
	const stands = t(STATES[state]);
	return (
		<div className={styles.report} data-projects-report={state}>
			<span className={styles.reportState}>{added ? `${t("added")} · ${stands}` : stands}</span>
			{answer === "" ? (
				<Text className={styles.quiet}>
					{t(added ? "notAnswered" : state === "failed" ? "reportFailed" : "reportWordless")}
				</Text>
			) : (
				<Message.Text className={styles.reportText} showLessLabel={t("showLess")} showMoreLabel={t("showMore")}>
					<Markdown breaks components={PARTS} text={answer} />
				</Message.Text>
			)}
			{cut ? <Text className={styles.quiet}>{t("reportCut")}</Text> : null}
			<ButtonLink
				// A chat has many of these: each says whose it is.
				aria-label={`${t("openThread")}: ${title}`}
				className={styles.save}
				data-projects-report-open=""
				density="compact"
				hierarchy="secondary"
				href={links.href({ kind: "workspace", workspace: thread })}
				onClick={openBeside}
			>
				{t("openThread")}
			</ButtonLink>
		</div>
	);
}
