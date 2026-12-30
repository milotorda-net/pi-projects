// The store's upgrades: threads version 1 wrote are read by the code now, none of them to be announced.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	epochNow,
	type Facet,
	type Host,
	method,
	NO_TIME,
	obj,
	openStore,
	type PiRoamPrincipal,
	Server,
	SessionId,
	sqliteBackend,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { CoordinatorId, CoordinatorKind } from "../contract.ts";
import { projectsPlugin } from "../plugin.ts";
import { ProjectsStore, serveStore, ThreadsV1 } from "../store.ts";

/** The store's object as version 1 served it, for its threads alone: the same name, so the same table. */
const OldStore = projectsPlugin.local("store", {
	version: 1,
	params: {},
	members: { put: method(obj({ coordinator: CoordinatorId, session: SessionId })) },
});
const oldFacet = defineFacet((host) => {
	host.serve(OldStore, (_params, self) => {
		const threads = self.table(ThreadsV1);
		return {
			put: (key, ctx) =>
				self.tx(async (tx) => {
					tx.put(threads, {
						...key,
						call: "call",
						title: "Fix login",
						run: "idle",
						flag: "none",
						note: "",
						link: "",
						resolved: false,
						startedAt: epochNow(),
						reportedAt: NO_TIME,
						failureTold: false,
					});
					return null;
				}, ctx),
		};
	});
});

/** A host on the store file at `path` with `facet` loaded, for `work`; closed after it. */
async function on(path: string, facet: Facet<PiRoamPrincipal>, work: (host: Host<PiRoamPrincipal>) => Promise<void>) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load([{ name: "projects", facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}

it("reads the threads version 1 wrote", async () => {
	const folder = await mkdtemp(join(tmpdir(), "pi-projects-"));
	const path = join(folder, "store.db");
	const key = { coordinator: ids.thing("c", CoordinatorKind), session: ids.session("s") };
	try {
		await on(path, oldFacet, async (host) => {
			await (await host.get(OldStore, {}, context)).put(key, context);
		});
		await on(
			path,
			defineFacet((host) => serveStore(host)),
			async (host) => {
				const thread = await (await host.get(ProjectsStore, {}, context)).thread(key, context);
				assert.equal(thread?.title, "Fix login");
				assert.equal(thread?.unannounced, false);
			},
		);
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});
