// A thread beside the conversation: a tab of a session's area holding the thread's whole session, its transcript and
// its composer, so the person reads and answers it with the project's chat still in sight; a tab per thread, named by
// its session. The overview's rows open it (`useProjectSide`), never the "+" menus.
//
// A thread's own area is stored and shows here too, with whatever was opened in it. So what the plugin opens from inside
// a tab goes to the area around it, and a thread's tab inside a thread's tab is a link: two threads whose areas hold
// each other would draw each other for ever.

import { ButtonLink, Text } from "@earendil-works/elanor-react";
import { checkValue, SessionId } from "@earendil-works/pi-roam/v1";
import { plugin, type RouteShape, useLinks, useMessages, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { SessionFrame } from "@earendil-works/pi-roam/v1/web/coding";
import {
	type SessionSide,
	type SidePartProps,
	type SideTabNameProps,
	useSessionSide,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { messages } from "./messages.ts";
import { projectsPlugin } from "./plugin.ts";
import styles from "./projects.module.css";

/** The tab, at its thread's session. */
export const ThreadPane = plugin(projectsPlugin.name).sidePart<SessionId>("thread");

/** The tab's piece: the thread's session, checked (the address is a trust boundary). */
export const ThreadRoute: RouteShape<SessionId> = {
	parse: ([session, ...inner]) =>
		session === undefined || checkValue(SessionId, session) !== undefined
			? undefined
			: { value: session as SessionId, inner },
	format: (session) => [session],
};

/** The area a thread's tab is in; `undefined` outside one. */
const AreaAround = createContext<SessionSide | undefined>(undefined);

/** Where the project's views open beside a conversation: the outermost area around the caller, none outside any. */
export function useProjectSide(): SessionSide | undefined {
	const own = useSessionSide();
	return useContext(AreaAround) ?? own;
}

/** The tab (see the file's head). */
export function ThreadPaneView({ session, route }: SidePartProps<SessionId>) {
	const side = useSessionSide();
	const inside = useContext(AreaAround) !== undefined;
	const thread = route.value;
	if (inside || side === undefined || thread === session) return <ThreadLink session={thread} />;
	return (
		<AreaAround.Provider value={side}>
			<div className={styles.threadPane} data-projects-thread-pane={thread}>
				<ThreadName session={thread} />
				<div className={styles.threadBody}>
					<div className={styles.threadFill}>
						<SessionFrame session={thread} />
					</div>
				</div>
			</div>
		</AreaAround.Provider>
	);
}

/**
 * The thread's whole name, in a line above its session while the pane is too narrow for it. The session's own header
 * names it too, but on one line, cut short, and the tab cuts it sooner; a name sure to fit the header isn't said twice.
 * Whether it fits is measured here, on a hidden copy in the header's type: the header is Pi Roam's own.
 */
function ThreadName({ session }: { readonly session: SessionId }) {
	const name = useThreadName(session);
	const line = useRef<HTMLDivElement>(null);
	const copy = useRef<HTMLSpanElement>(null);
	const [cut, setCut] = useState(false);
	useLayoutEffect(() => {
		const [room, needed] = [line.current, copy.current];
		if (room === null || needed === null) return;
		const look = () => setCut(needed.offsetWidth > room.clientWidth);
		// The copy's size changes with the name and its font, the line's with the pane.
		const resized = new ResizeObserver(look);
		resized.observe(room);
		resized.observe(needed);
		look();
		return () => resized.disconnect();
	}, []);
	return (
		<div className={styles.threadName} ref={line}>
			<span aria-hidden="true" className={styles.threadNameCopy} ref={copy}>
				{name}
			</span>
			{cut ? (
				<div className={styles.threadNameLine} data-projects-thread-name="">
					{name}
				</div>
			) : null}
		</div>
	);
}

/** The way to a thread where its session can't be drawn. */
function ThreadLink({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	return (
		<div className={styles.threadLink} data-projects-thread-link={session}>
			<Text className={styles.quiet}>{t("threadElsewhere")}</Text>
			<ButtonLink
				density="compact"
				hierarchy="tertiary"
				href={links.href({ kind: "workspace", workspace: session })}
			>
				{t("openThread")}
			</ButtonLink>
		</div>
	);
}

/** What a thread's name reads of its session. */
const INFO = ["info"] as const;

/** The name of a thread's session, as it is now; `undefined` until it is read. */
function useThreadName(session: SessionId): string | undefined {
	const hold = useWorkspace(session, INFO);
	return hold.kind === "ready" ? hold.held.data.info?.name : undefined;
}

/** The tab's name: its session's, as it is now. */
export function ThreadTabName({ value, onName }: SideTabNameProps<SessionId>) {
	const name = useThreadName(value);
	useEffect(() => onName(name), [name, onName]);
	return null;
}
