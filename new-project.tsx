// New coordinated project: a project (the coding app's own kind) and its coordinator in one form, then its chat. From
// the rail's button below New and from Cmd+K; offered only where the person may make a project in Global.

import { Button, Input, Stack } from "@earendil-works/elanor-react";
import { idOf, mayMake, PI_WORKSPACE, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import {
	AddIcon,
	type Command,
	ErrorLine,
	RowList,
	SheetFrame,
	useAction,
	useCommand,
	useLinks,
	useMakeIn,
	useMessages,
	useThing,
	useWorkspace,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { LocationPicker } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useRef, useState } from "react";
import { CoordinatorKind } from "./contract.ts";
import { GoalField } from "./coordinator-make.tsx";
import { messages } from "./messages.ts";
import { projectsPlugin } from "./plugin.ts";
import styles from "./projects.module.css";

/** New coordinated project… in Cmd+K. */
export const NewProjectCommand: Command = {
	id: projectsPlugin.id("new-project"),
	title: messages.message("newProject"),
	icon: AddIcon,
};

/** What the entries read of Global: what the person may make there. */
const MAKES = ["makes"] as const;

/** What the form reads of Global: its id too, as the folder picker takes no `PI_WORKSPACE`. */
const GLOBAL = ["makes", "info"] as const;

/** What the form reads of the coordinator it made: its chat. */
const BRIEF = ["brief"] as const;

/** Whether the person may make a project in Global. */
function useMayMakeProject(): boolean {
	const top = useWorkspace(PI_WORKSPACE, MAKES);
	return top.kind === "ready" && mayMake(top.held.data.makes, Project);
}

/** Handles the command on every page. */
export function NewProjectHold() {
	const may = useMayMakeProject();
	const [open, setOpen] = useState(false);
	useCommand(NewProjectCommand, may ? () => setOpen(true) : undefined);
	return open ? <NewProjectSheet onClose={() => setOpen(false)} /> : null;
}

/** The rail's button below New. */
export function NewProjectSection() {
	const may = useMayMakeProject();
	const [open, setOpen] = useState(false);
	const { t } = useMessages(messages);
	if (!may) return null;
	return (
		<>
			<Button data-projects-new="" hierarchy="tertiary" iconStart={<AddIcon />} onClick={() => setOpen(true)}>
				{t("newProject")}
			</Button>
			{open ? <NewProjectSheet onClose={() => setOpen(false)} /> : null}
		</>
	);
}

/** The sheet: name, folder and goal, then Create. */
function NewProjectSheet({ onClose }: { readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	return (
		<SheetFrame onClose={onClose} title={t("newProjectTitle")}>
			<NewProjectForm onClose={onClose} />
		</SheetFrame>
	);
}

/** The form, one per opening. A project made whose coordinator failed is kept: the next Create goes on from it. */
function NewProjectForm({ onClose }: { readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const top = useWorkspace(PI_WORKSPACE, GLOBAL);
	const make = top.kind === "ready" ? top.held.can.make : undefined;
	const info = top.kind === "ready" ? top.held.data.info : undefined;
	const pi = info?.present === true ? info.workspace : undefined;
	const makeIn = useMakeIn();
	const action = useAction(make);
	const [name, setName] = useState("");
	const [location, setLocation] = useState<Location | null>(null);
	const [goal, setGoal] = useState("");
	const made = useRef<WorkspaceId>(undefined);
	const [ready, setReady] = useState<{ readonly workspace: WorkspaceId; readonly thing: ThingId }>();
	// Whether this opening still shows: a make that answers after it closed moves nothing.
	const shown = useRef(false);
	useEffect(() => {
		shown.current = true;
		return () => {
			shown.current = false;
		};
	}, []);
	const create = async () => {
		if (make === undefined || location === null) return;
		const result = await action.run(async (ctx) => {
			const input = { folder: location.folder, machine: location.machine };
			made.current ??= (await make.makeWorkspace({ kind: Project.name, name: name.trim(), input }, ctx)).workspace;
			const workspace = made.current;
			const coordinator = { name: t("kindTitle"), input: { goal: goal.trim() } };
			const { thing } = await makeIn(workspace, CoordinatorKind, coordinator, ctx);
			return { workspace, thing };
		});
		if (result.kind === "done" && shown.current) setReady(result.value);
	};
	return (
		<Stack className={styles.form} data-projects-new-form="" gap="medium">
			<Input
				aria-label={t("name")}
				disabled={action.pending}
				onChange={(event) => setName(event.currentTarget.value)}
				placeholder={t("name")}
				value={name}
			/>
			<RowList>
				<ValueRow
					control={
						pi === undefined ? null : (
							<LocationPicker
								empty={messages.message("chooseFolder")}
								look="row"
								onChange={setLocation}
								value={location}
								workspace={pi}
							/>
						)
					}
					data={{ "data-projects-folder": "" }}
					label={t("folder")}
				/>
			</RowList>
			<GoalField disabled={action.pending} goal={goal} onGoal={setGoal} />
			<Button
				disabled={name.trim() === "" || location === null || make === undefined}
				hierarchy="primary"
				onClick={create}
				pending={action.pending || ready !== undefined}
			>
				{t("create")}
			</Button>
			<ErrorLine text={action.error} />
			{ready === undefined ? null : <OpenMade {...ready} onOpened={onClose} />}
		</Stack>
	);
}

/** Opens the made project's chat, once this page has it; its overview if its coordinator could make no chat. */
function OpenMade({
	workspace,
	thing,
	onOpened,
}: {
	readonly workspace: WorkspaceId;
	readonly thing: ThingId;
	readonly onOpened: () => void;
}) {
	const links = useLinks();
	const hold = useThing(
		CoordinatorKind,
		workspace,
		idOf(CoordinatorKind, { thing, kind: CoordinatorKind.name }),
		BRIEF,
	);
	const chat = hold.kind === "ready" ? hold.held.data.brief.chat : undefined;
	useEffect(() => {
		if (chat === undefined) return;
		links.open(chat === null ? { kind: "thing", workspace, thing } : { kind: "workspace", workspace: chat });
		onOpened();
	}, [chat, workspace, thing, links, onOpened]);
	return null;
}
