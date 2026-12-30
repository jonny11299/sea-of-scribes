/**
 * The Synth Engine's settings ("patch"): a waveform synth and a three-slot sampler, each with a filter, a
 * filter envelope and an amp envelope. Plain data (no Web Audio here), so it can be saved, cloned and tested.
 *
 * Envelope linking: the two amp envelopes are linked by default, and so are the two filter envelopes. While
 * linked, an edit to one is copied to the other. Linking again copies the envelope being linked from onto the
 * other synth's ("snaps" it).
 */

import { defaultFx, migrateFx, type Fx } from './fx';
import { INSTRUMENTS, INST_PREFIX } from './instruments';

export type Wave = 'sine' | 'triangle' | 'sawtooth' | 'square';
export type FilterType = 'lowpass' | 'highpass' | 'bandpass';
export type SynthId = 'wave' | 'sampler';
export type EnvKind = 'amp' | 'filter';

/** Times in ms, sustain 0–1. */
export interface Env {
	a: number;
	d: number;
	s: number;
	r: number;
}

export interface Filter {
	/** Off bypasses it; its settings can still be changed, and switching it on applies them to sounding notes. */
	on: boolean;
	type: FilterType;
	/** Hz. */
	cutoff: number;
	/** 0–1. */
	res: number;
	/** How far the filter envelope moves the cutoff: −1…1, where 1 = up ENV_OCTAVES octaves. */
	amount: number;
	env: Env;
}

/** How notes are allotted to voices; both synths have it. */
export interface Voicing {
	/** Most notes at once in poly mode, 1–16. */
	voices: number;
	mono: boolean;
	/** Mono: a note played while another is held changes pitch without restarting the envelopes. */
	legato: boolean;
	/** Glide (portamento) time in ms; at the knob's minimum it is off. */
	glide: number;
}

export type ModType = 'fm' | 'am';

/**
 * The waveform synth's modulator: a second oscillator per note that bends the main one's pitch (FM) or level
 * (AM), before the filter. How much, 0–1, is `amount` + `envAmount` × its envelope (see modLevel).
 */
export interface Mod {
	/** Off bypasses it; its settings can still be changed. */
	on: boolean;
	type: ModType;
	wave: Wave;
	/** Semitones from the main oscillator, −MOD_PITCH_RANGE…MOD_PITCH_RANGE. */
	pitch: number;
	/** Modulation that is always there, 0–1. */
	amount: number;
	/** How far the envelope moves the amount: −1…1. */
	envAmount: number;
	env: Env;
}

export interface WaveSynth extends Voicing {
	on: boolean;
	level: number;
	wave: Wave;
	octave: number;
	/** Cents. */
	fine: number;
	mod: Mod;
	filter: Filter;
	amp: Env;
}

export interface SampleSlot {
	/**
	 * Where the sample comes from: 'builtin:piano', 'user:<slot>' (kept in IndexedDB), a multi-sample instrument
	 * 'inst:<id>' (see instruments.ts), or null when empty.
	 */
	src: string | null;
	name: string;
	level: number;
	/** Semitones from the sample's own pitch: the sample plays unshifted at C3 (SAMPLE_CENTER) plus this. */
	tune: number;
	/** Where in the sample a note starts playing: 0 is its beginning, 1 its end. */
	start: number;
	/** Play the file's sustain loop while the note is held. */
	loop: boolean;
	/** Instruments with two recordings: 0 plays only the first, 1 only the second. */
	blend: number;
}

export interface Sampler extends Voicing {
	on: boolean;
	level: number;
	slots: SampleSlot[];
	filter: Filter;
	amp: Env;
}

/**
 * One pad of the Drum Sampler: a sample played one-shot (from Start to End, whatever the note's length) through
 * its own filter, filter envelope and amp envelope.
 */
export interface DrumPad {
	/** As a sampler slot's: 'lib:…', 'builtin:…', 'user:…', or null when empty. */
	src: string | null;
	name: string;
	/** dB. */
	gain: number;
	/** Semitones. */
	tune: number;
	/** Where in the sample it starts and ends, 0–1 of its length. */
	start: number;
	end: number;
	filter: Filter;
	/** Attack, decay and sustain from the hit; the release ends the sound at End. */
	amp: Env;
}

/** The Drum Sampler: what plays a drum part (see engine/drums.ts). 64 pads, MIDI 36 up. */
export interface Drums {
	level: number;
	pads: DrumPad[];
}

