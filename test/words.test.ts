// What a thread's news says to the model, to the letter, and what the chat's card gets of it.
import assert from "node:assert/strict";
import { it } from "node:test";
import { checkValue, type SessionId } from "@earendil-works/pi-roam/v1";
import { ThreadNews } from "../contract.ts";
import { addedNews, addedText, REPORT_MAX, reportNews, reportText } from "../words.ts";

const thread = { session: "01a2d3fd-5f98-7499-a8f6-ea249681c214" as SessionId, title: 'Fix "<i>login</i>" & more' };
const HEAD = `thread="${thread.session}" title="Fix &quot;&lt;i&gt;login&lt;/i&gt;&quot; &amp; more"`;
const ANSWER = "**Done**: `a < b && b > c`";

it("tells the model of an answer, a failure and an added thread", () => {
	assert.equal(
		reportText(thread, { kind: "answered", text: ANSWER }),
		`<thread-report ${HEAD} state="answered">\n**Done**: \`a &lt; b &amp;&amp; b &gt; c\`\n</thread-report>`,
	);
	assert.equal(
		reportText(thread, { kind: "failed", reason: "" }),
		`<thread-report ${HEAD} state="failed">\nIts run failed.\n</thread-report>`,
	);
	assert.equal(
		addedText(thread, "working", ""),
		`<thread-added ${HEAD} state="working">\nIt has not answered anything yet.\n</thread-added>`,
	);
	assert.equal(
		reportText(thread, { kind: "answered", text: `${"a".repeat(REPORT_MAX)}<` }),
		`<thread-report ${HEAD} state="answered">\n${"a".repeat(REPORT_MAX)}\n[cut: read the rest with the read tool]\n</thread-report>`,
	);
});

it("gives the card the same facts, the words as they were written", () => {
	const said = { thread: thread.session, title: thread.title, answer: ANSWER, cut: false };
	const answered = reportNews(thread, { kind: "answered", text: ANSWER });
	assert.deepEqual(answered, { ...said, added: false, state: "answered" });
	assert.equal(checkValue(ThreadNews, answered), undefined);
	assert.deepEqual(reportNews(thread, { kind: "failed" }), { ...said, added: false, state: "failed", answer: "" });
	assert.deepEqual(addedNews(thread, "stopped", ANSWER), { ...said, added: true, state: "stopped" });
});

it("cuts the card's answer where the model's is cut", () => {
	const whole = "<".repeat(REPORT_MAX);
	const { answer, cut } = reportNews(thread, { kind: "answered", text: whole });
	assert.deepEqual({ answer, cut }, { answer: whole, cut: false });
	assert.deepEqual(reportNews(thread, { kind: "answered", text: `${whole}>` }), {
		...reportNews(thread, { kind: "answered", text: whole }),
		cut: true,
	});
});
