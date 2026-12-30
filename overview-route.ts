// The overview's piece of the address: its tab, none for the threads.

import type { RouteShape } from "@earendil-works/pi-roam/v1/web";

/** The overview's tabs. */
export const TABS = ["threads", "context", "memory", "settings"] as const;

/** One of the overview's tabs (see `TABS`). */
export type OverviewTab = (typeof TABS)[number];

/** The tab `text` names, if it names one. */
export const tabOf = (text: unknown): OverviewTab | undefined => TABS.find((tab) => tab === text);

/** The overview's piece (see the file's head). */
export const OverviewRoute: RouteShape<OverviewTab> = {
	parse: (segments) => {
		if (segments.length === 0) return { value: "threads", inner: [] };
		const tab = segments.length === 1 ? tabOf(segments[0]) : undefined;
		return tab === undefined ? undefined : { value: tab, inner: [] };
	},
	format: (tab) => (tab === "threads" ? [] : [tab]),
};
