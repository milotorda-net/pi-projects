// The page on a real server: New coordinated project's form, the overview with its groups, a setting saved, and the way
// to the chat with the Project button under its composer. Needs Chrome or Chromium. Screenshots go to `PI_ROAM_SHOTS`.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type SessionId,
	sessionOf,
	uuidv7,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { makeThing, makeWorkspace, type ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	callAnswer,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	SHOTS,
	TEST_MODEL_PROVIDER,
	targetPath,
	testModelProvider,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import {
	type CoordinatorId,
	CoordinatorKind,
	type ThreadFlag,
	type ThreadNews,
	ThreadNewsEntry,
	type ThreadRun,
} from "../contract.ts";
import { Coordination } from "../coordination.ts";
import { projectsPlugin } from "../plugin.ts";
import { say } from "../sending.ts";
import { ProjectsStore } from "../store.ts";
import { addedNews, addedText, REPORT_MAX, reportNews, reportText } from "../words.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let page: OpenedPage;
let folder: string;
let pi: WorkspaceId;

beforeEach(async () => {
	if (BROWSER_SKIP) return;
	await mkdir(SHOTS, { recursive: true });
	folder = await mkdtemp(join(tmpdir(), "pi-projects-"));
	page = await openPage({ plugins: [ROOT, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
	pi = await page.server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
});
afterEach(async () => {
	await page?.close(context);
	if (folder !== undefined) await rm(folder, { recursive: true, force: true });
});

/** A project with a coordinator, its chat, and a thread in each group. */
async function seed(
	model: ModelChoice | null = null,
): Promise<{ project: WorkspaceId; coordinator: CoordinatorId; chat: SessionId }> {
	const by = { kind: "person", person: page.as.person } as const;
	return page.server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const { workspace: project } = await makeWorkspace(
			things,
			Project,
			{ workspace: pi, name: "Shop", input: { folder: ids.folder(folder), model }, by },
			ctx,
		);
		const { thing: coordinator } = await makeThing(
			things,
			CoordinatorKind,
			{ workspace: project, name: "Project coordinator", input: { goal: "Hold p95 latency under 200 ms" }, by },
			ctx,
		);
		const { session: chat } = await (await ctx.get(Coordination, {})).chat({ coordinator }, ctx);
		const store = await ctx.get(ProjectsStore, {});
		// Paused, so that the follower brings no news of these made-up threads.
		const threads: {
			title: string;
			run: ThreadRun;
			flag?: ThreadFlag;
			note?: string;
			link?: string;
			resolved?: true;
		}[] = [
			{
				title: "Cache the product list",
				run: "idle",
				flag: "review",
				note: "Pull request open",
				link: "https://example.com/pr/1",
			},
			{ title: "Upgrade the database driver", run: "idle", flag: "answer", note: "Which major version may I use?" },
			{ title: "Trace the slow checkout", run: "failed" },
			{ title: "Read the docs", run: "idle" },
			{ title: "Fix the login test", run: "idle", resolved: true },
		];
		for (const { title, ...fields } of threads) {
			const made = await makeWorkspace(
				things,
				SessionWorkspace,
				{ workspace: project, name: title, input: {}, by },
				ctx,
			);
			// A session's workspace is the session.
			const session = made.workspace as unknown as SessionId;
			await store.add({ coordinator, session, call: uuidv7(), title }, ctx);
			await store.update({ coordinator, session, ...fields }, ctx);
		}
		await store.putNote({ coordinator, name: "branch", text: "Target main; one pull request per thread." }, ctx);
		return { project, coordinator, chat };
	}, context);
}

/** Makes a session named `name` in `place`. */
const sessionIn = (place: WorkspaceId, name: string): Promise<SessionId> =>
	page.server.host.root(async (ctx) => {
		const by = { kind: "person", person: page.as.person } as const;
		const make = { workspace: place, name, input: {}, by };
		const made = await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, make, ctx);
		return sessionOf(made.workspace);
	}, context);

const shot = (name: string) => page.browser.screenshot(join(SHOTS, `projects-${name}.png`));

it("shows the project at a glance, saves its goal and leads to the chat", { skip: BROWSER_SKIP }, async () => {
	const { project, coordinator, chat } = await seed();
	const { browser } = page;
	const overview = targetPath([pi, project], { kind: "thing", workspace: project, thing: coordinator });
	await page.open(overview);
	await browser.wait(`document.querySelectorAll("[data-projects-thread]").length === 5`);
	assert.match(await browser.text("[data-projects-group=waiting]"), /Upgrade the database driver/);
	assert.match(await browser.text("[data-projects-group=waiting]"), /Trace the slow checkout/);
	assert.match(await browser.text("[data-projects-group=review]"), /Cache the product list/);
	await shot("overview-desktop");
	await browser.size(PHONE);
	await browser.settled("[data-projects-overview]");
	await shot("overview-phone");
	// Anew: a press measured while the layout still changes from the phone's lands beside its target.
	await browser.size(DESKTOP);
	await page.open(overview);
	await browser.settled("[role=tab]:nth-of-type(4)");

	await browser.click("[role=tab]:nth-of-type(4)");
	await browser.wait(`document.querySelector("[data-projects-field=goal] textarea") !== null`);
	await browser.wait(`location.pathname.endsWith("/settings")`);
	await browser.type("[data-projects-field=goal] textarea", " and keep it there");
	await browser.click("[data-projects-field=goal] button");
	await browser.wait(`document.querySelector("[data-projects-field=goal] button") === null`);
	const stored = await page.server.host.root(
		async (ctx) => (await ctx.get(ProjectsStore, {})).project({ coordinator }, ctx),
		context,
	);
	assert.match(stored?.goal ?? "", /and keep it there/);
	await shot("settings-desktop");

	await browser.click("[data-projects-chat]");
	await browser.wait(`location.pathname.includes(${JSON.stringify(chat)})`);
	await browser.wait(`document.querySelector("[data-projects-chip]") !== null`);
	await shot("chat-desktop");
	await browser.click("[data-projects-chip]");
	await browser.wait(`document.querySelector("[data-projects-overview]") !== null`);
	await shot("chat-beside-desktop");
});

it("opens threads beside the project's chat, which stays", { skip: BROWSER_SKIP }, async () => {
	const { project, chat } = await seed();
	const { browser } = page;
	// A session's workspace is the session.
	const own = chat as unknown as WorkspaceId;
	await page.open(targetPath([pi, project, own], { kind: "workspace", workspace: own }));
	await browser.wait(`document.querySelector("[data-projects-chip]") !== null`);
	await browser.settled("[data-projects-chip]");
	await browser.click("[data-projects-chip]");
	await browser.wait(`document.querySelectorAll("[data-projects-thread]").length === 5`);
	await browser.settled("[data-projects-overview]");
	await browser.click("[data-projects-group=waiting] li:first-child a");
	await browser.wait(`document.querySelector("[data-projects-thread-pane]") !== null`);
	const first = `document.querySelector("[data-projects-thread-pane]").dataset.projectsThreadPane`;
	// Two conversations on the page, each with a composer of its own, and the address still the chat's.
	const composers = `document.querySelectorAll("[data-coding-session] [contenteditable=true], [data-coding-session] textarea").length`;
	await browser.wait(`${composers} >= 2`);
	await browser.wait(`document.querySelector('[data-coding-session="${chat}"]') !== null`);
	await browser.wait(
		`document.querySelector('[data-projects-thread-pane] [data-coding-session="' + ${first} + '"]') !== null`,
	);
	await browser.wait(`location.pathname.includes(${JSON.stringify(chat)})`);
	await browser.wait(
		`[...document.querySelectorAll("[role=tab]")].some((e) => /Upgrade the database|Trace the slow/.test(e.textContent))`,
	);
	await browser.settled("[data-projects-thread-pane]");
	// The thread fills its pane: its composer stands at the foot, level with the chat's.
	await browser.wait(
		`(() => { const feet = [...document.querySelectorAll("[data-projects-chip]")].map((e) => e.getBoundingClientRect().bottom); return feet.length === 2 && Math.abs(feet[0] - feet[1]) < 24; })()`,
	);
	await shot("thread-beside-desktop");
	// The Project button of the thread's own composer leads to the overview around it, not to one inside the thread.
	await browser.click("[data-projects-thread-pane] [data-projects-chip]");
	await browser.wait(`document.querySelectorAll("[data-projects-overview]").length === 1`);
	await browser.wait(`document.querySelector("[data-projects-thread-pane] [data-projects-overview]") === null`);
	// The address of a thread's tab brings both back.
	await browser.settled("[data-projects-overview]");
	await browser.click("[data-projects-group=review] li:first-child a");
	await browser.wait(`document.querySelector("[data-projects-thread-pane]") !== null`);
	await page.open(targetPath([pi, project, own], { kind: "workspace", workspace: own }));
	await browser.wait(`document.querySelector("[data-projects-thread-pane]") !== null`);
});

it("shows a thread's whole name above its session while its tab cuts it", { skip: BROWSER_SKIP }, async () => {
	const { project, chat } = await seed();
	const { browser } = page;
	const things = await thingsStore(page.server.host, context);
	const rename = (session: string, name: string) =>
		things.renameWorkspace({ workspace: session as unknown as WorkspaceId, name }, context);
	// A session's workspace is the session.
	const own = chat as unknown as WorkspaceId;
	await page.open(targetPath([pi, project, own], { kind: "workspace", workspace: own }));
	await browser.wait(`document.querySelector("[data-projects-chip]") !== null`);
	await browser.settled("[data-projects-chip]");
	await browser.click("[data-projects-chip]");
	const open = async (group: string) => {
		await browser.wait(`document.querySelectorAll("[data-projects-thread]").length === 5`);
		await browser.settled("[data-projects-overview]");
		const row = `[data-projects-group=${group}] li:first-child`;
		const thread = await browser.evaluate<string>(
			`document.querySelector(${JSON.stringify(row)}).dataset.projectsThread`,
		);
		await browser.click(`${row} a`);
		await browser.wait(`document.querySelector('[data-projects-thread-pane="${thread}"]') !== null`);
		await browser.settled("[data-projects-thread-pane]");
		return thread;
	};
	const line = `document.querySelector("[data-projects-thread-name]")`;
	// The whole name and nothing of it cut: no box around the text smaller than it.
	const whole = (name: string) =>
		browser.wait(
			`(() => { const e = ${line}; return e?.textContent === ${JSON.stringify(name)} && e.scrollWidth <= e.clientWidth && e.parentElement.scrollHeight <= e.parentElement.clientHeight; })()`,
		);
	const level = `(() => { const feet = [...document.querySelectorAll("[data-projects-chip]")].map((e) => e.getBoundingClientRect().bottom); return feet.length === 2 && Math.abs(feet[0] - feet[1]) < 1; })()`;

	const first = await open("review");
	// A name its header has room for isn't said twice.
	await browser.wait(
		`document.querySelector("[data-coding-session-header]")?.textContent.includes("Cache the product")`,
	);
	assert.equal(await browser.evaluate(`${line} === null`), true);
	await browser.wait(level);
	const long = "Cache the product list of the shop's front page for signed-in customers";
	await rename(first, long);
	await whole(long);
	await browser.wait(level);
	await shot("thread-name-desktop");
	const renamed = "Cache the product list of the shop's front page for everyone but signed-in customers";
	await rename(first, renamed);
	await whole(renamed);

	// A second thread named much the same: its tab is cut alike, its line tells it apart.
	await browser.click("[data-projects-thread-pane] [data-projects-chip]");
	const second = await open("waiting");
	const other = "Cache the product list of the shop's front page in the browser";
	await rename(second, other);
	await whole(other);
	await browser.wait(level);
	await shot("thread-names-desktop");
	await rename(second, "Browser cache");
	await browser.wait(`${line} === null`);
});

it("shows a thread whose own area holds its own tab, without end", { skip: BROWSER_SKIP }, async () => {
	const { project, chat } = await seed();
	const { browser } = page;
	const openOverview = async (session: string) => {
		const own = session as unknown as WorkspaceId;
		await page.open(targetPath([pi, project, own], { kind: "workspace", workspace: own }));
		await browser.wait(`document.querySelector("[data-projects-chip]") !== null`);
		await browser.settled("[data-projects-chip]");
		await browser.click("[data-projects-chip]");
		await browser.wait(`document.querySelectorAll("[data-projects-thread]").length === 5`);
		await browser.settled("[data-projects-overview]");
	};
	const row = "[data-projects-group=review] li:first-child a";
	await openOverview(chat);
	const thread = (await browser.evaluate(
		`document.querySelector("[data-projects-group=review] [data-projects-thread]").dataset.projectsThread`,
	)) as string;
	// In the thread itself its own tab is a link.
	await openOverview(thread);
	await browser.click(row);
	await browser.wait(`document.querySelector("[data-projects-thread-link]") !== null`);
	// Beside the chat the thread shows with that tab in its area.
	const own = chat as unknown as WorkspaceId;
	await page.open(targetPath([pi, project, own], { kind: "workspace", workspace: own }));
	await browser.wait(`document.querySelector("[data-projects-overview]") !== null`);
	await browser.settled("[data-projects-overview]");
	await browser.click(row);
	await browser.wait(`document.querySelector("[data-projects-thread-pane] [data-projects-thread-link]") !== null`);
	await browser.settled("[data-projects-thread-pane]");
	await browser.wait(`document.querySelectorAll("[data-projects-thread-pane]").length === 1`);
	await shot("thread-in-itself");
});

it("draws the threads' news as cards in the chat, and opens a thread beside it", { skip: BROWSER_SKIP }, async () => {
	// The first run of the chat waits for a file, so that the news after the first is queued until then.
	const go = join(folder, "go");
	const waiting = `await tools.bash({ command: ${JSON.stringify(`until [ -e "${go}" ]; do sleep 0.1; done`)} });`;
	const script = [callAnswer("codemode", { code: waiting }), "Noted."];
	const provider = await testModelProvider(page.server, { workspace: pi, by: page.as, script }, context);
	const { project, chat } = await seed({ provider, model: ids.model("faux-1"), thinking: "off" });
	const { browser } = page;
	// What the follower has of the server, for its own way to the chat.
	const runtime = { value: { host: page.server.host } as unknown as ServerRuntime };
	const tell = async (title: string, text: (thread: Named) => string, news: (thread: Named) => ThreadNews) => {
		const thread = { session: await sessionIn(project, title), title };
		const from = { newsOf: title };
		await say(
			runtime,
			{ to: chat, from, text: text(thread), news: news(thread), requestId: thread.session },
			context,
		);
		return thread.session;
	};
	type Named = { readonly session: SessionId; readonly title: string };
	const report = (title: string, outcome: Parameters<typeof reportNews>[1]) =>
		tell(
			title,
			(thread) => reportText(thread, outcome.kind === "failed" ? { ...outcome, reason: "" } : outcome),
			(thread) => reportNews(thread, outcome),
		);
	const card = (at: number) => `document.querySelectorAll("[data-projects-report]")[${at}]`;

	const title = "Fix the <b>login</b> test";
	const markup = "<img src=x onerror=alert(1)> and <script>alert(2)</script>";
	const said = `## Done\n\nThe **login** test passes again: \`a < b && b > c\`.\n\n- one\n- two\n\n${markup}`;
	const thread = await report(title, { kind: "answered", text: said });
	const own = chat as unknown as WorkspaceId; // a session's workspace is the session
	await page.open(targetPath([pi, project, own], { kind: "workspace", workspace: own }));
	await browser.wait(`${card(0)} !== undefined`);
	// Queued behind the run, a report is a card already.
	await report("Trace the slow checkout", { kind: "failed" });
	await browser.wait(`${card(1)}?.closest("[data-pending]") != null`);
	await browser.settled("[data-projects-report=failed]");
	await shot("report-queued");
	await writeFile(go, "");
	await browser.wait(`${card(1)}.closest("[data-pending]") === null`);

	// Markdown drawn, what looks like HTML as it was written, in the answer and the title; no tag of the model's text.
	await browser.wait(`${card(0)}.querySelectorAll("li").length === 2`);
	assert.equal(await browser.evaluate(`${card(0)}.querySelector("strong").textContent`), "login");
	assert.equal(await browser.evaluate(`${card(0)}.querySelector("code").textContent`), "a < b && b > c");
	assert.equal(await browser.evaluate(`${card(0)}.querySelector("b, img, script")`), null);
	const words = await browser.evaluate<string>(`${card(0)}.textContent`);
	assert.ok(words.includes(markup) && words.includes("Finished"), words);
	assert.ok((await browser.evaluate<string>(`${card(0)}.closest("article").textContent`)).includes(title));
	assert.match(await browser.evaluate<string>(`${card(1)}.textContent`), /Failed.*Its run failed\./);
	const chatText = `document.querySelector('[data-coding-session="${chat}"]').textContent`;
	assert.doesNotMatch(await browser.evaluate<string>(chatText), /thread-report|&lt;/);

	// An added session, and a long report: folded, whole at a press, and said to be cut.
	await tell(
		"Old draft",
		(each) => addedText(each, "idle", "The draft is done."),
		(each) => addedNews(each, "idle", "The draft is done."),
	);
	const long = Array.from({ length: REPORT_MAX / 10 }, (_, at) => `Line ${at}.`).join("\n\n");
	await report("Write the handbook", { kind: "answered", text: long });
	// Data no version here wrote: said, and the chat goes on.
	await page.server.host.root(
		async (ctx) =>
			(await ctx.get(SessionControl, { session: chat })).send(
				{
					text: "News of another shape.",
					author: { kind: "plugin", plugin: projectsPlugin.name, name: "From elsewhere" },
					entry: { kind: ThreadNewsEntry.kind, data: { thread: 7, answer: null } },
					requestId: "elsewhere",
				},
				ctx,
			),
		context,
	);
	await browser.wait(`document.body.textContent.includes("This report can't be shown.")`);
	assert.match(
		await browser.evaluate<string>(`${card(2)}.textContent`),
		/Added as a thread · Idle.*The draft is done\./,
	);
	assert.match(await browser.evaluate<string>(`${card(3)}.textContent`), /Cut short\./);
	const height = `${card(3)}.getBoundingClientRect().height`;
	const folded = await browser.evaluate<number>(height);
	await shot("report-long");
	await browser.evaluate(`${card(3)}.querySelector("button[aria-expanded=false]").click()`);
	await browser.wait(`${height} > ${folded * 3}`);
	await browser.evaluate(`${card(3)}.querySelector("button[aria-expanded=true]").click()`);
	await browser.wait(`${height} === ${folded}`);

	// With a modifier the way to the thread is a plain link; a press opens the thread as a tab, and the chat stays.
	const open = `[data-projects-report=answered] [data-projects-report-open][href*="${thread}"]`;
	const prevented = `(() => {
		let prevented;
		addEventListener("click", (event) => { prevented = event.defaultPrevented; event.preventDefault(); }, { once: true });
		document.querySelector(${JSON.stringify(open)}).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true }));
		return prevented;
	})()`;
	await browser.evaluate(`${card(0)}.scrollIntoView({ block: "center" })`);
	assert.equal(await browser.evaluate(prevented), false);
	await browser.settled(open);
	await shot("report-cards");
	await browser.click(open);
	const pane = `document.querySelector('[data-projects-thread-pane="${thread}"] [data-coding-session="${thread}"]')`;
	await browser.wait(`${pane} !== null`);
	await browser.wait(`document.querySelector('[data-coding-session="${chat}"] [data-projects-report]') !== null`);
	await browser.wait(`location.pathname.includes(${JSON.stringify(chat)})`);
	await browser.settled("[data-projects-thread-pane]");
	await shot("report-beside");

	// On a phone it opens in place of the chat.
	await browser.size(PHONE);
	await page.open(targetPath([pi, project, own], { kind: "workspace", workspace: own }));
	await browser.wait(`document.querySelector(${JSON.stringify(open)}) !== null`);
	// Once the transcript stands at its end: its own scroll there would take the card away again.
	await browser.settled("[data-projects-chip]");
	await browser.evaluate(`document.querySelector(${JSON.stringify(open)}).scrollIntoView({ block: "center" })`);
	await browser.settled(open);
	await shot("report-phone");
	await browser.click(open);
	await browser.wait(`location.pathname.includes(${JSON.stringify(thread)})`);
});

it(
	"adds a session of the project as a thread, and links a file with what it is for",
	{ skip: BROWSER_SKIP },
	async () => {
		const { project, coordinator } = await seed();
		await writeFile(join(folder, "brand.md"), "Warm and short.");
		const session = await sessionIn(project, "Old draft");
		const { browser } = page;
		const overview = { kind: "thing", workspace: project, thing: coordinator } as const;
		await page.open(targetPath([pi, project], overview));
		const other = `[data-projects-other="${session}"]`;
		await browser.wait(`document.querySelector(${JSON.stringify(other)}) !== null`);
		await shot("others-desktop");
		// A session's workspace is the session.
		const own = session as unknown as WorkspaceId;
		await page.open(targetPath([pi, project, own], { kind: "workspace", workspace: own }));
		await browser.wait(`document.querySelector("[data-projects-add-thread]") !== null`);
		await browser.settled("[data-projects-chip]");
		await shot("session-desktop");
		await page.open(targetPath([pi, project], overview));
		await browser.click(`${other} button`);
		await browser.wait(`document.querySelector('[data-projects-thread="${session}"]') !== null`);
		await browser.wait(`document.querySelector("[data-projects-others]") === null`);

		await browser.click("[role=tab]:nth-of-type(2)");
		await browser.click("[data-projects-add=file]");
		await browser.wait(
			`document.querySelector("[data-files-picker=file] [role=listbox], [data-files-picker=file] li, [data-files-picker=file] button") !== null`,
		);
		await browser.settled("[data-files-picker=file]");
		await shot("context-picker");
		const row = `[...document.querySelectorAll("[data-files-picker=file] *")].find((e) => e.children.length === 0 && e.textContent === "brand.md")`;
		await browser.wait(`${row} !== undefined`);
		await browser.call("Runtime.evaluate", { expression: `${row}.click()` });
		const file = `[data-projects-file=${JSON.stringify(join(await realpath(folder), "brand.md"))}]`;
		await browser.wait(`document.querySelector(${JSON.stringify(file)}) !== null`);
		await browser.type(`${file} input`, "Tone of voice");
		await browser.enter();
		await browser.wait(`document.querySelector(${JSON.stringify(`${file} form button`)}) === null`);
		await shot("context-desktop");
		const linked = await page.server.host.root(
			async (ctx) =>
				(await (await ctx.get(ProjectsStore, {})).context.ofProject.page({ coordinator }, 10, ctx)).items,
			context,
		);
		assert.deepEqual(
			linked.map(({ kind, note }) => ({ kind, note })),
			[{ kind: "file", note: "Tone of voice" }],
		);
		// Gone from the folder: said at the next look, the link kept.
		await rm(join(folder, "brand.md"));
		await page.open(targetPath([pi, project], overview));
		await browser.click("[role=tab]:nth-of-type(2)");
		await browser.wait(`document.querySelector(${JSON.stringify(file)})?.textContent.includes("Can't be found now")`);
		await shot("context-missing");
	},
);

it(
	"offers to make a session a thread as Pi's Move dialog moves it into the project",
	{ skip: BROWSER_SKIP },
	async () => {
		const { project, coordinator } = await seed();
		const session = await sessionIn(pi, "Loose ends");
		const { browser } = page;
		await page.open(targetPath([pi], { kind: "workspace", workspace: session as unknown as WorkspaceId }));
		const link = `[...document.querySelectorAll("a")].find((e) => e.textContent.includes("Loose ends"))`;
		await browser.wait(`${link} !== undefined`);
		await browser.call("Runtime.evaluate", {
			expression: `${link}.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 90, clientY: 190 }))`,
		});
		const item = `[...document.querySelectorAll("[role=menuitem]")].find((e) => /^Move/.test(e.textContent))`;
		await browser.wait(`${item} !== undefined`);
		await browser.call("Runtime.evaluate", { expression: `${item}.click()` });
		await browser.wait(`document.querySelector("[data-things-move]") !== null`);
		await browser.click(`[data-things-move-into="${project}"]`);
		await browser.click(`[data-things-move-here="${project}"]`);
		await browser.wait(`document.querySelector("[data-things-move-option=moveAddsThread]") !== null`);
		await browser.settled("[data-things-move]");
		await shot("move-desktop");
		await browser.click("[data-things-move-confirm]");
		await browser.wait(`document.querySelector("[data-things-move]") === null`);
		const isThread = async () =>
			page.server.host.root(
				async (ctx) => (await (await ctx.get(ProjectsStore, {})).thread({ coordinator, session }, ctx)) !== null,
				context,
			);
		// Its add runs after the move, before this page goes.
		while (!(await isThread())) await browser.settled("body");
		await page.open(targetPath([pi, project], { kind: "thing", workspace: project, thing: coordinator }));
		const thread = `[data-projects-thread="${session}"]`;
		await browser.wait(`document.querySelector(${JSON.stringify(thread)})?.textContent.includes("Loose ends")`);
	},
);

it("offers New coordinated project below New", { skip: BROWSER_SKIP }, async () => {
	const { browser } = page;
	await page.open(targetPath([pi], { kind: "workspace", workspace: pi }));
	await browser.wait(`document.querySelector("[data-projects-new]") !== null`);
	await browser.click("[data-projects-new]");
	await browser.wait(`document.querySelector("[data-projects-new-form]") !== null`);
	await browser.settled("[data-projects-new-form]");
	await shot("new-desktop");
	await browser.type("[data-projects-new-form] input", "Bakery");
	await browser.click("[data-projects-folder] button");
	await browser.wait(`document.activeElement?.tagName === "INPUT"`);
	await browser.call("Input.insertText", { text: folder });
	const use = `[...document.querySelectorAll("[role=option]")].find((option) => option.textContent.startsWith("Use "))`;
	await browser.wait(`${use} !== undefined`);
	await shot("new-folder");
	await browser.enter();
	await browser.wait(`document.querySelector("[data-projects-folder]").textContent.includes("pi-projects-")`);
	await browser.type("[data-projects-goal]", "Sell more bread");
	await browser.click("[data-projects-new-form] > button:last-of-type");
	await browser.wait(`document.querySelector("[data-projects-chip]") !== null`);
	await browser.wait(`document.body.textContent.includes("Bakery chat")`);
	await shot("new-made");
});
