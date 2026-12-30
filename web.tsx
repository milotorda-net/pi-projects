// The plugin's web facet: the coordinator's overview, make form and Settings part, the chip under a session's composer,
// the Move dialog's line, and New coordinated project.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { command, LayersIcon, moveOption, pageHold, Recommended, thingPage } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { movedIsThread } from "./add-thread.ts";
import { CoordinatorKind, OverviewView } from "./contract.ts";
import { CoordinatorMake } from "./coordinator-make.tsx";
import { messages } from "./messages.ts";
import { NewProjectCommand, NewProjectHold, NewProjectSection } from "./new-project.tsx";
import { OVERVIEW_READ, Overview } from "./overview.tsx";
import { OverviewRoute } from "./overview-route.ts";
import { projectsPlugin } from "./plugin.ts";
import { ProjectPart } from "./project-chip.tsx";
import { CoordinatorSettings, SETTINGS_READ } from "./project-settings.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, CoordinatorKind, {
		title: messages.message("kindTitle"),
		icon: LayersIcon,
		make: { component: CoordinatorMake },
		views: [
			{
				id: OverviewView,
				title: messages.message("overview"),
				area: "main",
				component: Overview,
				route: OverviewRoute,
				read: OVERVIEW_READ,
			},
		],
		settings: { component: CoordinatorSettings, read: SETTINGS_READ },
	});
	self.contribute(Recommended, [{ place: Project, app: CodingApp, kinds: [CoordinatorKind] }]);
	self.contribute(CodingRailSections, [
		{ slot: "header", part: projectsPlugin.id("new-project"), order: 1, component: NewProjectSection },
	]);
	composerPart(self, { slot: "below", part: projectsPlugin.id("project"), component: ProjectPart });
	moveOption(self, movedIsThread);
	command(self, NewProjectCommand);
	pageHold(self, NewProjectHold);
	self.contribute(Translations, messages.translations);
});
