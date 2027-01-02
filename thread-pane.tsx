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
import { createContext, useContext, useEffect } from "react";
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
				<div className={styles.threadFill}>
					<SessionFrame session={thread} />
				</div>
			</div>
		</AreaAround.Provider>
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

/** What the tab's name reads of the thread's session. */
const INFO = ["info"] as const;

/** The tab's name: its session's, as it is now. */
export function ThreadTabName({ value, onName }: SideTabNameProps<SessionId>) {
	const hold = useWorkspace(value, INFO);
	const name = hold.kind === "ready" ? hold.held.data.info?.name : undefined;
	useEffect(() => onName(name), [name, onName]);
	return null;
}
