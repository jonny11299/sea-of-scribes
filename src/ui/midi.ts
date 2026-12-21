/**
 * Web MIDI input. Every message is logged (for the MIDI logger) with its own timestamp, which is in the
 * performance.now() clock; the recorder converts it to the Web Audio clock.
 *
 * Mustang mapping: one channel per string, channel 1 = high E (our string 1) … channel 6 = low E.
 * Fret = incoming note − that channel's open-string note (configurable in Settings, set from the logger).
 */
export interface MidiLogEntry {
	t: number; // performance.now() ms
	data: number[];
	channel: number; // 1-based
	type: 'on' | 'off' | 'cc' | 'pb' | 'pc' | 'at' | 'other';
	note?: number;
	vel?: number;
}

export interface NoteMsg {
	t: number;
	on: boolean;
	channel: number; // 1-based
	note: number;
	vel: number;
}

type NoteListener = (m: NoteMsg) => void;

let access: MIDIAccess | null = null;
let input: MIDIInput | null = null;
const noteListeners = new Set<NoteListener>();
const logListeners = new Set<(e: MidiLogEntry) => void>();
export const midiLog: MidiLogEntry[] = [];
let logging = false;

export async function initMidi(): Promise<MIDIAccess | null> {
	if (access) return access;
	if (!navigator.requestMIDIAccess) return null;
	try {
		access = await navigator.requestMIDIAccess({ sysex: false });
		access.onstatechange = () => deviceListeners.forEach((l) => l());
	} catch {
		return null;
	}
	return access;
}

export function listInputs(): { id: string; name: string }[] {
	if (!access) return [];
	return [...access.inputs.values()].filter((i) => i.state !== 'disconnected').map((i) => ({ id: i.id, name: i.name ?? i.id }));
}

const deviceListeners = new Set<() => void>();

export function onDevicesChanged(fn: () => void): () => void {
	deviceListeners.add(fn);
	return () => deviceListeners.delete(fn);
}

export function selectInput(id: string | null): string | null {
	if (input) input.onmidimessage = null;
	input = null;
	if (!access) return null;
	const all = [...access.inputs.values()].filter((i) => i.state !== 'disconnected');
	input = (id ? all.find((i) => i.id === id) : undefined) ?? all.find((i) => /mustang|pro.?guitar|rock ?band/i.test(i.name ?? '')) ?? all[0] ?? null;
	if (input) input.onmidimessage = handle;
	return input?.id ?? null;
}

function handle(e: MIDIMessageEvent) {
	const d = e.data ? [...e.data] : [];
	if (!d.length) return;
	const status = d[0] & 0xf0;
	const channel = (d[0] & 0x0f) + 1;
	let entry: MidiLogEntry;
	if (status === 0x90 && d[2] > 0) entry = { t: e.timeStamp, data: d, channel, type: 'on', note: d[1], vel: d[2] };
	else if (status === 0x80 || (status === 0x90 && d[2] === 0))
		entry = { t: e.timeStamp, data: d, channel, type: 'off', note: d[1], vel: d[2] };
	else if (status === 0xb0) entry = { t: e.timeStamp, data: d, channel, type: 'cc' };
	else if (status === 0xe0) entry = { t: e.timeStamp, data: d, channel, type: 'pb' };
	else if (status === 0xc0) entry = { t: e.timeStamp, data: d, channel, type: 'pc' };
	else if (status === 0xd0 || status === 0xa0) entry = { t: e.timeStamp, data: d, channel, type: 'at' };
	else entry = { t: e.timeStamp, data: d, channel, type: 'other' };
	if (logging) {
		midiLog.push(entry);
		if (midiLog.length > 5000) midiLog.shift();
	}
	for (const l of logListeners) l(entry);
	if (entry.type === 'on' || entry.type === 'off') {
		const m: NoteMsg = { t: e.timeStamp, on: entry.type === 'on', channel, note: entry.note!, vel: entry.vel! };
		for (const l of noteListeners) l(m);
	}
}

export function onNote(fn: NoteListener): () => void {
	noteListeners.add(fn);
	return () => noteListeners.delete(fn);
}

export function onLog(fn: (e: MidiLogEntry) => void): () => void {
	logListeners.add(fn);
	return () => logListeners.delete(fn);
}

export function setLogging(on: boolean) {
	logging = on;
}

/** Channel/note → our string and fret, or null if the channel isn't one of the six strings. */
export function mapMustang(channel: number, note: number, open: number[]): { str: number; fret: number } | null {
	if (channel < 1 || channel > 6) return null;
	const fret = note - open[channel - 1];
	if (fret < 0 || fret > 30) return null;
	return { str: channel, fret };
}

/** Summary of what the logger saw, to set the defaults (open notes, fret range, velocities, chord spread). */
export function summarize(log: MidiLogEntry[]) {
	const byCh = new Map<number, { min: number; max: number; ons: number; velMin: number; velMax: number }>();
	const ons = log.filter((e) => e.type === 'on');
	for (const e of ons) {
		const s = byCh.get(e.channel) ?? { min: 127, max: 0, ons: 0, velMin: 127, velMax: 0 };
		s.min = Math.min(s.min, e.note!);
		s.max = Math.max(s.max, e.note!);
		s.velMin = Math.min(s.velMin, e.vel!);
		s.velMax = Math.max(s.velMax, e.vel!);
		s.ons++;
		byCh.set(e.channel, s);
	}
	// Spread of near-simultaneous note-ons across channels (a strummed chord).
	const spreads: number[] = [];
	let group: MidiLogEntry[] = [];
	for (const e of ons) {
		if (group.length && e.t - group[0].t > 120) {
			if (new Set(group.map((g) => g.channel)).size > 1) spreads.push(group[group.length - 1].t - group[0].t);
			group = [];
		}
		group.push(e);
	}
	if (group.length && new Set(group.map((g) => g.channel)).size > 1) spreads.push(group[group.length - 1].t - group[0].t);
	return {
		channels: [...byCh.entries()].sort((a, b) => a[0] - b[0]),
		chordSpreadMs: spreads.length ? Math.max(...spreads) : null,
		messages: log.length,
		types: Object.entries(log.reduce<Record<string, number>>((acc, e) => ((acc[e.type] = (acc[e.type] ?? 0) + 1), acc), {}))
	};
}
