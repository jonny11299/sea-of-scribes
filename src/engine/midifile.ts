/**
 * Standard MIDI files (format 0, 1 and 2) read into notes, tempos and time signatures. Times stay in ticks; the
 * helpers turn ticks into quarter notes (the file's beats) or seconds (through the file's own tempo map), which is
 * what the Record tab's import choices need.
 */

export interface MidiFileNote {
	tick: number;
	/** Length in ticks (at least 1). */
	ticks: number;
	pitch: number;
	vel: number;
	/** 1–16; 10 is General MIDI drums. */
	channel: number;
	track: number;
}

export interface MidiFile {
	format: number;
	/** Ticks per quarter note. */
	ppq: number;
	/** Track names, by track index (empty when unnamed). */
	names: string[];
	notes: MidiFileNote[];
	/** Tempo changes in microseconds per quarter, sorted; empty when the file says nothing (120 BPM). */
	tempos: { tick: number; usq: number }[];
	meters: { tick: number; num: number; den: number }[];
}

class Reader {
	pos = 0;
	constructor(readonly b: Uint8Array) {}
	u8() {
		if (this.pos >= this.b.length) throw new Error('The MIDI file ends too soon');
		return this.b[this.pos++];
	}
	u16() {
		return (this.u8() << 8) | this.u8();
	}
	u32() {
		return ((this.u8() << 24) >>> 0) + (this.u8() << 16) + (this.u8() << 8) + this.u8();
	}
	str(n: number) {
		let s = '';
		for (let i = 0; i < n; i++) s += String.fromCharCode(this.u8());
		return s;
	}
	vlq() {
		let v = 0;
		for (let i = 0; i < 4; i++) {
			const c = this.u8();
			v = (v << 7) | (c & 0x7f);
			if (!(c & 0x80)) return v;
		}
		throw new Error('Bad variable-length number in the MIDI file');
	}
}

export function readMidiFile(bytes: Uint8Array): MidiFile {
	const r = new Reader(bytes);
	if (r.str(4) !== 'MThd') throw new Error('Not a MIDI file');
	const headerLen = r.u32();
	const format = r.u16();
	const count = r.u16();
	const division = r.u16();
	r.pos += headerLen - 6;
	if (division & 0x8000) throw new Error('MIDI files timed in SMPTE frames are not supported');
	const ppq = division || 480;
	const out: MidiFile = { format, ppq, names: [], notes: [], tempos: [], meters: [] };
	for (let t = 0; t < count && r.pos < bytes.length; t++) {
		const id = r.str(4);
		const len = r.u32();
		const end = r.pos + len;
		if (id !== 'MTrk') {
			r.pos = end;
			continue;
		}
		out.names[t] = '';
		let tick = 0;
		let status = 0;
		const open = new Map<number, { tick: number; vel: number }[]>(); // by channel*128+pitch
		while (r.pos < end) {
			tick += r.vlq();
			let s = r.u8();
			if (s < 0x80) {
				// Running status: this byte is the first data byte.
				r.pos--;
				s = status;
			} else if (s < 0xf0) status = s;
			if (s === 0xff) {
				const type = r.u8();
				const n = r.vlq();
				const at = r.pos;
				if (type === 0x51 && n === 3) out.tempos.push({ tick, usq: (r.u8() << 16) | (r.u8() << 8) | r.u8() });
				else if (type === 0x58 && n >= 2) out.meters.push({ tick, num: r.u8(), den: 2 ** r.u8() });
				else if (type === 0x03) out.names[t] = new TextDecoder().decode(bytes.slice(r.pos, r.pos + n)).trim();
				r.pos = at + n;
				if (type === 0x2f) break;
				continue;
			}
			if (s === 0xf0 || s === 0xf7) {
				r.pos += r.vlq();
				continue;
			}
			const kind = s & 0xf0;
			const channel = (s & 0x0f) + 1;
			const a = r.u8();
			const b = kind === 0xc0 || kind === 0xd0 ? 0 : r.u8();
			if (kind !== 0x90 && kind !== 0x80) continue;
			const key = channel * 128 + a;
			if (kind === 0x90 && b > 0) {
				const list = open.get(key) ?? [];
				list.push({ tick, vel: b });
				open.set(key, list);
			} else {
				const on = open.get(key)?.shift();
				if (on) out.notes.push({ tick: on.tick, ticks: Math.max(1, tick - on.tick), pitch: a, vel: on.vel, channel, track: t });
			}
		}
		// Notes never switched off end with the track.
		for (const [key, list] of open)
			for (const on of list) out.notes.push({ tick: on.tick, ticks: Math.max(1, tick - on.tick), pitch: key % 128, vel: on.vel, channel: Math.floor(key / 128), track: t });
		r.pos = end;
	}
	out.notes.sort((x, y) => x.tick - y.tick || x.pitch - y.pitch);
	const byTick = <T extends { tick: number }>(l: T[]) => l.sort((x, y) => x.tick - y.tick).filter((e, i, all) => i === all.length - 1 || all[i + 1].tick !== e.tick);
	out.tempos = byTick(out.tempos);
	out.meters = byTick(out.meters);
	return out;
}

/** The file's tempo at a tick, in BPM. */
export function midiBpmAt(f: MidiFile, tick: number): number {
	let usq = 500000;
	for (const t of f.tempos) if (t.tick <= tick) usq = t.usq;
	return Math.round((60e6 / usq) * 1000) / 1000;
}

/** Ticks → seconds through the file's own tempo map. */
export function midiSeconds(f: MidiFile, tick: number): number {
	let sec = 0;
	let at = 0;
	let usq = 500000;
	for (const t of f.tempos) {
		if (t.tick >= tick) break;
		sec += ((t.tick - at) / f.ppq) * (usq / 1e6);
		at = t.tick;
		usq = t.usq;
	}
	return sec + ((tick - at) / f.ppq) * (usq / 1e6);
}

/** Whether the file says anything about timing (a tempo or meter of its own). */
export const hasTiming = (f: MidiFile) => f.tempos.length > 0 || f.meters.length > 0;
