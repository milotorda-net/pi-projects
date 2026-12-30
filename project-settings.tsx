// The project's settings, on the overview's tab and the coordinator's Settings part: its goal and instructions, how
// many threads work at once, and Pause. A text is written by its Save, whole: the last save wins. Read only without
// Edit.

import { Button, Field, TextArea } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	PickRow,
	RowList,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { type Brief, type CoordinatorKind, GOAL_MAX, INSTRUCTIONS_MAX, PARALLEL_MAX } from "./contract.ts";
import { messages } from "./messages.ts";
import type { Edit } from "./overview.tsx";
import styles from "./projects.module.css";

/** What the Settings part reads. */
export const SETTINGS_READ = ["brief"] as const;

/** The coordinator's Settings part. */
export function CoordinatorSettings({
	held,
	readOnly,
}: ThingSettingsProps<typeof CoordinatorKind, typeof SETTINGS_READ>) {
	return <ProjectSettings brief={held.data.brief} edit={readOnly ? undefined : held.can.edit} />;
}

/** How many threads may work at once, as the picker offers it. */
const PARALLEL = [1, 2, 3, 4, 6, 8, 12, PARALLEL_MAX].map((count) => ({ value: String(count), label: String(count) }));

/** The settings over `brief`, written through `edit`. */
export function ProjectSettings({ brief, edit }: { readonly brief: Brief; readonly edit: Edit | undefined }) {
	const { t } = useMessages(messages);
	const action = useAction(edit);
	return (
		<div className={styles.settings}>
			<SavedText
				edit={edit}
				label={t("goalLabel")}
				max={GOAL_MAX}
				name="goal"
				rows={2}
				save={(use, goal, ctx) => use.setGoal({ goal }, ctx)}
				stored={brief.goal}
			/>
			<SavedText
				edit={edit}
				hint={t("instructionsHint")}
				label={t("instructions")}
				max={INSTRUCTIONS_MAX}
				name="instructions"
				rows={8}
				save={(use, instructions, ctx) => use.setInstructions({ instructions }, ctx)}
				stored={brief.instructions}
			/>
			<RowList>
				<PickRow
					data={{ "data-projects-parallel": "" }}
					label={t("parallel")}
					{...(edit === undefined
						? {}
						: {
								onPick: (value: string) =>
									void action.run((ctx) => edit.setParallel({ parallel: Number(value) }, ctx)),
							})}
					options={PARALLEL}
					placeholder={String(brief.parallel)}
					value={String(brief.parallel)}
				/>
				<SwitchRow
					checked={brief.paused}
					data={{ "data-projects-paused": "" }}
					description={t("pauseHint")}
					disabled={action.pending}
					label={t("pause")}
					{...(edit === undefined
						? {}
						: { onChange: (paused: boolean) => void action.run((ctx) => edit.setPaused({ paused }, ctx)) })}
				/>
			</RowList>
			<ErrorLine text={action.error} />
		</div>
	);
}

/** A text of the project's: the field follows the stored text until the person types, then keeps theirs until saved. */
function SavedText({
	name,
	label,
	hint,
	rows,
	max,
	stored,
	edit,
	save,
}: {
	readonly name: string;
	readonly label: string;
	readonly hint?: string;
	readonly rows: number;
	readonly max: number;
	readonly stored: string;
	readonly edit: Edit | undefined;
	readonly save: (edit: Edit, text: string, ctx: Context) => Promise<unknown>;
}) {
	const { t } = useMessages(messages);
	const action = useAction(edit);
	const [draft, setDraft] = useState<string>();
	const changed = draft !== undefined && draft !== stored;
	const send = async () => {
		if (edit === undefined || draft === undefined) return;
		const sent = draft;
		const saved = await action.run((ctx) => save(edit, sent, ctx));
		if (saved.kind === "done") setDraft((now) => (now === sent ? undefined : now));
	};
	return (
		<Field.Root className={styles.field} data-projects-field={name}>
			<Field.Label>{label}</Field.Label>
			{hint === undefined ? null : <Field.Description>{hint}</Field.Description>}
			<TextArea
				disabled={edit === undefined}
				maxLength={max}
				onValueChange={(value: string) => setDraft(value)}
				rows={rows}
				value={draft ?? stored}
			/>
			{changed ? (
				<Button className={styles.save} density="compact" onClick={send} pending={action.pending}>
					{t("save")}
				</Button>
			) : null}
			<ErrorLine text={action.error} />
		</Field.Root>
	);
}
