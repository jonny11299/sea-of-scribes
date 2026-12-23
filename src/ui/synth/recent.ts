/** What was used last on this device, newest first. */
const KEY = 'sos.recent.v1';
export const RECENT_SHOWN = 10;
/** More are kept than shown, so the list stays full when a file is deleted. */
const KEPT = 40;

export interface Recent {
	presets: string[];
	samples: string[];
}

export function loadRecent(): Recent {
	const list = (v: unknown) =>
		Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
	try {
		const d = JSON.parse(localStorage.getItem(KEY) ?? '{}');
		return { presets: list(d.presets), samples: list(d.samples) };
	} catch {
		return { presets: [], samples: [] };
	}
}

export function saveRecent(r: Recent) {
	localStorage.setItem(KEY, JSON.stringify(r));
}

export function used(list: string[], id: string): string[] {
	return [id, ...list.filter((x) => x !== id)].slice(0, KEPT);
}
