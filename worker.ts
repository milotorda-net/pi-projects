// The plugin on a session's worker: what the project's nearest coordinator gives the session's agents. Every session of
// the project reads its goal, instructions, context files and notes; the main agent of the chat and of each thread also reads its part
// in it, and gets the tools of that part. The part is given again when the session's role changes (a thread is recorded
// before its first message, so it starts as one).

import { agentKind, defineFacet, withTicks } from "@earendil-works/pi-roam/v1";
import { againWhen, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { CoordinatorKind } from "./contract.ts";
import { projectText, roleText } from "./sections.ts";
import { DESCRIPTION, projectTools } from "./tools.ts";

export default defineFacet((_host, self) => {
	thingHarness(self, CoordinatorKind, (things, { agent }) => {
		// An `override` kind: the nearest applies.
		const nearest = things.at(-1);
		const read = nearest === undefined ? undefined : withTicks(nearest.ref, "read");
		if (nearest === undefined || read === undefined) return {};
		const role = read.role.value;
		return {
			description: DESCRIPTION,
			tools: projectTools(nearest.thing, role),
			prompt: [
				{ key: "project", render: () => projectText(read.brief.value, read.context.value, read.notes.value) },
				{
					key: "project_role",
					// The main agent's alone: a subagent works for it, not for the project.
					render: ({ conversationId }) =>
						String(conversationId) === withTicks(agent, "read")?.main.value
							? roleText(role, agentKind(CoordinatorKind.name))
							: undefined,
				},
			],
			again: againWhen([read.role], (now) => now),
		};
	});
});
