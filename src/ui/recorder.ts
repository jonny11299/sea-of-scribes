/**
 * Live recording. One clock: the click and count-in are scheduled on the Web Audio clock, and MIDI
 * timestamps (performance.now() clock, taken from the events themselves) are converted to it, so `beat`
 * values match what the player heard. The score doesn't update while recording.
 */
import { app, editor, say } from './state.svelte';
import { onNote, type NoteMsg, mapMustang } from './midi';
import { clickPattern, secondsPerWhole, type ClickLevel } from '../engine/click';
import type { ResolvedMeasure } from '../engine/meter';
import { type Take, type TakeNote, takeId } from '../engine/take';
import { toNumber } from '../engine/fraction';
import { fingerChord } from '../engine/fingering';

let ctx: AudioContext | null = null;

export function audio(): AudioContext {
	if (!ctx) ctx = new AudioContext({ latencyHint: 'interactive' });
	if (ctx.state === 'suspended') void ctx.resume();
	return ctx;
}

/** Context time (s) at which a MIDI event with a performance.now() timestamp was heard. */
function ctxTimeFor(perfMs: number): number {
	const c = audio();
	const ts = c.getOutputTimestamp?.();
	if (ts && ts.contextTime !== undefined && ts.performanceTime !== undefined && ts.performanceTime > 0)
		return ts.contextTime + (perfMs - ts.performanceTime) / 1000;
	return c.currentTime + (perfMs - performance.now()) / 1000;
}

export function clickAt(time: number, level: ClickLevel, volume: number) {
	const c = audio();
	const osc = c.createOscillator();
	const gain = c.createGain();
	osc.frequency.value = level === 'bar' ? 1760 : level === 'group' ? 1320 : 880;
	const peak = volume * (level === 'pulse' ? 0.35 : level === 'group' ? 0.6 : 0.9);
	gain.gain.setValueAtTime(0, time);
	gain.gain.linearRampToValueAtTime(peak, time + 0.002);
	gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.05);
	osc.connect(gain).connect(c.destination);
	osc.start(time);
	osc.stop(time + 0.06);
}

interface Session {
	start: number; // first score measure
	bpm: number;
	countIn: number;
	downbeat: number; // ctx time of the first downbeat after the count-in
	measures: ResolvedMeasure[];
	notes: TakeNote[];
	open: Map<number, { note: TakeNote; ctxOn: number }>; // by string
	lastVel: Map<number, { vel: number; t: number; fret: number }>;
	timer: number;
	unsub: () => void;
	scheduledUntil: number; // index into clicks
	clicks: { time: number; level: ClickLevel; countIn: boolean }[];
}

let session: Session | null = null;

/** Click times: count-in measures (the start measure's meter) then the score's measures, at one tempo. */
function buildClicks(measures: ResolvedMeasure[], countIn: number, bpm: number, t0: number, accentGroups: boolean) {
	const out: Session['clicks'] = [];
	let t = t0;
	const whole = secondsPerWhole(bpm);
	const one = (m: ResolvedMeasure, isCountIn: boolean) => {
		for (const c of clickPattern(m, accentGroups)) out.push({ time: t + toNumber(c.at) * whole, level: c.level, countIn: isCountIn });
		t += toNumber(m.capacity) * whole;
	};
	for (let i = 0; i < countIn; i++) one(measures[0], true);
	const downbeat = t;
	for (let i = 0; i < 400; i++) one(measures[Math.min(i, measures.length - 1)], false);
	return { clicks: out, downbeat };
}

export function startRecording() {
	if (session) return;
	const ed = editor();
	const c = audio();
	const all = ed.resolved();
	const [start] = ed.selectedMeasures();
	const first = Math.min(start, all.length - 1);
	const bpm = all[first].bpm;
	const measures = all.slice(first).map((m) => ({ ...m, bpm, tempos: [] }));
	const s = app.settings;
	const { clicks, downbeat } = buildClicks(measures, s.countIn, bpm, c.currentTime + 0.2, s.accentGroups);
	session = {
		start: first,
		bpm,
		countIn: s.countIn,
		downbeat,
		measures,
		notes: [],
		open: new Map(),
		lastVel: new Map(),
		timer: 0,
		unsub: onNote(onMidi),
		scheduledUntil: 0,
		clicks
	};
	app.recording = s.countIn > 0 ? 'count-in' : 'recording';
	const tick = () => {
		if (!session) return;
		const horizon = c.currentTime + 0.12;
		while (session.scheduledUntil < session.clicks.length && session.clicks[session.scheduledUntil].time < horizon) {
			const k = session.clicks[session.scheduledUntil++];
			if (k.countIn || app.settings.metronome) clickAt(k.time, k.level, app.settings.metronomeVolume);
		}
		if (app.recording === 'count-in' && c.currentTime >= session.downbeat) app.recording = 'recording';
	};
	tick();
	session.timer = window.setInterval(tick, 25);
	say(`Recording from measure ${first + 1} at ${bpm} BPM`);
}

