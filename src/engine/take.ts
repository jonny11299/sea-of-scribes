import type { TimeSig } from './model';
import { parseXml, writeXml, el } from './xml';
import { parseGroup, parseTime, groupingToString, timeToString } from './meter';

/** One raw note as played. Nothing is quantized or thrown away. */
export interface TakeNote {
	/** Seconds from the start of the take (the first downbeat after the count-in). */
	on: number;
	off: number;
	/** Onset in quarter notes against the click's tempo and meter. */
	beat: number;
	str: number;
	fret: number;
	vel: number;
	/** Sounded without a strum (Synth Mode hammer-on / pull-off). */
	legato?: boolean;
}

export interface TakeMeter {
	/** Position in quarter notes from the take start. */
	at: number;
	time: TimeSig;
	group: number[];
}

export interface Take {
	id: string;
	/** What it is called on the Record tab (an imported MIDI file's name); recordings have none. */
	name?: string;
	bpm: number;
	/** Count-in length in measures. */
	countIn: number;
	tuning: string;
	/** Index of the first score measure the take was recorded against. */
	measure: number;
	meters: TakeMeter[];
	notes: TakeNote[];
}

/** File-safe id from a date: 2026-12-18T22-41-07. */
export function takeId(d = new Date()): string {
	const p = (n: number) => String(n).padStart(2, '0');
	return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

const r4 = (x: number) => (Math.round(x * 10000) / 10000).toFixed(4);

export function writeTake(t: Take): string {
	const root = el(
		'take',
		{ id: t.id, name: t.name, bpm: t.bpm, countIn: t.countIn, tuning: t.tuning, measure: t.measure },
		[
			...t.meters.map((m) => el('meter', { at: m.at, time: timeToString(m.time), group: groupingToString(m.group) })),
			...t.notes.map((n) =>
				el('note', {
					on: r4(n.on),
					off: r4(n.off),
					beat: r4(n.beat),
					str: n.str,
					fret: n.fret,
					vel: n.vel,
					legato: n.legato ? 'true' : undefined
				})
			)
		]
	);
	return `${writeXml(root)}\n`;
}

export function readTake(text: string): Take {
	const root = parseXml(text);
	if (root.name !== 'take') throw new Error(`Expected <take>, found <${root.name}>`);
	const a = root.attrs;
	const meters: TakeMeter[] = [];
	const notes: TakeNote[] = [];
	for (const c of root.children) {
		if (c.name === 'meter') {
			const time = parseTime(c.attrs.time);
			meters.push({ at: Number(c.attrs.at ?? 0), time, group: c.attrs.group ? parseGroup(c.attrs.group) : [time.num] });
		} else if (c.name === 'note') {
			const n: TakeNote = {
				on: Number(c.attrs.on),
				off: Number(c.attrs.off),
				beat: Number(c.attrs.beat),
				str: Number(c.attrs.str),
				fret: Number(c.attrs.fret),
				vel: Number(c.attrs.vel ?? 100)
			};
			if (c.attrs.legato === 'true') n.legato = true;
			notes.push(n);
		}
	}
	return {
		id: a.id ?? takeId(),
		...(a.name ? { name: a.name } : {}),
		bpm: Number(a.bpm ?? 120),
		countIn: Number(a.countIn ?? 0),
		tuning: a.tuning ?? 'standard',
		measure: Number(a.measure ?? 0),
		meters,
		notes
	};
}

/** A measure's meter, for shiftTake. */
export interface MeterOf {
	time: TimeSig;
	group: number[];
}

/**
 * The Render panel's offset: a take moved `q` quarters later (earlier when negative), re-based on the measure its first
 * note now falls in, so the render starts there and the measures it moved out of are left alone. `shift` is how many
 * measures later the render starts (negative: earlier). `before(k)` gives the meter of the k-th measure before the
 * take's first (k = 1, 2, …), or null before the song's start; notes that would fall before the song's start are left
 * out (`dropped`).
 */
export function shiftTake(take: Take, q: number, before: (k: number) => MeterOf | null): { take: Take; shift: number; dropped: number } {
	if (!q || !take.notes.length) return { take, shift: 0, dropped: 0 };
	const meters: TakeMeter[] = take.meters.length ? take.meters : [{ at: 0, time: { num: 4, den: 4 }, group: [1, 1, 1, 1] }];
	const meterAt = (at: number) => [...meters].reverse().find((m) => m.at <= at + 1e-9) ?? meters[0];
	const len = (m: MeterOf) => (m.time.num / m.time.den) * 4;
	/** The measure a take position falls in (0 = the take's first). */
	const measureOf = (x: number) => {
		let i = 0;
		for (let s = 0; i < 100000; i++) {
			const l = len(meterAt(s));
			if (x < s + l - 1e-9) break;
			s += l;
		}
		return i;
	};
	const first = Math.min(...take.notes.map((n) => n.beat));
	const i0 = measureOf(first);
	let shift: number;
	let base: number; // where the render's first measure starts, in the take's quarters (negative: before it)
	let out: TakeMeter[];
	if (first + q >= -1e-9) {
		// Later (or earlier but still inside the take): when the first note moves on into a later measure, the render
		// starts that many measures later. Measures it leaves were empty before the first note, and stay so.
		shift = Math.max(0, measureOf(first + q) - i0);
		base = 0;
		for (let k = 0; k < shift; k++) base += len(meterAt(base));
		const held = meterAt(base);
		out = [{ at: 0, time: held.time, group: held.group }, ...meters.filter((m) => m.at > base + 1e-9).map((m) => ({ ...m, at: m.at - base }))];
	} else {
		// Earlier than the take's first measure: take on the measures before it.
		const pre: MeterOf[] = [];
		let room = 0;
		while (first + q + room < -1e-9) {
			const m = before(pre.length + 1);
			if (!m) break;
			pre.unshift(m);
			room += len(m);
		}
		shift = pre.length ? -pre.length : 0;
		base = -room;
		out = [];
		let at = 0;
		for (const m of pre) {
			out.push({ at, time: m.time, group: m.group });
			at += len(m);
		}
		out.push(...meters.map((m) => ({ ...m, at: m.at + room })));
	}
	const move = q - base; // every note moves this far in the re-based take
	const dt = (move * 60) / take.bpm;
	const notes = take.notes.map((n) => ({ ...n, beat: n.beat + move, on: n.on + dt, off: n.off + dt })).filter((n) => n.beat >= -1e-9);
	return {
		take: { ...take, meters: take.meters.length || shift ? out : [], notes },
		shift,
		dropped: take.notes.length - notes.length
	};
}
