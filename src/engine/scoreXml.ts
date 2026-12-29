import { parse as parseFrac, toString as fracStr } from './fraction';
import type { Measure, NoteEvent, Pitch, Score, ScoreEvent, TempoChange, Tech, Track } from './model';
import { newId, INSTRUMENT_COLORS, MIX_MIN_DB, MIX_MAX_DB } from './model';
import { parseGroup, parseTime, groupingToString, timeToString } from './meter';
import { parseKey, keyToString } from './pitch';
import { findPreset, type TuningDef } from './tunings';
import { type XmlNode, parseXml, writeXml, el } from './xml';

/** Reads score.xml into the model. Throws with a readable message on malformed input. */
export function readScore(text: string): Score {
	const root = parseXml(text);
	if (root.name !== 'score') throw new Error(`Expected <score>, found <${root.name}>`);
	const tunings: TuningDef[] = [];
	const tracks: Track[] = [];
	for (const c of root.children) {
		if (c.name === 'tuning') tunings.push(readTuning(c));
		else if (c.name === 'track') tracks.push(readTrack(c));
	}
	if (!tracks.length) throw new Error('The score has no <track>');
	// A track may name a preset tuning that isn't declared in the file.
	for (const t of tracks) {
		if (!tunings.some((x) => x.id === t.tuning)) {
			const p = findPreset(t.tuning);
			if (!p) throw new Error(`Unknown tuning "${t.tuning}"`);
			tunings.push(structuredClone(p));
		}
	}
	return { version: root.attrs.version ?? '0.1', tunings, tracks };
}

function readTuning(n: XmlNode): TuningDef {
	const id = req(n, 'id');
	const strings = req(n, 'strings').trim().split(/\s+/);
	const preset = findPreset(id);
	return {
		id,
		name: n.attrs.name ?? preset?.name ?? id,
		group: preset?.group ?? 'Custom',
		kind: (n.attrs.kind as TuningDef['kind']) ?? preset?.kind ?? 'guitar',
		strings
	};
}

function readTrack(n: XmlNode): Track {
	const color = n.attrs.color !== undefined ? Number(n.attrs.color) : NaN;
	const t: Track = {
		id: newId('t'),
		name: n.attrs.name ?? 'Guitar',
		tuning: n.attrs.tuning ?? 'standard',
		measures: n.children.filter((c) => c.name === 'measure').map(readMeasure)
	};
	if (Number.isInteger(color) && color >= 0 && color < INSTRUMENT_COLORS) t.color = color;
	const vol = Number(n.attrs.volume);
	if (n.attrs.volume !== undefined && Number.isFinite(vol)) t.volume = Math.max(MIX_MIN_DB, Math.min(MIX_MAX_DB, vol));
	const pan = Number(n.attrs.pan);
	if (n.attrs.pan !== undefined && Number.isFinite(pan)) t.pan = Math.max(-1, Math.min(1, pan));
	if (n.attrs.mute === 'true') t.mute = true;
	if (n.attrs.solo === 'true') t.solo = true;
	return t;
}

function readMeasure(n: XmlNode): Measure {
	const m: Measure = { id: newId('m'), events: [] };
	if (n.attrs.time) m.time = parseTime(n.attrs.time);
	if (n.attrs.group) m.group = parseGroup(n.attrs.group);
	if (n.attrs.bpm) m.bpm = num(n.attrs.bpm, 'bpm');
	if (n.attrs.key !== undefined) m.key = parseKey(n.attrs.key);
	const tempos: TempoChange[] = [];
	for (const c of n.children) {
		if (c.name === 'tempo') tempos.push({ at: parseFrac(req(c, 'at')), bpm: num(req(c, 'bpm'), 'bpm') });
		else {
			const e = readEvent(c);
			if (e) m.events.push(e);
		}
	}
	if (tempos.length) m.tempos = tempos;
	return m;
}