export interface Patch {
	/** The preset last loaded; `edited` once anything changes. */
	preset: string;
	/** Which one it is: 'default:<name>', or 'user:<file>' in the user's library. */
	presetId: string;
	edited: boolean;
	/** 'synth' plays the score through this engine; 'gm' through alphaTab's General MIDI sound font. */
	engine: 'synth' | 'gm';
	master: number;
	wave: WaveSynth;
	sampler: Sampler;
	link: Record<EnvKind, boolean>;
	/** Effects on both synths together (and on the Drum Sampler). */
	fx: Fx;
	/** Plays the notes instead of both synths when the instrument is a drum part. */
	drums: Drums;
}

// ---- Ranges and knob scales ----

export const TIME_MIN = 1;
export const TIME_MAX = 5000;
export const CUTOFF_MIN = 20;
export const CUTOFF_MAX = 20000;
export const ENV_OCTAVES = 7;
export const MAX_VOICES = 16;
export const MOD_PITCH_RANGE = 24;
/** FM index (pitch swing ÷ modulator frequency) at 100%. */
export const FM_MAX_INDEX = 8;

/** Knob position (0–1) → ms, logarithmic from 1 ms to 5 s: half the knob covers 1–70 ms, 85% reaches 1.4 s. */
export function knobToTime(p: number): number {
	return TIME_MIN * Math.pow(TIME_MAX / TIME_MIN, clamp01(p));
}
export function timeToKnob(ms: number): number {
	return clamp01(Math.log(Math.max(TIME_MIN, ms) / TIME_MIN) / Math.log(TIME_MAX / TIME_MIN));
}

export function knobToFreq(p: number): number {
	return CUTOFF_MIN * Math.pow(CUTOFF_MAX / CUTOFF_MIN, clamp01(p));
}
export function freqToKnob(hz: number): number {
	return clamp01(
		Math.log(Math.max(CUTOFF_MIN, hz) / CUTOFF_MIN) / Math.log(CUTOFF_MAX / CUTOFF_MIN)
	);
}

/** "3.2 ms", "250 ms", "1.25 s". */
export function formatTime(ms: number): string {
	if (ms >= 1000) return `${trim(ms / 1000, ms >= 10000 ? 1 : 2)} s`;
	return `${trim(ms, ms < 10 ? 1 : 0)} ms`;
}

export function formatFreq(hz: number): string {
	return hz >= 1000 ? `${trim(hz / 1000, hz >= 10000 ? 1 : 2)} kHz` : `${Math.round(hz)} Hz`;
}

export function formatPercent(v: number, signed = false): string {
	const n = Math.round(v * 100);
	return `${signed && n > 0 ? '+' : ''}${n}%`;
}

function trim(v: number, digits: number): string {
	return String(Number(v.toFixed(digits)));
}

function clamp01(v: number): number {
	return Math.min(1, Math.max(0, v));
}

export function clamp(v: number, lo: number, hi: number): number {
	return Math.min(hi, Math.max(lo, v));
}

/** Web Audio's biquad Q for a resonance of 0–1. Lowpass/highpass Q is in dB; bandpass Q is a plain ratio. */
export function filterQ(type: FilterType, res: number): number {
	return type === 'bandpass' ? 0.5 * Math.pow(2, res * 6) : -3 + res * 27;
}

// ---- Envelope shape (shared by the engine and the drawing, so the picture is what you hear) ----

/** Decay and release are exponential, reaching within 1% of their target at the set time. */
export const ENV_CURVE = 5;

/** Envelope level (0–1) `t` ms after the note starts, while held. */
export function envHeldLevel(env: Env, t: number): number {
	if (t <= 0) return 0;
	if (t < env.a) return t / env.a;
	const k = (t - env.a) / Math.max(env.d, 0.001);
	return env.s + (1 - env.s) * Math.exp(-ENV_CURVE * k);
}

/** Envelope level `t` ms after release, starting from `from`. */
export function envReleaseLevel(env: Env, from: number, t: number): number {
	return from * Math.exp((-ENV_CURVE * Math.max(0, t)) / Math.max(env.r, 0.001));
}

/** Modulation amount (0–1) when the modulator's envelope is at `level`. The engine does the same sum in audio. */
export function modLevel(m: Mod, level: number): number {
	return clamp01(m.amount + m.envAmount * level);
}

// ---- Defaults and presets ----

export const env = (a: number, d: number, s: number, r: number): Env => ({ a, d, s, r });

function filter(over: Partial<Filter> = {}): Filter {
	return {
		on: false,
		type: 'lowpass',
		cutoff: 20000,
		res: 0.1,
		amount: 0,
		env: env(1, 400, 1, 300),
		...over
	};
}

