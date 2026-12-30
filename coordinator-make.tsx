// The coordinator's make form: what the person wants to work on. Everything else has a start and is set later.

import { Field, TextArea } from "@earendil-works/elanor-react";
import { type MakeProps, useMakeState, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { GOAL_MAX } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./projects.module.css";

/** The make form (see the file's head). */
export function CoordinatorMake({ onState, blocked }: MakeProps<{ goal?: string; instructions?: string }>) {
	const [goal, setGoal] = useState("");
	useMakeState(onState, () => ({ kind: "ready", input: { goal: goal.trim() } }), [goal]);
	return <GoalField disabled={blocked} goal={goal} onGoal={setGoal} />;
}

/** The goal's field, here and in New project. */
export function GoalField({
	goal,
	onGoal,
	disabled,
}: {
	readonly goal: string;
	readonly onGoal: (goal: string) => void;
	readonly disabled: boolean;
}) {
	const { t } = useMessages(messages);
	return (
		<Field.Root className={styles.field}>
			<Field.Label>{t("goal")}</Field.Label>
			<Field.Description>{t("goalHint")}</Field.Description>
			<TextArea
				data-projects-goal=""
				disabled={disabled}
				maxLength={GOAL_MAX}
				onValueChange={(value: string) => onGoal(value)}
				rows={3}
				value={goal}
			/>
		</Field.Root>
	);
}