function readEvent(n: XmlNode): ScoreEvent | null {
	switch (n.name) {
		case 'note': {
			const e: NoteEvent = {
				kind: 'note',
				id: newId(),
				dur: parseFrac(req(n, 'dur')),
				pitches: [readPitch(n)]
			};
			readNoteAttrs(n, e);
			return e;
		}
		case 'chord': {
			const e: NoteEvent = {
				kind: 'note',
				id: newId(),
				dur: parseFrac(req(n, 'dur')),
				pitches: n.children.filter((c) => c.name === 'note').map(readPitch)
			};
			if (!e.pitches.length) throw new Error('<chord> without notes');
			readNoteAttrs(n, e);
			return e;
		}
		case 'rest': {
			const e: ScoreEvent = { kind: 'rest', id: newId(), dur: parseFrac(req(n, 'dur')) };
			if (n.attrs.beam) e.beam = n.attrs.beam as 'break' | 'join';
			return e;
		}
		case 'tuplet': {
			const events = n.children.map(readEvent).filter((x): x is ScoreEvent => !!x);
			const e: ScoreEvent = {
				kind: 'tuplet',
				id: newId(),
				n: num(req(n, 'n'), 'n'),
				m: num(req(n, 'm'), 'm'),
				events
			};
			if (n.attrs.beam) e.beam = n.attrs.beam as 'break' | 'join';
			return e;
		}
		default:
			return null; // unknown elements are skipped, for forward compatibility
	}
}

function readPitch(n: XmlNode): Pitch {
	const p: Pitch = { str: num(req(n, 'str'), 'str'), fret: num(req(n, 'fret'), 'fret') };
	if (n.attrs.tech) p.tech = n.attrs.tech as Tech;
	if (n.attrs.spell) p.spell = n.attrs.spell;
	return p;
}

function readNoteAttrs(n: XmlNode, e: NoteEvent) {
	if (n.attrs.accent === 'true') e.accent = true;
	if (n.attrs.tie === 'true') e.tie = true;
	if (n.attrs.beam) e.beam = n.attrs.beam as 'break' | 'join';
	if (n.attrs.take) e.take = n.attrs.take;
	if (n.attrs.vel) e.vel = num(n.attrs.vel, 'vel');
}

function req(n: XmlNode, attr: string): string {
	const v = n.attrs[attr];
	if (v === undefined) throw new Error(`<${n.name}> is missing "${attr}"`);
	return v;
}

function num(s: string, what: string): number {
	const v = Number(s);
	if (!Number.isFinite(v)) throw new Error(`Bad ${what}: "${s}"`);
	return v;
}

// ───────────────────────── writing ─────────────────────────

/** `mix: false` leaves out the mixer (level, pan, mute, solo), e.g. to tell whether the music itself changed. */
export function writeScore(score: Score, opts: { mix?: boolean } = {}): string {
	const mix = opts.mix ?? true;
	const root = el('score', { version: score.version }, [
		...score.tunings.map((t) =>
			el('tuning', {
				id: t.id,
				name: t.group === 'Custom' ? t.name : undefined,
				kind: t.group === 'Custom' ? t.kind : undefined,
				strings: t.strings.join(' ')
			})
		),
		...score.tracks.map((t) => el(
				'track',
				{
					name: t.name,
					tuning: t.tuning,
					color: t.color,
					volume: (mix && t.volume) || undefined,
					pan: (mix && t.pan) || undefined,
					mute: mix && t.mute,
					solo: mix && t.solo
				},
				t.measures.map(writeMeasure)
			))
	]);
	return `${writeXml(root)}\n`;
}

function writeMeasure(m: Measure): XmlNode {
	return el(
		'measure',
		{
			time: m.time ? timeToString(m.time) : undefined,
			group: m.group ? groupingToString(m.group) : undefined,
			bpm: m.bpm,
			key: m.key !== undefined ? keyToString(m.key) : undefined
		},
		[
			...(m.tempos ?? []).map((t) => el('tempo', { at: fracStr(t.at), bpm: t.bpm })),
			...m.events.map(writeEvent)
		]
	);
}

function writeEvent(e: ScoreEvent): XmlNode {
	if (e.kind === 'rest') return el('rest', { dur: fracStr(e.dur), beam: e.beam });
	if (e.kind === 'tuplet') return el('tuplet', { n: e.n, m: e.m, beam: e.beam }, e.events.map(writeEvent));
	const common = {
		accent: e.accent ? 'true' : undefined,
		tie: e.tie ? 'true' : undefined,
		beam: e.beam,
		vel: e.vel,
		take: e.take
	};
	if (e.pitches.length === 1) {
		const p = e.pitches[0];
		return el('note', { dur: fracStr(e.dur), str: p.str, fret: p.fret, tech: p.tech, spell: p.spell, ...common });
	}
	return el(
		'chord',
		{ dur: fracStr(e.dur), ...common },
		e.pitches.map((p) => el('note', { str: p.str, fret: p.fret, tech: p.tech, spell: p.spell }))
	);
}