/** Off, but set so that switching it on is heard: a pluck that gets duller as the note rings. */
function modulator(): Mod {
	return {
		on: false,
		type: 'fm',
		wave: 'sine',
		pitch: 0,
		amount: 0.1,
		envAmount: 0.3,
		env: env(1, 500, 0.2, 300)
	};
}

function emptySlot(): SampleSlot {
	return { src: null, name: '', level: 0.8, tune: 0, start: 0, loop: false, blend: 0.5 };
}

export function pianoSlot(): SampleSlot {
	return {
		src: 'builtin:piano',
		name: 'GrandPiano C3 f',
		level: 0.9,
		tune: 0,
		start: 0,
		loop: false,
		blend: 0.5
	};
}

/** Default amp envelope release, in every preset. */
export const DEFAULT_RELEASE = 3;
export const DRUM_PAD_COUNT = 64;
export const PAD_GAIN_MIN = -36;
export const PAD_GAIN_MAX = 12;

/** An empty pad: no filter, the sample as it is, a short release at its end. */
export function emptyPad(): DrumPad {
	return { src: null, name: '', gain: 0, tune: 0, start: 0, end: 1, filter: filter(), amp: env(1, 5000, 1, 20) };
}

export function defaultDrums(): Drums {
	return { level: 0.8, pads: Array.from({ length: DRUM_PAD_COUNT }, emptyPad) };
}

/** The key a sample plays at its own pitch (C3, Ableton's naming) before Tune. */
export const SAMPLE_CENTER = 60;
/** Tune knob range, in semitones either way. */
export const TUNE_RANGE = 48;

/** Tune for a sample whose root note is `root`, so it plays in key: C3 sounds as C3. */
export function tuneForRoot(root: number | undefined): number {
	if (root === undefined) return 0;
	return Math.max(-TUNE_RANGE, Math.min(TUNE_RANGE, SAMPLE_CENTER - root));
}

/** The default sound: the grand piano sample. Called "Piano" until the multi-sample presets came. */
const PIANO_SIMPLE = 'Piano Simple';
const OLD_PIANO = 'Piano';

const voicing = (): Voicing => ({ voices: 8, mono: false, legato: false, glide: TIME_MIN });

function base(): Patch {
	return {
		preset: PIANO_SIMPLE,
		presetId: `default:${PIANO_SIMPLE}`,
		edited: false,
		engine: 'synth',
		master: 0.8,
		wave: {
			on: true,
			level: 0.7,
			wave: 'sine',
			octave: 0,
			fine: 0,
			...voicing(),
			mod: modulator(),
			filter: filter(),
			amp: env(5, 300, 0.8, DEFAULT_RELEASE)
		},
		sampler: {
			on: false,
			level: 0.8,
			...voicing(),
			voices: 16,
			// The grand piano is in slot 1 in every preset, so turning the sampler on always has a sound.
			slots: [pianoSlot(), emptySlot(), emptySlot()],
			filter: filter(),
			amp: env(5, 300, 0.8, DEFAULT_RELEASE)
		},
		link: { amp: true, filter: true },
		fx: defaultFx(),
		drums: defaultDrums()
	};
}

function waveSynth(
	name: string,
	wave: Wave,
	f?: Partial<Filter>,
	amp = env(5, 300, 0.8, DEFAULT_RELEASE)
): Patch {
	const p = base();
	p.preset = name;
	p.presetId = `default:${name}`;
	p.wave.wave = wave;
	p.wave.amp = amp;
	p.sampler.amp = { ...amp };
	if (f) {
		p.wave.filter = filter(f);
		p.sampler.filter = filter({ ...f, env: { ...f.env! } });
	}
	return p;
}

export const PRESETS: Record<string, () => Patch> = {
	'Sine Synth': () => waveSynth('Sine Synth', 'sine'),
	'Tri Synth': () =>
		waveSynth('Tri Synth', 'triangle', undefined, env(4, 400, 0.7, DEFAULT_RELEASE)),
	'Saw Synth': () =>
		waveSynth(
			'Saw Synth',
			'sawtooth',
			{
				on: true,
				type: 'lowpass',
				cutoff: 600,
				res: 0.25,
				amount: 0.55,
				env: env(2, 450, 0.3, 350)
			},
			env(3, 600, 0.7, DEFAULT_RELEASE)
		),
	[PIANO_SIMPLE]: () => sampled(PIANO_SIMPLE),
	// One per multi-sample instrument, named after it, with the instrument in slot 1.
	...Object.fromEntries(
		INSTRUMENTS.map((inst) => [
			inst.name,
			() => {
				const p = sampled(inst.name);
				p.sampler.slots[0] = {
					...emptySlot(),
					src: INST_PREFIX + inst.id,
					name: inst.name,
					level: 0.9
				};
				return p;
			}
		])
	)
};

