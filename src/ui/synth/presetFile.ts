/** A preset file: a name, tags and the whole patch. Samples are referred to by their file in samples/user. */
import { fileNameFor } from './library';

export interface PresetFile {
	name: string;
	tags: string[];
	patch: unknown;
}

export function writePresetFile(p: PresetFile): string {
	return JSON.stringify({ app: 'sea-of-scribes', version: 1, ...p }, null, '\t');
}

/** Reads a preset file, or null if it isn't one. A file renamed in Finder goes by its new name. */
export function readPresetFile(file: string, text: string): PresetFile | null {
	try {
		const d = JSON.parse(text);
		if (!d || typeof d !== 'object' || !d.patch || typeof d.patch !== 'object') return null;
		const stem = file.replace(/\.json$/i, '');
		// Upper and lower case don't count: they are the same file on Mac and Windows.
		const same = (a: string, b: string) =>
			a.normalize('NFC').toLowerCase() === b.normalize('NFC').toLowerCase();
		const own = typeof d.name === 'string' && same(fileNameFor(d.name), stem);
		return {
			name: own ? d.name : stem,
			tags: Array.isArray(d.tags) ? d.tags.filter((t: unknown) => typeof t === 'string') : [],
			patch: d.patch
		};
	} catch {
		return null;
	}
}

/** "Lead, dark  ,LEAD" → ["lead", "dark"]. */
export function parseTags(text: string): string[] {
	const tags = text
		.split(',')
		.map((t) => t.trim().replace(/^#/, '').toLowerCase())
		.filter(Boolean);
	return [...new Set(tags)];
}
