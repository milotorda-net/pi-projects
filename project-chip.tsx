// The project under a session's composer: a chip that says how many threads wait on the person and opens the overview
// beside the conversation. Nothing in a session of no project with a coordinator.

import { Button } from "@earendil-works/elanor-react";
import { idOf, type SessionId } from "@earendil-works/pi-roam/v1";
import { LayersIcon, useLinks, useMessages, useThing, useThings } from "@earendil-works/pi-roam/v1/web";
import { type ComposerButtonProps, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { CoordinatorKind } from "./contract.ts";
import { waitingOnPerson } from "./groups.ts";
import { messages } from "./messages.ts";

/** The chip in a session's own composer. */
export function ProjectPart({ where }: ComposerButtonProps) {
	return where.session === undefined ? null : <ProjectChip session={where.session} />;
}

/** What the chip reads. */
const READ = ["threads"] as const;

function ProjectChip({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const listed = useThings(session, { kind: CoordinatorKind });
	// An `override` kind: the nearest applies.
	const nearest = listed.kind === "ready" ? listed.rows.findLast((row) => !row.hidden) : undefined;
	const thing = nearest === undefined ? undefined : idOf(CoordinatorKind, nearest);
	const hold = useThing(CoordinatorKind, session, thing, READ);
	const side = useSessionSide();
	const links = useLinks();
	if (thing === undefined || hold.kind !== "ready") return null;
	const waiting = waitingOnPerson(hold.held.data.threads);
	const open = () => {
		if (side !== undefined) side.open(thing);
		else links.open({ kind: "thing", workspace: nearest?.from ?? session, thing });
	};
	return (
		<Button
			data-projects-chip={waiting}
			density="compact"
			hierarchy="tertiary"
			iconStart={<LayersIcon />}
			onClick={open}
		>
			{waiting === 0 ? t("openProject") : `${t("openProject")} · ${t("waitingCount", waiting)}`}
		</Button>
	);
}
