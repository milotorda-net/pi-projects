// The page on a real server: New coordinated project's form, the overview with its groups, a setting saved, and the way
// to the chat with the Project button under its composer. Needs Chrome or Chromium. Screenshots go to `PI_ROAM_SHOTS`.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type SessionId, uuidv7, type WorkspaceId } from "@earendil-works/pi-roam/v1";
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
	await browser.settled("[role=tab]:nth-of-type(3)");

	await browser.click("[role=tab]:nth-of-type(3)");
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
