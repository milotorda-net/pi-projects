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
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	SHOTS,
	targetPath,
} from "@earendil-works/pi-roam/v1/testing";
import { type CoordinatorId, CoordinatorKind, type ThreadFlag, type ThreadRun } from "../contract.ts";
import { Coordination } from "../coordination.ts";
import { ProjectsStore } from "../store.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let page: OpenedPage;
let folder: string;
let pi: WorkspaceId;

beforeEach(async () => {
	if (BROWSER_SKIP) return;
	await mkdir(SHOTS, { recursive: true });
	folder = await mkdtemp(join(tmpdir(), "pi-projects-"));
	page = await openPage({ plugins: [ROOT], as: owner, viewport: DESKTOP }, context);
	pi = await page.server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
});
afterEach(async () => {
	await page?.close(context);
	if (folder !== undefined) await rm(folder, { recursive: true, force: true });
});

/** A project with a coordinator, its chat, and a thread in each group. */
async function seed(): Promise<{ project: WorkspaceId; coordinator: CoordinatorId; chat: SessionId }> {
	const by = { kind: "person", person: page.as.person } as const;
	return page.server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const { workspace: project } = await makeWorkspace(
			things,
			Project,
			{ workspace: pi, name: "Shop", input: { folder: ids.folder(folder), model: null }, by },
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
