// What a session's row means for its thread: a new answer is reported once, a failure once, and work that starts again
// clears what the thread waited for.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type EpochMs, NO_TIME } from "@earendil-works/pi-roam/v1";
import { changeOf, type KnownThread, type SeenSession } from "../reconcile.ts";

// Times on the rows, minted as the store has them.
const at = (time: number) => time as EpochMs;
const KNOWN: KnownThread = {
	title: "Fix",
	run: "working",
	resolved: false,
	reportedAt: NO_TIME,
	failureTold: false,
	unannounced: false,
};
const SEEN: SeenSession = { name: "Fix", run: "idle", busy: 0, answeredAt: NO_TIME };

describe("changeOf", () => {
	it("leaves a thread that hasn't run yet as started", () => {
		assert.deepEqual(changeOf(KNOWN, SEEN), { fields: {}, report: "none" });
	});

	it("reports a new answer once its run ended, not before", () => {
		assert.equal(changeOf(KNOWN, { ...SEEN, run: "busy", busy: 1, answeredAt: at(5) }).report, "none");
		assert.deepEqual(changeOf(KNOWN, { ...SEEN, answeredAt: at(5) }), { fields: { run: "idle" }, report: "answer" });
		const told = { ...KNOWN, run: "idle", reportedAt: at(5) } as const;
		assert.deepEqual(changeOf(told, { ...SEEN, answeredAt: at(5) }), { fields: {}, report: "none" });
	});

	it("waits for a subagent still at work", () => {
		assert.equal(changeOf(KNOWN, { ...SEEN, busy: 1, answeredAt: at(5) }).report, "none");
	});

	it("reports a failure once, and again after another run", () => {
		const failed = { ...SEEN, run: "failed" } as const;
		assert.deepEqual(changeOf(KNOWN, failed), { fields: { run: "failed" }, report: "failure" });
		const told = { ...KNOWN, run: "failed", failureTold: true } as const;
		assert.equal(changeOf(told, failed).report, "none");
		assert.equal(changeOf(told, { ...SEEN, run: "busy", busy: 1 }).fields.failureTold, false);
	});

	it("clears the flag and opens a resolved thread when it works again", () => {
		const resolved = { ...KNOWN, run: "idle", resolved: true, reportedAt: at(5) } as const;
		const { fields } = changeOf(resolved, { ...SEEN, run: "busy", busy: 1, answeredAt: at(5) });
		assert.deepEqual(fields, {
			run: "working",
			flag: "none",
			note: "",
			link: "",
			failureTold: false,
			resolved: false,
		});
	});

	it("reports nothing for a resolved thread or one a person stopped", () => {
		assert.equal(changeOf({ ...KNOWN, run: "idle", resolved: true }, { ...SEEN, answeredAt: at(5) }).report, "none");
		assert.deepEqual(changeOf(KNOWN, { ...SEEN, run: "stopped" }), { fields: { run: "stopped" }, report: "none" });
	});

	it("announces a session added by hand as it stands, before any answer of it", () => {
		const added = { ...KNOWN, run: "idle", unannounced: true } as const;
		assert.deepEqual(changeOf(added, SEEN), { fields: {}, report: "added" });
		assert.equal(changeOf(added, { ...SEEN, answeredAt: at(5) }).report, "added");
		assert.equal(changeOf(added, { ...SEEN, run: "busy", busy: 1 }).report, "added");
		assert.equal(changeOf({ ...added, resolved: true }, { ...SEEN, answeredAt: at(5) }).report, "none");
	});

	it("follows a rename", () => {
		assert.deepEqual(changeOf(KNOWN, { ...SEEN, name: "Fix login" }).fields, { title: "Fix login" });
	});
});
