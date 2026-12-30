// What the project says to its agents: nothing while it is empty, else its context files with what each is for.
import assert from "node:assert/strict";
import { it } from "node:test";
import { NO_TIME } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { projectText } from "../sections.ts";

const BRIEF = { goal: "", instructions: "", paused: false, parallel: 4, chat: null };

it("lists the context files, a note on one line", () => {
	const at = { machine: ids.thing("m") as MachineId, addedAt: NO_TIME };
	assert.equal(projectText(BRIEF, [], []), undefined);
	const text = projectText(
		BRIEF,
		[
			{ ...at, path: "/work/brand.md", kind: "file", note: "Tone\n- of voice" },
			{ ...at, path: "/work/designs", kind: "folder", note: "" },
		],
		[],
	);
	assert.match(text ?? "", /\n- \/work\/brand\.md: Tone - of voice\n- \/work\/designs \(folder\)$/);
});
