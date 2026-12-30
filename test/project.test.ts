// The whole loop on a real server with a scripted model: a project's coordinator gets a chat, its agent starts a thread
// from a script, the thread's answer comes back to the chat by itself, and only the chat's agent may run threads.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView, EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { type CoordinatorId, CoordinatorKind } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let folder: string;
let owner: PagePerson;
let project: WorkspaceId;

/** Runs `fn` as the machine's owner, over their link. */
const asOwner = async <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> =>
	(await t.client(owner, context)).root(fn, context);

/** A project whose sessions use a model answering with `script`, one answer per request, the last one repeated. */
async function setUp(script: Parameters<typeof testModelProvider>[1]["script"]): Promise<void> {
	const by = { kind: "person", person: owner.person } as const;
	const pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const provider = await testModelProvider(t, { workspace: pi, by: owner, script }, context);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	project = await t.host.root(async (ctx) => {
		const input = { folder: ids.folder(folder), model };
		return (await makeWorkspace(await ctx.get(Things, {}), Project, { workspace: pi, name: "Shop", input, by }, ctx))
			.workspace;
	}, context);
}

/** Makes the project's coordinator as the owner, and answers it with its chat. */
async function coordinate(input: { goal?: string }): Promise<{ coordinator: CoordinatorId; chat: SessionId }> {
	return asOwner(async (ctx) => {
		const place = await ctx.get(Workspace, { workspace: project });
		await until(place.state, () => place.makeThing !== undefined, within("Make in the project", ctx));
		const made = await place.makeThing!({ kind: CoordinatorKind.name, name: "Coordinator", input }, ctx);
		const coordinator = made.thing as CoordinatorId; // made of this kind just above
		const { session } = await (await edited(coordinator, ctx)).openChat({}, ctx);
		return { coordinator, chat: session };
	});
}

/** The coordinator as the owner edits it. */
async function edited(coordinator: CoordinatorId, ctx: Ctx<PiRoamPrincipal>) {
	const held: Reference<typeof CoordinatorKind.contract> = await ctx.get(CoordinatorKind.contract, {
		workspace: project,
		thing: coordinator,
	});
	await until(held.state, () => withTicks(held, "edit") !== undefined, within("Edit", ctx));
	return withTicks(held, "edit")!;
}

/** The main conversation of `session`, as the owner. */
async function conversation(session: SessionId, ctx: Ctx<PiRoamPrincipal>) {
	const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
	const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
	const main = (await until(agent.main!, (key) => key !== null, within("its main conversation", ctx)))!;
	return ctx.get(AgentConversation, { session, conversation: main });
}

async function write(session: SessionId, text: string): Promise<void> {
	await asOwner(async (ctx) => {
		const feed = await conversation(session, ctx);
		await withTicks(feed, "send")!.submit({ parts: [text], whenBusy: "steer", requestId: uuidv7() }, ctx);
	});
}

/** Waits until `session`'s transcript, as the model reads it, says `text`; answers the whole of it. */
async function says(session: SessionId, text: string): Promise<string> {
	return asOwner(async (ctx) => {
		const feed = withTicks(await conversation(session, ctx), "read")!;
		const all = (view: ConversationView | null) =>
			(view?.entries ?? []).map((entry: EntryRecord) => JSON.stringify(entry.model ?? null)).join("\n");
		const view = await until(
			feed.view,
			(now) => all(now as ConversationView | null).includes(text),
			within(`"${text}" in the transcript`, ctx),
		);
		return all(view as ConversationView | null);
	});
}

beforeEach(async () => {
	folder = await mkdtemp(join(tmpdir(), "pi-projects-"));
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
});
afterEach(async () => {
	await t?.close(context);
	await rm(folder, { recursive: true, force: true });
});

/** How a report ends in the chat: the prompts name its start only. */
const REPORT_END = "</thread-report>";

/** How many reports the chat got. */
const reportsIn = (heard: string) => heard.split(REPORT_END).length - 1;

const START =
	'const { thread } = await tools.milo__projects__coordinator__start({ title: "Fix login", task: "Fix the login test." }); ' +
	'await tools.milo__projects__coordinator__remember({ name: "branch", text: "Target main." }); return thread;';

it("starts a thread from the chat and brings its answer back", async () => {
	await setUp([callAnswer("codemode", { code: START }), "All done."]);
	const { coordinator, chat } = await coordinate({});
	await write(chat, "Please fix the login test.");
	const heard = await says(chat, REPORT_END);
	assert.match(heard, /state=\\"answered\\"/);
	assert.match(heard, /All done\./);
	await asOwner(async (ctx) => {
		const { threads, notes, brief } = await edited(coordinator, ctx);
		const [thread, ...more] = await until(
			threads,
			([first]) => first?.run === "idle",
			within("the thread idle", ctx),
		);
		assert.equal(more.length, 0);
		assert.equal(thread!.title, "Fix login");
		assert.equal(brief.value.chat, chat);
		assert.deepEqual(
			notes.value.map(({ name, text }) => ({ name, text })),
			[{ name: "branch", text: "Target main." }],
		);
		// The thread read its task as the coordinator's message.
		await says(thread!.session, "Fix the login test.");
	});
});

