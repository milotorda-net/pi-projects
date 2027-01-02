// The coordinator's view: the project at a glance. A bar with the way to the project's chat, then its tabs: the threads
// grouped by what they need from the person (then the project's other sessions, to add as threads), its context files,
// its memory, and its settings.

import { Button, Tabs, Text } from "@earendil-works/elanor-react";
import { type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	type Access,
	ErrorLine,
	type ThingViewProps,
	useAction,
	useLinks,
	useMessages,
	useNarrowViewport,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { type MouseEvent, memo, useMemo } from "react";
import { ContextFiles } from "./context-tab.tsx";
import type { CoordinatorKind, Note, Thread } from "./contract.ts";
import { GROUPS, type Group, groupOf } from "./groups.ts";
import { messages } from "./messages.ts";
import { type OverviewTab, tabOf } from "./overview-route.ts";
import { ProjectSettings } from "./project-settings.tsx";
import styles from "./projects.module.css";
import { ThreadPane, useProjectSide } from "./thread-pane.tsx";

/** What the view reads. */
export const OVERVIEW_READ = ["brief", "threads", "notes", "context"] as const;

/** What a person who may edit the project can do. */
export type Edit = Access<typeof CoordinatorKind.contract, "edit">;

/** The project at a glance (see the file's head). */
export function Overview({
	workspace,
	held,
	route,
}: ThingViewProps<typeof CoordinatorKind, typeof OVERVIEW_READ, OverviewTab>) {
	const { t } = useMessages(messages);
	const { brief, threads, notes, context } = held.data;
	const edit = held.can.edit;
	return (
		<div className={styles.overview} data-projects-overview={route.value}>
			<div className={styles.bar}>
				<Text className={styles.goal}>{brief.paused ? t("pausedLine") : brief.goal}</Text>
				<OpenChat chat={brief.chat} edit={edit} />
			</div>
			<Tabs.Root
				onValueChange={(value) => {
					const tab = tabOf(value);
					if (tab !== undefined) route.replace(tab);
				}}
				value={route.value}
			>
				<Tabs.List>
					<Tabs.Tab value="threads">{t("threads")}</Tabs.Tab>
					<Tabs.Tab value="context">{t("context")}</Tabs.Tab>
					<Tabs.Tab value="memory">{t("memory")}</Tabs.Tab>
					<Tabs.Tab value="settings">{t("settings")}</Tabs.Tab>
					<Tabs.Indicator />
				</Tabs.List>
				<Tabs.Panel className={styles.panel} value="threads">
					<Threads edit={edit} threads={threads} />
					{edit === undefined ? null : (
						<OtherSessions chat={brief.chat} edit={edit} threads={threads} workspace={workspace} />
					)}
				</Tabs.Panel>
				<Tabs.Panel className={styles.panel} value="context">
					<ContextFiles edit={edit} files={context} workspace={workspace} />
				</Tabs.Panel>
				<Tabs.Panel className={styles.panel} value="memory">
					<Memory edit={edit} notes={notes} />
				</Tabs.Panel>
				<Tabs.Panel className={styles.panel} value="settings">
					<ProjectSettings brief={brief} edit={edit} />
				</Tabs.Panel>
			</Tabs.Root>
		</div>
	);
}

/** The way to the project's chat, made anew when it is gone; a reader gets there while there is one. */
function OpenChat({ chat, edit }: { readonly chat: SessionId | null; readonly edit: Edit | undefined }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const action = useAction(edit);
	const open = async () => {
		if (edit === undefined) {
			if (chat !== null) links.open({ kind: "workspace", workspace: chat });
			return;
		}
		const opened = await action.run((ctx) => edit.openChat({}, ctx));
		if (opened.kind === "done") links.open({ kind: "workspace", workspace: opened.value.session });
	};
	if (edit === undefined && chat === null) return null;
	return (
		<>
			<Button data-projects-chat="" density="compact" hierarchy="primary" onClick={open} pending={action.pending}>
				{t("openChat")}
			</Button>
			<ErrorLine text={action.error} />
		</>
	);
}

/** Each group's heading. */
const HEADINGS = {
	review: "groupReview",
	waiting: "groupWaiting",
	working: "groupWorking",
	idle: "groupIdle",
	resolved: "groupResolved",
} as const satisfies Record<Group, string>;

/** The threads by group, the groups with none left out. */
function Threads({ threads, edit }: { readonly threads: readonly Thread[]; readonly edit: Edit | undefined }) {
	const { t } = useMessages(messages);
	const groups = useMemo(
		() =>
			GROUPS.map((group) => ({ group, rows: threads.filter((thread) => groupOf(thread) === group) })).filter(
				({ rows }) => rows.length > 0,
			),
		[threads],
	);
	if (groups.length === 0) return <Text className={styles.quiet}>{t("noThreads")}</Text>;
	return groups.map(({ group, rows }) => (
		<section className={styles.group} data-projects-group={group} key={group}>
			<h3 className={styles.heading}>
				{t(HEADINGS[group])} <span className={styles.count}>{rows.length}</span>
			</h3>
			<ul className={styles.rows}>
				{rows.map((thread) => (
					<ThreadRow edit={edit} key={thread.session} thread={thread} />
				))}
			</ul>
		</section>
	));
}

/**
 * What a plain press on the link to thread `session` does: beside a conversation the thread opens next to it, which
 * stays; elsewhere, on a phone (one view at a time) and with a modifier (a tab or window of its own) the link is a link.
 */
export function useOpenBeside(session: SessionId): ((event: MouseEvent) => void) | undefined {
	const side = useProjectSide();
	const narrow = useNarrowViewport();
	if (side === undefined || narrow) return undefined;
	return (event) => {
		if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
		event.preventDefault();
		side.open(ThreadPane, session);
	};
}

/** One thread: a link to its session, what it says it needs, and what the person can do with it. */
const ThreadRow = memo(function ThreadRow({
	thread,
	edit,
}: {
	readonly thread: Thread;
	readonly edit: Edit | undefined;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const action = useAction(edit);
	const { session, title, run, note, link, resolved } = thread;
	const openBeside = useOpenBeside(session);
	const state = run === "failed" ? t("failed") : run === "stopped" ? t("stopped") : "";
	const line = [state, note].filter((text) => text !== "").join(" · ");
	return (
		<li className={styles.row} data-projects-thread={session}>
			<a className={styles.thread} href={links.href({ kind: "workspace", workspace: session })} onClick={openBeside}>
				<span className={styles.title}>{title}</span>
				{line === "" ? null : <span className={styles.note}>{line}</span>}
			</a>
			{link === "" ? null : (
				<a className={styles.link} href={link} rel="noreferrer" target="_blank">
					{t("openLink")}
				</a>
			)}
			{edit === undefined ? null : run === "working" ? (
				<Button
					density="compact"
					hierarchy="tertiary"
					onClick={() => action.run((ctx) => edit.stopThread({ session }, ctx))}
					pending={action.pending}
				>
					{t("stop")}
				</Button>
			) : (
				<Button
					density="compact"
					hierarchy="tertiary"
					onClick={() => action.run((ctx) => edit.resolveThread({ session, resolved: !resolved }, ctx))}
					pending={action.pending}
				>
					{resolved ? t("reopen") : t("resolve")}
				</Button>
			)}
			{edit === undefined || !resolved ? null : (
				<Button
					density="compact"
					hierarchy="tertiary"
					onClick={() => action.run((ctx) => edit.removeThread({ session }, ctx))}
					pending={action.pending}
				>
					{t("remove")}
				</Button>
			)}
			<ErrorLine text={action.error} />
		</li>
	);
});

/** What the other sessions are read from. */
const CHILDREN = ["children"] as const;

/** The project's sessions that are neither its chat nor a thread, each with its Add as thread; nothing without any. */
function OtherSessions({
	workspace,
	chat,
	threads,
	edit,
}: {
	readonly workspace: WorkspaceId;
	readonly chat: SessionId | null;
	readonly threads: readonly Thread[];
	readonly edit: Edit;
}) {
	const { t } = useMessages(messages);
	const hold = useWorkspace(workspace, CHILDREN);
	const children = hold.kind === "ready" ? hold.held.data.children : undefined;
	const others = useMemo(() => {
		const known = new Set<string>(threads.map(({ session }) => session));
		if (chat !== null) known.add(chat);
		return (children?.rows ?? []).filter(
			({ workspace, kind, presence }) =>
				kind === SessionWorkspace.name && presence.kind === "present" && !known.has(workspace),
		);
	}, [children, chat, threads]);
	if (others.length === 0) return null;
	return (
		<section className={styles.group} data-projects-others="">
			<h3 className={styles.heading}>
				{t("otherSessions")} <span className={styles.count}>{others.length}</span>
			</h3>
			<Text className={styles.quiet}>{t("addThreadHint")}</Text>
			<ul className={styles.rows}>
				{others.map(({ workspace, name }) => (
					<OtherSession edit={edit} key={workspace} name={name} session={sessionOf(workspace)} />
				))}
			</ul>
		</section>
	);
}

/** One of the project's other sessions. */
function OtherSession({
	session,
	name,
	edit,
}: {
	readonly session: SessionId;
	readonly name: string;
	readonly edit: Edit;
}) {
	const links = useLinks();
	return (
		<li className={styles.row} data-projects-other={session}>
			<a className={styles.thread} href={links.href({ kind: "workspace", workspace: session })}>
				<span className={styles.title}>{name}</span>
			</a>
			<AddThread edit={edit} session={session} />
		</li>
	);
}

/** Makes `session` a thread of the project. */
export function AddThread({ session, edit }: { readonly session: SessionId; readonly edit: Edit }) {
	const { t } = useMessages(messages);
	const action = useAction(edit);
	return (
		<>
			<Button
				data-projects-add-thread=""
				density="compact"
				hierarchy="tertiary"
				onClick={() => action.run((ctx) => edit.addThread({ session }, ctx))}
				pending={action.pending}
			>
				{t("addThread")}
			</Button>
			<ErrorLine text={action.error} />
		</>
	);
}

/** The project's notes, each with its Forget. */
function Memory({ notes, edit }: { readonly notes: readonly Note[]; readonly edit: Edit | undefined }) {
	const { t } = useMessages(messages);
	if (notes.length === 0) return <Text className={styles.quiet}>{t("noNotes")}</Text>;
	return (
		<ul className={styles.rows}>
			{notes.map((note) => (
				<NoteRow edit={edit} key={note.name} note={note} />
			))}
		</ul>
	);
}

/** One note. */
function NoteRow({ note, edit }: { readonly note: Note; readonly edit: Edit | undefined }) {
	const { t } = useMessages(messages);
	const action = useAction(edit);
	return (
		<li className={styles.row} data-projects-note={note.name}>
			<div className={styles.thread}>
				<span className={styles.title}>{note.name}</span>
				<span className={styles.text}>{note.text}</span>
			</div>
			{edit === undefined ? null : (
				<Button
					density="compact"
					hierarchy="tertiary"
					onClick={() => action.run((ctx) => edit.forget({ name: note.name }, ctx))}
					pending={action.pending}
				>
					{t("forget")}
				</Button>
			)}
			<ErrorLine text={action.error} />
		</li>
	);
}
