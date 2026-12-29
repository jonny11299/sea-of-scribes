/**
 * The preset and sample folders as the Synth Engine page shows them: Default (ships with the app), User (this
 * device's library) and what was used last. Files put in the user folders by hand show up when the window gets
 * the focus back.
 */
import { PRESETS, PRESET_NAMES, currentPresetId } from '../../audio/patch';
import { BUILTIN } from '../../audio/samples';
import { INSTRUMENTS, INST_PREFIX } from '../../audio/instruments';
import { listFiles } from './library';
import { readPresetFile } from './presetFile';
import { RECENT_SHOWN, loadRecent, saveRecent, used } from './recent';

export interface PresetEntry {
	/** 'default:<name>' or 'user:<file>'. */
	id: string;
	name: string;
	tags: string[];
	/** The patch as saved; run it through migrate(). */
	patch: () => unknown;
}

export interface SampleEntry {
	/** The slot source that plays it: 'builtin:<name>', 'lib:<file>' or 'inst:<id>' (a multi-sample instrument). */
	id: string;
	name: string;
}

const DEFAULT_TAGS: Record<string, string[]> = {
	'Sine Synth': ['synth', 'soft'],
	'Tri Synth': ['synth', 'soft'],
	'Saw Synth': ['synth', 'bright'],
	'Piano Simple': ['keys', 'sampled'],
	// The multi-sample instruments' presets.
	Bass: ['multi', 'bass'],
	'E Piano': ['multi', 'keys'],
	'Jazz Guitar': ['multi', 'guitar'],
	'Nylon Bridge': ['multi', 'guitar'],
	'Nylon Neck': ['multi', 'guitar'],
	'Nylon Multi': ['multi', 'guitar'],
	'Piano Soft': ['multi', 'keys'],
	'Piano Hard': ['multi', 'keys'],
	'Piano Multi': ['multi', 'keys']
};

export const defaultPresets: PresetEntry[] = PRESET_NAMES.map((name) => ({
	id: `default:${name}`,
	name,
	tags: DEFAULT_TAGS[name] ?? [],
	patch: PRESETS[name]
}));

export const defaultSamples: SampleEntry[] = Object.entries(BUILTIN)
	.map(([id, b]) => ({ id, name: b.name }))
	.sort(byName);

/** The multi-sample instruments, in the order the script lists them. */
export const instrumentSamples: SampleEntry[] = INSTRUMENTS.map((i) => ({
	id: INST_PREFIX + i.id,
	name: i.name
}));

export function sampleName(file: string): string {
	return file.replace(/\.[^.]+$/, '');
}

class Library {
	presets = $state.raw<PresetEntry[]>([]);
	samples = $state.raw<SampleEntry[]>([]);
	recent = $state.raw(recentNow());
	error = $state('');

	recentPresets = $derived(pick(this.recent.presets, [...defaultPresets, ...this.presets]));
	recentSamples = $derived(
		pick(this.recent.samples, [...defaultSamples, ...instrumentSamples, ...this.samples])
	);

	async refresh() {
		try {
			const [presets, samples] = await Promise.all([listFiles('presets'), listFiles('samples')]);
			this.presets = presets
				.flatMap(({ file, text }) => {
					const p = readPresetFile(file, text ?? '');
					return p
						? [{ id: `user:${file}`, name: p.name, tags: p.tags, patch: () => p.patch }]
						: [];
				})
				.sort(byName);
			this.samples = samples
				.map(({ file }) => ({ id: `lib:${file}`, name: sampleName(file) }))
				.sort(byName);
			this.error = '';
		} catch (e) {
			this.error = `Can't read your library: ${e instanceof Error ? e.message : e}`;
		}
	}

	used(kind: 'presets' | 'samples', id: string) {
		this.recent = { ...this.recent, [kind]: used(this.recent[kind], id) };
		saveRecent(this.recent);
	}
}

/** What was used last, with presets renamed since as they are called now. */
function recentNow() {
	const r = loadRecent();
	return { ...r, presets: [...new Set(r.presets.map(currentPresetId))] };
}

/** The last ones used that still exist, newest first. */
function pick<T extends { id: string }>(ids: string[], from: T[]): T[] {
	const byId = new Map(from.map((x) => [x.id, x]));
	return ids.flatMap((id) => byId.get(id) ?? []).slice(0, RECENT_SHOWN);
}

function byName(a: { name: string }, b: { name: string }) {
	return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
}

export const library = new Library();