/** The sampler alone. Recordings decay by themselves: held at full level, stopped on release. */
function sampled(name: string): Patch {
	const p = base();
	p.preset = name;
	p.presetId = `default:${name}`;
	p.wave.on = false;
	p.sampler.on = true;
	p.sampler.amp = env(1, 5000, 1, DEFAULT_RELEASE);
	p.wave.amp = { ...p.sampler.amp };
	return p;
}

export const PRESET_NAMES = Object.keys(PRESETS);

/** What a new song sounds like: the grand piano. */
export function defaultPatch(): Patch {
	return PRESETS[PIANO_SIMPLE]();
}

/** A preset id from before "Piano" became "Piano Simple", as it is now. */
export function currentPresetId(id: string): string {
	return id === `default:${OLD_PIANO}` ? `default:${PIANO_SIMPLE}` : id;
}

/** A saved patch from an older version: fills in anything missing. */
export function migrate(raw: unknown): Patch {
	const d = defaultPatch();
	if (!raw || typeof raw !== 'object') return d;
	const r = { ...(raw as Partial<Patch>) };
	if (r.preset === OLD_PIANO && (r.presetId ?? `default:${OLD_PIANO}`) === `default:${OLD_PIANO}`)
		r.preset = PIANO_SIMPLE;
	if (r.presetId) r.presetId = currentPresetId(r.presetId);
	const slots = Array.from({ length: 3 }, (_, i) => {
		const { root, ...slot } = {
			...d.sampler.slots[i],
			...(r.sampler?.slots?.[i] ?? {})
		} as SampleSlot & { root?: number };
		// Older songs kept a separate root note: fold it into Tune.
		if (typeof root === 'number') slot.tune += SAMPLE_CENTER - root;
		return slot;
	});
	return {
		...d,
		...r,
		presetId: r.presetId ?? (r.preset ? `default:${r.preset}` : d.presetId),
		wave: {
			...d.wave,
			...r.wave,
			mod: {
				...d.wave.mod,
				...r.wave?.mod,
				env: { ...d.wave.mod.env, ...r.wave?.mod?.env }
			},
			filter: { ...d.wave.filter, ...r.wave?.filter },
			amp: { ...d.wave.amp, ...r.wave?.amp }
		},
		sampler: {
			...d.sampler,
			...r.sampler,
			slots,
			filter: { ...d.sampler.filter, ...r.sampler?.filter },
			amp: { ...d.sampler.amp, ...r.sampler?.amp }
		},
		link: { ...d.link, ...r.link },
		fx: migrateFx(r.fx),
		drums: {
			level: r.drums?.level ?? d.drums.level,
			pads: d.drums.pads.map((pad, i) => {
				const saved = r.drums?.pads?.[i];
				return {
					...pad,
					...saved,
					filter: { ...pad.filter, ...saved?.filter, env: { ...pad.filter.env, ...saved?.filter?.env } },
					amp: { ...pad.amp, ...saved?.amp }
				};
			})
		}
	};
}

// ---- Linking ----

export function other(id: SynthId): SynthId {
	return id === 'wave' ? 'sampler' : 'wave';
}

export function envOf(p: Patch, id: SynthId, kind: EnvKind): Env {
	return kind === 'amp' ? p[id].amp : p[id].filter.env;
}

function setEnv(p: Patch, id: SynthId, kind: EnvKind, e: Env) {
	if (kind === 'amp') p[id].amp = { ...e };
	else p[id].filter.env = { ...e };
}

/** Changes one envelope value, and the other synth's matching envelope too while they're linked. */
export function editEnv(p: Patch, id: SynthId, kind: EnvKind, change: Partial<Env>) {
	const next = { ...envOf(p, id, kind), ...change };
	setEnv(p, id, kind, next);
	if (p.link[kind]) setEnv(p, other(id), kind, next);
}

/** Unlinks, or links and snaps the other synth's envelope to this one. */
export function toggleLink(p: Patch, id: SynthId, kind: EnvKind) {
	p.link[kind] = !p.link[kind];
	if (p.link[kind]) setEnv(p, other(id), kind, envOf(p, id, kind));
}

// ---- Notes ----

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** MIDI note → "C4" (C4 = 60 = middle C, the app's convention). */
export function noteName(n: number): string {
	return `${NAMES[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`;
}

export function midiToHz(n: number): number {
	return 440 * Math.pow(2, (n - 69) / 12);
}
