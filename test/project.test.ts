// The whole loop on a real server with a scripted model: a project's coordinator gets a chat, its agent starts a thread
// from a script, the thread's answer comes back to the chat by itself, and only the chat's agent may run threads.
import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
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
	sleep,
	ThingsList,
	until,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { drawnInput } from "@earendil-works/pi-roam/v1/harness";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	type PagePerson,
	person,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView, EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { type CoordinatorId, CoordinatorKind, type ThreadNews, ThreadNewsEntry } from "../contract.ts";
import { projectsPlugin } from "../plugin.ts";
import { addedText, reportText } from "../words.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let folder: string;
let owner: PagePerson;
let project: WorkspaceId;

/** Runs `fn` as the machine's owner, over their link. */
const asOwner = async <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> =>
	(await t.client(owner, context)).root(fn, context);

/**
 * A project whose sessions use a model answering with `script`, one answer per request, the last one repeated; `null`:
 * they have no model, so each run fails.
 */
async function setUp(script: Parameters<typeof testModelProvider>[1]["script"] | null): Promise<void> {
	const by = { kind: "person", person: owner.person } as const;
	const pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const model =
		script === null
			? null
			: ({
					provider: await testModelProvider(t, { workspace: pi, by: owner, script }, context),
					model: ids.model("faux-1"),
					thinking: "off",
				} as const);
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

/** Waits until the chat got `count` messages of threads: each as the model reads it (past the sender's), and as drawn. */
async function newsIn(chat: SessionId, count: number): Promise<{ text: unknown; by: unknown; news: ThreadNews }[]> {
	return asOwner(async (ctx) => {
		const feed = withTicks(await conversation(chat, ctx), "read")!;
		const all = (view: unknown) =>
			((view as ConversationView | null)?.entries ?? []).filter(({ kind }) => kind === ThreadNewsEntry.kind);
		const view = await until(feed.view, (now) => all(now).length >= count, within(`${count} messages`, ctx));
		return all(view).map((entry) => {
			const [, said, ...more] = entry.model![0]!.content as { text: string }[];
			assert.deepEqual(more, []);
			const { author, data } = drawnInput(entry)!;
			return { text: said!.text, by: author, news: data as ThreadNews };
		});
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
		const { session, title } = thread!;
		assert.deepEqual(await newsIn(chat, 1), [
			{
				text: reportText({ session, title }, { kind: "answered", text: "All done." }),
				by: { kind: "plugin", plugin: projectsPlugin.name, name: title },
				news: { thread: session, title, added: false, state: "answered", answer: "All done.", cut: false },
			},
		]);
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

/** Makes a session in `place` as the owner; `model: null`: without one, so each of its runs fails. */
const makeSession = (place: WorkspaceId, name: string, input: { model?: null } = {}): Promise<SessionId> =>
	asOwner(async (ctx) => {
		const held = await ctx.get(Workspace, { workspace: place });
		await until(held.state, () => held.makeWorkspace !== undefined, within("Make in the place", ctx));
		const made = await held.makeWorkspace!({ kind: SessionWorkspace.name, name, input }, ctx);
		return sessionOf(made.workspace);
	});

/** Moves `session` from `from` to `to` as the owner. */
const moveSession = (session: SessionId, from: WorkspaceId, to: WorkspaceId): Promise<void> =>
	asOwner(async (ctx) => {
		const held = await ctx.get(Workspace, { workspace: from });
		await until(held.state, () => held.moveWorkspace !== undefined, within("Move in the place", ctx));
		await held.moveWorkspace!({ workspace: session, to }, ctx);
	});

it("lets only the chat's agent run threads", async () => {
	await setUp(["Nothing to do."]);
	const { coordinator, chat } = await coordinate({});
	const other = await makeSession(project, "Other");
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

it("takes a session moved into the project as a thread, tells the chat once, and lets it go when it moves away", async () => {
	await setUp(["The draft is done."]);
	const { coordinator, chat } = await coordinate({});
	const pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const session = await makeSession(project, "Old draft");
	await write(session, "Write the draft.");
	assert.doesNotMatch(await says(session, "The draft is done."), /You are a thread of this project/);
	await moveSession(session, project, pi);
	const add = (added: SessionId) =>
		asOwner(async (ctx) => (await edited(coordinator, ctx)).addThread({ session: added }, ctx));
	await assert.rejects(add(session), /no session of this project/);
	await assert.rejects(add(chat), /the project's chat/);
	await moveSession(session, pi, project);
	await add(session);
	await add(session);
	const heard = await says(chat, "</thread-added>");
	assert.match(heard, /title=\\"Old draft\\"/);
	assert.match(heard, /The draft is done\./);
	// What it answers from now on is a report, and what it said before is none.
	await write(session, "Polish it.");
	const reported = await says(chat, REPORT_END);
	assert.equal(reportsIn(reported), 1);
	// It ran before as an ordinary session: from this run on it reads a thread's part.
	await says(session, "You are a thread of this project");
	assert.equal(reported.split("</thread-added>").length - 1, 1);
	await asOwner(async (ctx) => {
		const { threads } = await edited(coordinator, ctx);
		assert.deepEqual(
			threads.value.map(({ title }) => title),
			["Old draft"],
		);
	});
	await moveSession(session, project, pi);
	await asOwner(async (ctx) => {
		const { threads } = await edited(coordinator, ctx);
		await until(threads, (rows) => rows.length === 0, within("the thread gone", ctx));
	});
});

it("draws an added session's news and a failure as what they are, the model's text as before", async () => {
	await setUp(null);
	const { coordinator, chat } = await coordinate({});
	const title = 'Old <b>"draft"</b>';
	const session = await makeSession(project, title);
	await asOwner(async (ctx) => (await edited(coordinator, ctx)).addThread({ session }, ctx));
	// The project hears of a session once its worker ran: reading its transcript starts it.
	await says(session, "");
	await newsIn(chat, 1);
	await write(session, "Polish it.");
	const by = { kind: "plugin", plugin: projectsPlugin.name, name: title };
	const drawn = { thread: session, title, answer: "", cut: false };
	assert.deepEqual(await newsIn(chat, 2), [
		{ text: addedText({ session, title }, "idle", ""), by, news: { ...drawn, added: true, state: "idle" } },
		{
			text: reportText({ session, title }, { kind: "failed", reason: "" }),
			by,
			news: { ...drawn, added: false, state: "failed" },
		},
	]);
});

it("keeps the news queued behind a run through a Stop, for the next run", async () => {
	// The first run that gets there, the chat's, holds until it is stopped; the thread's goes past it.
	const hold = `mkdir ${JSON.stringify(join(folder, "held"))} 2>/dev/null && sleep 50; true`;
	const code = `await tools.bash({ command: ${JSON.stringify(hold)} });`;
	await setUp([callAnswer("codemode", { code }), "All done."]);
	const { coordinator, chat } = await coordinate({});
	const add = async (title: string, input: { model?: null }) => {
		const session = await makeSession(project, title, input);
		await asOwner(async (ctx) => (await edited(coordinator, ctx)).addThread({ session }, ctx));
		// The project hears of a session once its worker ran: reading its transcript starts it.
		await says(session, "");
		return session;
	};
	/** What the chat holds: its news by title and state, how many answers it has, and whether it works. */
	const shown = (view: unknown) => {
		const { entries = [], docs = {} } = (view as ConversationView | null) ?? {};
		const inbox = (docs["pi.inbox"] as { items?: { entry?: { kind: string; data?: unknown } }[] } | undefined)?.items;
		const news = (all: readonly { kind: string; data?: unknown }[]) =>
			all
				.filter(({ kind }) => kind === ThreadNewsEntry.kind)
				.map((entry) => drawnInput(entry)!.data as ThreadNews)
				.map(({ title, added, state }) => `${title}: ${added ? "added" : state}`);
		return {
			queued: news((inbox ?? []).flatMap(({ entry }) => (entry === undefined ? [] : [entry]))),
			placed: news(entries),
			answers: entries.filter(({ model }) => model?.[0]?.role === "assistant").length,
			works: (docs["pi.live"] as { run?: unknown } | undefined)?.run !== undefined,
		};
	};
	await asOwner(async (ctx) => {
		const feed = await conversation(chat, ctx);
		const { view } = withTicks(feed, "read")!;
		const queued = (count: number) =>
			until(view, (now) => shown(now).queued.length === count, within(`${count} queued`, ctx));
		await write(chat, "Look around.");
		await until(view, (now) => shown(now).works && shown(now).answers === 1, within("the chat at work", ctx));
		const works = await add("Works", {});
		await queued(1);
		await write(works, "Polish it.");
		await queued(2);
		const fails = await add("Fails", { model: null });
		await queued(3);
		await write(fails, "Polish it.");
		const waiting = ["Works: added", "Works: answered", "Fails: added", "Fails: failed"];
		assert.deepEqual(shown(await queued(4)).queued, waiting);

		await withTicks(feed, "stop")!.abort(ctx);
		const stopped = shown(await until(view, (now) => !shown(now).works, within("the chat stopped", ctx)));
		assert.deepEqual(stopped.queued, waiting, "kept");
		// The Stop holds: nothing runs by itself, nor is anything said again.
		await sleep(1_500, ctx);
		assert.deepEqual(shown(view.value), stopped);

		await write(chat, "Go on.");
		const after = (now: unknown) => shown(now).answers > stopped.answers && !shown(now).works;
		const next = shown(await until(view, after, within("the next run", ctx)));
		assert.deepEqual(next, { queued: [], placed: waiting, answers: stopped.answers + 1, works: false });
	});
});

it("adds no session the person may not write to", async () => {
	await setUp(["Hello."]);
	const { coordinator } = await coordinate({});
	const session = await makeSession(project, "Mine alone");
	await asOwner(async (ctx) => {
		const held = await ctx.get(Workspace, { workspace: session });
		await until(held.state, () => held.setPrivate !== undefined, within("Share in the session", ctx));
		await held.setPrivate!({ private: true }, ctx);
	});
	const eva = await person(t, { name: "Eva", in: [project] }, context);
	const adding = (await t.client(eva, context)).root(
		async (ctx) => (await edited(coordinator, ctx)).addThread({ session }, ctx),
		context,
	);
	await assert.rejects(adding, /may not write to/);
});

it("links files and folders into the project, for the person and for the chat's agent", async () => {
	const file = join(await realpath(folder), "brand.md");
	const code = `await tools.milo__projects__coordinator__attach({ path: ${JSON.stringify(file)}, note: "Tone of voice" });`;
	await setUp([callAnswer("codemode", { code }), "Linked."]);
	await writeFile(file, "Warm and short.");
	const { coordinator, chat } = await coordinate({});
	await asOwner(async (ctx) => {
		const project = await edited(coordinator, ctx);
		assert.equal((await project.contextStart({}, ctx)).folder, await realpath(folder));
		await assert.rejects(project.addContext({ path: join(folder, "none.md") }, ctx), /nothing is at/);
		await project.addContext({ path: folder }, ctx);
	});
	await write(chat, "Every thread should know brand.md.");
	await says(chat, "Linked.");
	await asOwner(async (ctx) => {
		const project = await edited(coordinator, ctx);
		const linked = () => project.context.value.map(({ path, kind, note }) => ({ path, kind, note }));
		assert.deepEqual(linked(), [
			{ path: await realpath(folder), kind: "folder", note: "" },
			{ path: file, kind: "file", note: "Tone of voice" },
		]);
		assert.deepEqual(await project.dropContext({ path: file }, ctx), { dropped: true });
		await until(project.context, (rows) => rows.length === 1, within("the file taken out", ctx));
	});
});