function onMidi(m: NoteMsg) {
	if (!session) return;
	const s = app.settings;
	const mapped = mapMustang(m.channel, m.note, s.mustangOpen);
	const pos = mapped ?? fallbackFingering(m.note);
	if (!pos) return;
	const t = ctxTimeFor(m.t);
	const sec = t - session.downbeat;
	const str = pos.str;
	if (m.on) {
		// Close a note still sounding on this string.
		closeString(str, sec);
		const last = session.lastVel.get(str);
		// Synth Mode hammer-ons / pull-offs reuse the last strum's velocity (provisional rule; see DECISIONS.md).
		// A repeat of the same fret must have been picked again.
		const legato = !!last && last.vel === m.vel && last.fret !== pos.fret && (m.t - last.t) <= s.legatoWindowMs;
		const note: TakeNote = {
			on: sec,
			off: sec,
			beat: (sec * session.bpm) / 60,
			str,
			fret: pos.fret,
			vel: m.vel
		};
		if (legato) note.legato = true;
		session.notes.push(note);
		session.open.set(str, { note, ctxOn: t });
		session.lastVel.set(str, { vel: m.vel, t: m.t, fret: pos.fret });
		app.hits = [...app.hits.slice(-23), { vel: m.vel, t: performance.now() }];
	} else {
		const o = session.open.get(str);
		if (o && o.note.fret === pos.fret) closeString(str, sec);
	}
}

function closeString(str: number, sec: number) {
	const o = session?.open.get(str);
	if (!o) return;
	o.note.off = Math.max(o.note.on, sec);
	session!.open.delete(str);
}

/** Notes from a non-Mustang device (one channel): finger them on the current tuning. */
function fallbackFingering(note: number): { str: number; fret: number } | null {
	const f = fingerChord([note], editor().tuning);
	return f ? f[0] : null;
}

/** Stops and returns the take (null if nothing was played). */
export function stopRecording(): Take | null {
	if (!session) return null;
	const c = audio();
	const s = session;
	session = null;
	window.clearInterval(s.timer);
	s.unsub();
	const endSec = c.currentTime - s.downbeat;
	for (const str of [...s.open.keys()]) {
		const o = s.open.get(str)!;
		o.note.off = Math.max(o.note.on, endSec);
	}
	app.recording = false;
	if (!s.notes.length) {
		say('Nothing was recorded');
		return null;
	}
	let at = 0;
	const meters: Take['meters'] = [];
	s.measures.forEach((m, i) => {
		const prev = s.measures[i - 1];
		if (!prev || prev.time.num !== m.time.num || prev.time.den !== m.time.den || prev.group.join() !== m.group.join())
			meters.push({ at, time: m.time, group: m.group });
		at += toNumber(m.capacity) * 4;
	});
	const take: Take = {
		id: takeId(),
		bpm: s.bpm,
		countIn: s.countIn,
		tuning: editor().tuning.id,
		measure: s.start,
		meters,
		notes: s.notes
	};
	return take;
}

export function isRecording() {
	return !!session;
}

/** Meters for rendering a take: from the take itself (so Re-render matches what was heard). */
export function takeMeters(take: Take) {
	if (!take.meters.length) return [{ time: { num: 4, den: 4 }, group: [1, 1, 1, 1] }];
	const out: { time: { num: number; den: number }; group: number[] }[] = [];
	let at = 0;
	const lastNoteQuarter = take.notes.reduce((m, n) => Math.max(m, n.beat + ((n.off - n.on) * take.bpm) / 60), 0);
	for (let i = 0; at <= lastNoteQuarter + 1e-6 || i === 0; i++) {
		const cur = [...take.meters].reverse().find((m) => m.at <= at + 1e-9) ?? take.meters[0];
		out.push({ time: cur.time, group: cur.group });
		at += (cur.time.num / cur.time.den) * 4;
		if (i > 2000) break;
	}
	return out;
}
