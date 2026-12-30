// The overview's Context tab: the files and folders every session of the project knows about, linked where they are. Each
// says what it is for, and when it can't be found any more; Add file and Add folder open Pi's pickers in the project's
// folder.

import { Button, Input, Text } from "@earendil-works/elanor-react";
import { lastName, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { FileShown } from "@earendil-works/pi-roam/v1/files";
import { ErrorLine, useAction, useComponent, useHeld, useMessages, useSheet } from "@earendil-works/pi-roam/v1/web";
import { FilePicker, FolderPicker } from "@earendil-works/pi-roam/v1/web/files";
import { useMemo, useState } from "react";
import { CONTEXT_NOTE_MAX, type ContextFile } from "./contract.ts";
import { messages } from "./messages.ts";
import type { Edit } from "./overview.tsx";
import styles from "./projects.module.css";

/** Where a picker opens (`contextStart`'s answer). */
type Start = Awaited<ReturnType<Edit["contextStart"]>>;

/** The tab (see the file's head). */
export function ContextFiles({
	files,
	edit,
	workspace,
}: {
	readonly files: readonly ContextFile[];
	readonly edit: Edit | undefined;
	readonly workspace: WorkspaceId;
}) {
	const { t } = useMessages(messages);
	return (
		<>
			{files.length === 0 ? (
				<Text className={styles.quiet}>{t("noContext")}</Text>
			) : (
				<ul className={styles.rows}>
					{files.map((file) => (
						<FileRow edit={edit} file={file} key={file.path} workspace={workspace} />
					))}
				</ul>
			)}
			{edit === undefined ? null : <AddFiles edit={edit} workspace={workspace} />}
		</>
	);
}

/** Add file and Add folder: a press asks where the project works, then opens the picker there. */
function AddFiles({ edit, workspace }: { readonly edit: Edit; readonly workspace: WorkspaceId }) {
	const { t } = useMessages(messages);
	const action = useAction(edit);
	const sheet = useSheet();
	const Files = useComponent(FilePicker);
	const Folders = useComponent(FolderPicker);
	const [start, setStart] = useState<Start>();
	const browse = async (kind: "file" | "folder") => {
		const found = await action.run((ctx) => edit.contextStart({}, ctx));
		if (found.kind !== "done") return;
		setStart(found.value);
		sheet.open(kind);
	};
	const add = (path: string) => {
		sheet.close();
		void action.run((ctx) => edit.addContext({ path }, ctx));
	};
	const Picker = sheet.isOpen("file") ? Files : sheet.isOpen("folder") ? Folders : undefined;
	return (
		<div className={styles.actions}>
			{Files === undefined ? null : (
				<Button
					data-projects-add="file"
					density="compact"
					hierarchy="secondary"
					onClick={() => browse("file")}
					pending={action.pending}
				>
					{t("addFile")}
				</Button>
			)}
			{Folders === undefined ? null : (
				<Button
					data-projects-add="folder"
					density="compact"
					hierarchy="secondary"
					onClick={() => browse("folder")}
					pending={action.pending}
				>
					{t("addFolder")}
				</Button>
			)}
			<ErrorLine text={action.error} />
			{Picker === undefined || start === undefined ? null : (
				<Picker
					machine={start.machine}
					onClose={sheet.close}
					onPick={add}
					workspace={workspace}
					{...(start.folder === undefined ? {} : { start: start.folder })}
				/>
			)}
		</div>
	);
}

/** What a row reads of its file: whether it is there. */
const ENTRY = ["entry"] as const;

/** One file or folder: its name and path, what it is for, and Remove. */
function FileRow({
	file,
	edit,
	workspace,
}: {
	readonly file: ContextFile;
	readonly edit: Edit | undefined;
	readonly workspace: WorkspaceId;
}) {
	const { t } = useMessages(messages);
	const action = useAction(edit);
	const { path, machine, kind, note } = file;
	const shown = useHeld(
		FileShown,
		useMemo(() => ({ workspace, machine, path }), [workspace, machine, path]),
		ENTRY,
	);
	const missing = shown.kind === "ready" && shown.held.data.entry.kind === "failed";
	const name = lastName(path);
	const [draft, setDraft] = useState<string>();
	const changed = draft !== undefined && draft.trim() !== note;
	const save = async () => {
		if (edit === undefined || draft === undefined) return;
		const saved = await action.run((ctx) => edit.addContext({ path, note: draft.trim() }, ctx));
		if (saved.kind === "done") setDraft(undefined);
	};
	return (
		<li className={styles.row} data-projects-file={path}>
			<div className={styles.thread}>
				<span className={styles.title}>{kind === "folder" ? `${name}/` : name}</span>
				<span className={styles.note}>{missing ? `${t("contextMissing")} · ${path}` : path}</span>
				{edit === undefined ? (
					note === "" ? null : (
						<span className={styles.text}>{note}</span>
					)
				) : (
					<form
						className={styles.noteForm}
						onSubmit={(event) => {
							event.preventDefault();
							if (changed) void save();
						}}
					>
						<Input
							aria-label={`${t("contextNote")}: ${name}`}
							maxLength={CONTEXT_NOTE_MAX}
							onChange={(event) => setDraft(event.currentTarget.value)}
							placeholder={t("contextNote")}
							value={draft ?? note}
						/>
						{changed ? (
							<Button density="compact" pending={action.pending} type="submit">
								{t("save")}
							</Button>
						) : null}
					</form>
				)}
			</div>
			{edit === undefined ? null : (
				<Button
					density="compact"
					hierarchy="tertiary"
					onClick={() => action.run((ctx) => edit.dropContext({ path }, ctx))}
					pending={action.pending}
				>
					{t("remove")}
				</Button>
			)}
			<ErrorLine text={action.error} />
		</li>
	);
}
