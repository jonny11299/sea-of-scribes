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