it("opens one chat however often it is asked, and gives it the first message for a goal", async () => {
	await setUp(["Three threads I would start."]);
	const { coordinator, chat } = await coordinate({ goal: "Ship the shop" });
	const again = await asOwner(async (ctx) => {
		const project = await edited(coordinator, ctx);
		return Promise.all([project.openChat({}, ctx), project.openChat({}, ctx)]);
	});
	assert.deepEqual(again, [{ session: chat }, { session: chat }]);
	await says(chat, "Three threads I would start.");
});

it("starts nothing while paused, and says so", async () => {
	await setUp([callAnswer("codemode", { code: START }), "Can't start it."]);
	const { coordinator, chat } = await coordinate({});
	await asOwner(async (ctx) => (await edited(coordinator, ctx)).setPaused({ paused: true }, ctx));
	await write(chat, "Please fix the login test.");
	await says(chat, "this project is paused");
	await asOwner(async (ctx) => assert.deepEqual((await edited(coordinator, ctx)).threads.value, []));
});

it("lets only the chat's agent run threads", async () => {
	await setUp(["Nothing to do."]);
	const { coordinator, chat } = await coordinate({});
	const other = await asOwner(async (ctx) => {
		const place = await ctx.get(Workspace, { workspace: project });
		await until(place.state, () => place.makeWorkspace !== undefined, within("Make in the project", ctx));
		const made = await place.makeWorkspace!({ kind: SessionWorkspace.name, name: "Other", input: {} }, ctx);
		return sessionOf(made.workspace);
	});
	/** Starts a thread as the agents of `session`, over the way their tools take. */
	const startAs = (session: SessionId) =>
		t.host.root(
			async (ctx) => {
				const held = await ctx.get(CoordinatorKind.contract, { workspace: session, thing: coordinator });
				await until(held.state, () => withTicks(held, "work") !== undefined, within("Work", ctx));
				return withTicks(held, "work")!.startThread({ title: "Mine", task: "Do it.", call: uuidv7() }, ctx);
			},
			context,
			{ principal: { kind: "worker", session } },
		);
	await assert.rejects(startAs(other), /only the project's coordinator/);
	const { session: thread } = await startAs(chat);
	await assert.rejects(startAs(thread), /only the project's coordinator/);
	// One at a time from now on: a second thread waits for the first.
	await asOwner(async (ctx) => {
		const project = await edited(coordinator, ctx);
		assert.equal(project.threads.value.length, 1);
		await project.setParallel({ parallel: 1 }, ctx);
		await until(project.threads, ([first]) => first?.run === "idle", within("the thread idle", ctx));
	});
	const both = await Promise.allSettled([startAs(chat), startAs(chat)]);
	assert.deepEqual(both.map(({ status }) => status).sort(), ["fulfilled", "rejected"]);
});

it("holds reports back while paused and brings them on resume, a resolved thread's too once it works again", async () => {
	await setUp([callAnswer("codemode", { code: START }), "All done."]);
	const { coordinator, chat } = await coordinate({});
	await write(chat, "Please fix the login test.");
	assert.equal(reportsIn(await says(chat, REPORT_END)), 1);
	const thread = await asOwner(async (ctx) => {
		const project = await edited(coordinator, ctx);
		const [first] = await until(project.threads, ([one]) => one?.run === "idle", within("the thread idle", ctx));
		await project.resolveThread({ session: first!.session, resolved: true }, ctx);
		await project.setPaused({ paused: true }, ctx);
		return first!;
	});
	await write(thread.session, "One more thing.");
	await asOwner(async (ctx) => {
		const project = await edited(coordinator, ctx);
		const again = await until(
			project.threads,
			([one]) => one?.resolved === false && one.run === "idle",
			within("the thread open and idle again", ctx),
		);
		assert.equal(again.length, 1);
		assert.equal(reportsIn(await says(chat, REPORT_END)), 1, "held back while paused");
		await project.setPaused({ paused: false }, ctx);
	});
	await asOwner(async (ctx) => {
		const feed = withTicks(await conversation(chat, ctx), "read")!;
		await until(
			feed.view,
			(view) => reportsIn(JSON.stringify((view as ConversationView | null)?.entries ?? [])) === 2,
			within("the second report", ctx),
		);
	});
});

it("gives the project a new chat once the old one is archived", async () => {
	await setUp(["Hello."]);
	const { coordinator, chat } = await coordinate({});
	const next = await asOwner(async (ctx) => {
		const place = await ctx.get(Workspace, { workspace: project });
		await until(place.state, () => place.archiveWorkspace !== undefined, within("Move in the project", ctx));
		await place.archiveWorkspace!({ workspace: chat, archived: true }, ctx);
		return (await (await edited(coordinator, ctx)).openChat({}, ctx)).session;
	});
	assert.notEqual(next, chat);
});
