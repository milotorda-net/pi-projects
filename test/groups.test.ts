// The overview's groups: what the person must do comes before what runs by itself.
import assert from "node:assert/strict";
import { it } from "node:test";
import { groupOf } from "../groups.ts";

it("puts a thread where it needs the person", () => {
	const thread = { run: "idle", flag: "none", resolved: false } as const;
	assert.equal(groupOf(thread), "idle");
	assert.equal(groupOf({ ...thread, flag: "review" }), "review");
	assert.equal(groupOf({ ...thread, flag: "answer" }), "waiting");
	assert.equal(groupOf({ ...thread, run: "failed", flag: "review" }), "waiting");
	assert.equal(groupOf({ ...thread, run: "working", flag: "answer" }), "working");
	assert.equal(groupOf({ ...thread, run: "failed", resolved: true }), "resolved");
});
