// Runs the tests named by its arguments from a copy of the plugin outside its repository, `node_modules` linked back.
//
// Pi Roam's plugin build copies the built-in plugins' contracts (`/v1/sessions`, ...) from the running Pi Roam's folder
// and refuses files under a `node_modules` inside the plugin's own folder. In an install the two are apart; in this
// repository's tests Pi Roam is the dev dependency inside the plugin, so every such import would be refused. From the
// copy, the link's real path lies outside the plugin again, as in an install.
import { spawnSync } from "node:child_process";
import { cp, mkdtemp, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repository = dirname(dirname(fileURLToPath(import.meta.url)));
const LEFT_OUT = new Set(["node_modules", ".git"]);

const stage = await realpath(await mkdtemp(join(tmpdir(), "pi-projects-stage-")));
const plugin = join(stage, basename(repository));
try {
	await cp(repository, plugin, { recursive: true, filter: (source) => !LEFT_OUT.has(basename(source)) });
	await symlink(join(repository, "node_modules"), join(plugin, "node_modules"));
	const flags = ["--disable-warning=ExperimentalWarning", "--import", "@earendil-works/pi-roam/v1/testing/register"];
	const run = spawnSync(process.execPath, [...flags, "--test", "--test-timeout=60000", ...process.argv.slice(2)], {
		cwd: plugin,
		stdio: "inherit",
	});
	process.exitCode = run.status ?? 1;
} finally {
	await rm(stage, { recursive: true, force: true });
}
