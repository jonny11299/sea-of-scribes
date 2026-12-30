<script lang="ts">
	import { isDrumTuning, drumName } from '../engine/drums';
	import { onMount, onDestroy, untrack } from 'svelte';
	import * as alphaTab from '@coderline/alphatab';
	import { app, editor, say, preview } from './state.svelte';
	import { player } from './player';
	import { toAlphaTab, type AdapterResult } from '../engine/adapter/alphatab';
	import { groupingToString } from '../engine/meter';
	import { clickTarget, onHead, pitchAt, stringAt, type ClickTarget } from './hit';
	import { locate } from '../engine/tree';
	import { trackTuning, INSTRUMENT_COLORS } from '../engine/model';
	import { midiToName } from '../engine/pitch';
	import { toString as fracStr } from '../engine/fraction';
	import { bootDone } from './boot';
	import { partPlaysSynth } from './synth/synth.svelte';

	let { view, active }: { view: 'notate' | 'tab'; active: boolean } = $props();
	const drumPart = $derived.by(() => {
		void app.rev;
		return isDrumTuning(editor().tuning);
	});

	let scroller: HTMLDivElement;
	let host: HTMLDivElement;
	let api: alphaTab.AlphaTabApi | null = null;
	let result: AdapterResult | null = null;
	let rendered = $state(0);

	interface Rect {
		x: number;
		y: number;
		w: number;
		h: number;
	}
	let selRects = $state<Rect[]>([]);
	let cursorRect = $state<Rect | null>(null);
	let stringRect = $state<Rect | null>(null);
	let barLabels = $state<{ x: number; y: number; text: string; index: number }[]>([]);
	const empty = $derived.by(() => {
		void app.rev;
		return editor().track.measures.every((m) => !m.events.length);
	});
	let fillMarks = $state<{ x: number; y: number; text: string; over: boolean }[]>([]);
	const allParts = $derived(app.settings.scoreView === 'all');
	/** The layout of the part being edited (in All, the part can change without a redraw). */
	const partLayout = () => (result ? (result.layouts[editor().part] ?? result.layout) : null);
	/** Which staff (in a system) is the part being edited. */
	const partStaff = () => Math.max(0, result?.rendered.indexOf(editor().part) ?? 0);
	/** A coloured bar beside each staff: which instrument it is. */
	let staffBars = $state<{ key: string; x: number; y: number; h: number; color: number; name: string; track: number; active: boolean }[]>([]);
	/** Clickable key and time signatures, found among alphaTab's drawn glyphs. */
	let sigAreas = $state<{ index: number; staff: number; kind: 'key' | 'time'; x: number; y: number; w: number; h: number }[]>([]);
	/** Barlines between measures, for the + and ≡ buttons. `index` is the measure after the barline. */
	let barlines = $state<{ index: number; x: number; y: number; h: number; last: boolean }[]>([]);
	let barMenu = $state<number | null>(null);
	/** Where a click would put a note: a notehead (Notate) or a string box (Tab) under the mouse. */
	let ghost = $state<{ x: number; y: number; space: number; ledgers: number[]; label: string } | null>(null);

	function cssColor(name: string): alphaTab.model.Color {
		const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#000000';
		const c = document.createElement('canvas').getContext('2d')!;
		c.fillStyle = v;
		const s = c.fillStyle as string; // normalised: #rrggbb, or rgba(r, g, b, a) when translucent
		const rgba = s.match(/[\d.]+/g)?.map(Number) ?? [];
		if (s.startsWith('rgba')) return new alphaTab.model.Color(rgba[0], rgba[1], rgba[2], Math.round(rgba[3] * 255));
		const n = parseInt(s.slice(1), 16);
		return new alphaTab.model.Color((n >> 16) & 255, (n >> 8) & 255, n & 255, 255);
	}

	function applyTheme(s: alphaTab.Settings) {
		const r = s.display.resources;
		r.staffLineColor = cssColor('--border');
		r.barSeparatorColor = cssColor('--border');
		r.mainGlyphColor = cssColor('--text');
		r.secondaryGlyphColor = cssColor('--text-mute');
		r.scoreInfoColor = cssColor('--text');
		r.barNumberColor = cssColor('--text-mute');
	}

	/** Off: the playhead steps from beat to beat and the page jumps to follow it. */
	function applyAnimations(s: alphaTab.Settings) {
		const on = app.settings.animations;
		s.player.enableAnimatedBeatCursor = on;
		s.player.nativeBrowserSmoothScroll = on;
		s.player.scrollSpeed = on ? 300 : 0;
	}

	onMount(() => {
		const s = new alphaTab.Settings();
		s.core.fontDirectory = new URL('font/', document.baseURI).href;
		s.core.engine = 'svg';
		s.core.includeNoteBounds = true;
		s.display.layoutMode = alphaTab.LayoutMode.Page;
		s.display.scale = app.settings.zoom;
		// Shown elsewhere in the app, or noise on a one-track score.
		for (const el of [alphaTab.NotationElement.TrackNames, alphaTab.NotationElement.GuitarTuning, alphaTab.NotationElement.EffectDynamics])
			s.notation.elements.set(el, false);
		s.player.enablePlayer = true;
		s.player.soundFont = new URL('soundfont/sonivox.sf2', document.baseURI).href;
		s.player.scrollElement = scroller;
		s.player.enableCursor = true;
		s.player.enableSeekToClick = false;
		s.player.enablePlaybackRangeSelection = false;
		applyAnimations(s);
		applyTheme(s);
		api = new alphaTab.AlphaTabApi(host, s);
		player.attach(api, startTick);
		api.postRenderFinished.on(() => {
			rendered++;
			bootDone();
			scheduleSigScan();
		});
		// alphaTab draws parts of the page as they scroll into view; their signatures are found when they appear.
		const observer = new MutationObserver(scheduleSigScan);
		observer.observe(host, { childList: true, subtree: true });
		stopObserving = () => observer.disconnect();
		api.playerReady.on(() => (app.playerReady = true));
		api.playerStateChanged.on((e) => (app.playing = e.state === alphaTab.synth.PlayerState.Playing));
		api.error.on((e) => {
			say(`Render error: ${e.message}`);
			bootDone();
		});
		render();
	});

	let stopObserving = () => {};
	onDestroy(() => {
		stopObserving();
		cancelAnimationFrame(sigRaf);
		player.attach(null);
		api?.destroy();
		api = null;
	});

	let raf = 0;
	function render() {
		if (!api) return;
		cancelAnimationFrame(raf);
		raf = requestAnimationFrame(() => {
			if (!api) return;
			const score = preview() ?? editor().score;
			const part = Math.min(editor().part, score.tracks.length - 1);
			const tracks = allParts ? score.tracks.map((_, i) => i) : [part];
			try {
				result = toAlphaTab(score, {
					part,
					view,
					clickTrack: true,
					accentGroups: app.settings.accentGroups,
					groupSize: app.settings.groupSize,
					title: '',
					// Notes the tuning can't reach: their tab fret in the theme's error red.
					outOfRange: { maxFret: app.settings.maxFret, color: cssColor('--bad') }
				});
				app.warnings = result.warnings;
				applyTheme(api.settings);
				applyAnimations(api.settings);
				api.settings.display.scale = app.settings.zoom;
				api.updateSettings();
				// The part being edited, or every part stacked; every part plays either way.
				result.rendered = tracks;
				api.renderScore(result.score, tracks);
				player.setClick(app.settings.metronome, app.settings.metronomeVolume);
			} catch (e) {
				say(`Can't draw the score: ${e instanceof Error ? e.message : e}`);
			}
		});
	}

	// Re-render on score changes, view changes, theme changes and previews.
	let lastXml = '';
	let lastKey = '';
	$effect(() => {
		void app.rev;
		// In All, switching parts needs no redraw: every part is drawn already.
		const key = `${allParts ? 'all' : editor().part}|${view}|${app.settings.theme}|${app.settings.groupSize}|${app.previewOn}|${app.previewRev}|${app.settings.accentGroups}|${app.settings.zoom}|${app.settings.animations}`;
		// The mixer doesn't change the drawing; only a General MIDI part's pan needs alphaTab's playback rebuilt.
		const ed = editor();
		const gmPans = ed.score.tracks.map((t, i) => (partPlaysSynth(i) ? '' : (t.pan ?? 0))).join(',');
		const xml = app.previewOn ? '' : ed.toXml({ mix: false }) + gmPans;
		if (xml !== lastXml || key !== lastKey) {
			lastXml = xml;
			lastKey = key;
			render();
		} else untrack(updateOverlays);
	});

	$effect(() => {
		void rendered;
		// Untracked: updateOverlays writes state it also reads, which would re-trigger this effect forever.
		untrack(updateOverlays);
	});

	$effect(() => {
		player.setClick(app.settings.metronome, app.settings.metronomeVolume);
	});

	function boundsOf(eventId: string): alphaTab.rendering.BeatBounds[] {
		const lookup = api?.renderer.boundsLookup;
		if (!lookup || !result) return [];
		const out: alphaTab.rendering.BeatBounds[] = [];
		for (const b of result.eventToBeats.get(eventId) ?? []) {
			const bb = lookup.findBeats(b);
			if (bb) out.push(...bb);
		}
		return out;
	}

	/** The box marking the cursor string in Tab, whether or not a note is there. */
	function stringBox(staff: { y: number; h: number }, centre: number): Rect {
		const ed = editor();
		const gap = staff.h / (ed.tuning.strings.length - 1);
		const w = Math.max(gap * 1.5, 16);
		return { x: centre - w / 2, y: staff.y + (ed.string - 1.5) * gap, w, h: gap };
	}

	/** Playback starts at the selected note; from the top when the cursor is at the very end. */
	function startTick(): number {
		const ed = editor();
		const ids = ed.selectedIds();
		const beat = result?.eventToBeats.get(ids[0])?.[0];
		const lay = partLayout();
		const last = lay?.measures[lay.measures.length - 1].beats.at(-1);
		return beat && (ids.length > 1 || last?.event.id !== ids[0]) ? beat.absolutePlaybackStart : 0;
	}

	function updateOverlays() {
		const lookup = api?.renderer.boundsLookup;
		if (!lookup || !result || app.previewOn) {
			selRects = [];
			cursorRect = null;
			stringRect = null;
			barLabels = [];
			fillMarks = [];
			barlines = [];
			sigAreas = [];
			staffBars = [];
			return;
		}
		const ed = editor();
		const ids = ed.selectedIds();
		const k = partStaff();
		const lay = partLayout()!;
		// Range: one translucent rectangle per staff system.
		const rects: Rect[] = [];
		if (ids.length > 1) {
			const bySystem = new Map<unknown, Rect>();
			for (const id of ids)
				for (const bb of boundsOf(id)) {
					const sys = bb.barBounds.masterBarBounds.staffSystemBounds;
					const bar = bb.barBounds.visualBounds;
					const x0 = bb.visualBounds.x;
					const x1 = bb.visualBounds.x + bb.visualBounds.w;
					const r = bySystem.get(sys);
					if (!r) bySystem.set(sys, { x: x0, y: bar.y, w: x1 - x0, h: bar.h });
					else {
						const nx = Math.min(r.x, x0);
						const right = Math.max(r.x + r.w, x1);
						const ny = Math.min(r.y, bar.y);
						const bottom = Math.max(r.y + r.h, bar.y + bar.h);
						bySystem.set(sys, { x: nx, y: ny, w: right - nx, h: bottom - ny });
					}
				}
			rects.push(...bySystem.values());
		}
		selRects = rects;
		// Cursor: the selected beat, or the append position after a measure's last beat.
		cursorRect = null;
		stringRect = null;
		if (ed.cursor.id) {
			const bb = boundsOf(ed.cursor.id)[0];
			if (bb) {
				// Full height of the bar, so notes above or below the staff stay inside the box (in All, of the
				// part's own staff, so the cursor shows which instrument it is in).
				const bar = allParts ? bb.barBounds.visualBounds : bb.barBounds.masterBarBounds.visualBounds;
				cursorRect = { x: bb.visualBounds.x - 4, y: bar.y, w: bb.visualBounds.w + 8, h: bar.h };
				if (view === 'tab') stringRect = stringBox(bb.barBounds.visualBounds, bb.visualBounds.x + bb.visualBounds.w / 2);
			}
		} else {
			const mb = lookup.findMasterBarByIndex(ed.cursor.measure);
			if (mb) {
				const ml = lay.measures[ed.cursor.measure];
				const lastBeat = ml?.beats[ml.beats.length - 1];
				const lastBounds = lastBeat ? boundsOf(lastBeat.event.id).filter((b) => b.barBounds.masterBarBounds === mb).pop() : undefined;
				const x = lastBounds ? lastBounds.visualBounds.x + lastBounds.visualBounds.w + 4 : (mb.bars[k]?.beats[0]?.visualBounds.x ?? mb.visualBounds.x + 24) + 4;
				const box = allParts ? (mb.bars[k]?.visualBounds ?? mb.visualBounds) : mb.visualBounds;
				cursorRect = { x, y: box.y, w: 3, h: box.h };
				const staff = mb.bars[k]?.visualBounds;
				if (view === 'tab' && staff) stringRect = stringBox(staff, x + 1);
			}
		}
		// Grouping labels where the grouping changes; fill warnings.
		const labels: typeof barLabels = [];
		const marks: typeof fillMarks = [];
		for (const ml of lay.measures) {
			const mb = lookup.findMasterBarByIndex(ml.index);
			if (!mb) continue;
			const r = ml.resolved;
			if (r.changes.group || r.changes.time) {
				const text = app.settings.showAdditiveTime ? `${groupingToString(r.group)}/${r.time.den}` : groupingToString(r.group);
				if (r.group.length > 1 || r.changes.group) labels.push({ x: mb.visualBounds.x + 4, y: mb.visualBounds.y, text, index: ml.index });
			}
			// An empty measure is a whole-measure rest (an instrument not playing there), not a mistake.
			if (ml.fill !== 'full' && ml.beats.length > 0) {
				marks.push({
					x: mb.visualBounds.x + mb.visualBounds.w - 4,
					y: allParts ? (mb.bars[k]?.visualBounds.y ?? mb.visualBounds.y) : mb.visualBounds.y,
					text: `${ml.fill === 'overfull' ? '+' : '−'}${fracStr(ml.delta)}`,
					over: ml.fill === 'overfull'
				});
			}
		}
		barLabels = labels;
		fillMarks = marks;
		const lines: typeof barlines = [];
		const count = result.layout.measures.length;
		const bars: typeof staffBars = [];
		const tracks = ed.score.tracks;
		lookup.staffSystems.forEach((sys, si) => {
			for (const mb of sys.bars) {
				const first = mb.bars[0]?.visualBounds;
				const lastStaff = mb.bars[mb.bars.length - 1]?.visualBounds;
				if (!first || !lastStaff) continue;
				// Across every staff of the system.
				lines.push({ index: mb.index + 1, x: mb.visualBounds.x + mb.visualBounds.w, y: first.y, h: lastStaff.y + lastStaff.h - first.y, last: mb.index === count - 1 });
			}
			const mb = sys.bars[0];
			mb?.bars.forEach((b, j) => {
				const t = result!.rendered[j];
				const tr = tracks[t];
				if (!tr) return;
				const v = b.visualBounds;
				bars.push({ key: `${si}-${j}`, x: mb.visualBounds.x, y: v.y, h: v.h, color: tr.color ?? t % INSTRUMENT_COLORS, name: tr.name, track: t, active: t === ed.part });
			});
		});
		barlines = lines;
		staffBars = bars;
		// Keep the cursor in view.
		if (cursorRect && scroller) {
			const offset = host.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
			const top = cursorRect.y + offset;
			const bottom = top + cursorRect.h;
			if (top < scroller.scrollTop || bottom > scroller.scrollTop + scroller.clientHeight)
				scroller.scrollTo({ top: Math.max(0, top - scroller.clientHeight / 3), behavior: app.settings.animations ? 'smooth' : 'auto' });
		}
	}

	// SMuFL ranges: clefs, time signature digits, accidentals.
	const isClef = (cp: number) => cp >= 0xe050 && cp <= 0xe07f;
	const isTime = (cp: number) => cp >= 0xe080 && cp <= 0xe09f;
	const isAccidental = (cp: number) => cp >= 0xe260 && cp <= 0xe26f;

	let sigRaf = 0;
	function scheduleSigScan() {
		cancelAnimationFrame(sigRaf);
		sigRaf = requestAnimationFrame(scanSignatures);
	}

	/**
	 * Finds where alphaTab drew each clef, key and time signature (they are text in its music font), so they can
	 * be clicked. A key of no sharps or flats still gets a narrow strip after the clef.
	 */
	function scanSignatures() {
		const lookup = api?.renderer.boundsLookup;
		if (!lookup || !result || app.previewOn) {
			sigAreas = [];
			return;
		}
		const hb = host.getBoundingClientRect();
		type G = { cp: number; x: number; w: number; y: number };
		const glyphs: G[] = [];
		for (const t of host.querySelectorAll('svg text')) {
			const cp = t.textContent?.codePointAt(0) ?? 0;
			if (!isClef(cp) && !isTime(cp) && !isAccidental(cp)) continue;
			const r = t.getBoundingClientRect();
			// The glyph's baseline: its group's translate, inside the svg part it is drawn on.
			const m = /translate\(\s*[-\d.]+[ ,]+([-\d.]+)/.exec(t.parentElement?.getAttribute('transform') ?? '');
			const svg = t.closest('svg')?.getBoundingClientRect();
			if (!m || !svg) continue;
			glyphs.push({ cp, x: r.left - hb.left, w: r.width, y: svg.top - hb.top + Number(m[1]) });
		}
		const areas: typeof sigAreas = [];
		for (const sys of lookup.staffSystems)
			for (const mb of sys.bars)
				for (const [j, bar] of mb.bars.entries()) {
				const staff = bar?.visualBounds;
				if (!staff) continue;
				const end = bar.beats[0]?.realBounds.x ?? mb.visualBounds.x + mb.visualBounds.w;
				const mine = glyphs.filter(
					(g) => g.x >= mb.visualBounds.x - 2 && g.x + g.w <= end + 2 && g.y >= staff.y - staff.h && g.y <= staff.y + 2 * staff.h
				);
				const clef = mine.find((g) => isClef(g.cp));
				const time = mine.filter((g) => isTime(g.cp));
				const accs = mine.filter((g) => isAccidental(g.cp));
				const timeLeft = time.length ? Math.min(...time.map((g) => g.x)) : end;
				if (time.length) {
					const right = Math.max(...time.map((g) => g.x + g.w));
					areas.push({ index: mb.index, staff: j, kind: 'time', x: timeLeft - 2, y: staff.y, w: right - timeLeft + 4, h: staff.h });
				}
				if (view === 'tab') continue; // tab has no key signature
				if (accs.length) {
					const left = Math.min(...accs.map((g) => g.x));
					const right = Math.max(...accs.map((g) => g.x + g.w));
					areas.push({ index: mb.index, staff: j, kind: 'key', x: left - 2, y: staff.y, w: right - left + 4, h: staff.h });
				} else if (clef) {
					const gapL = clef.x + clef.w;
					const w = Math.max(10, Math.min(14, timeLeft - gapL));
					areas.push({ index: mb.index, staff: j, kind: 'key', x: (gapL + timeLeft) / 2 - w / 2, y: staff.y, w, h: staff.h });
				}
			}
		sigAreas = areas;
	}

	function openBoxAt(index: number, kind: 'meter' | 'key' | 'bpm') {
		barMenu = null;
		editor().goTo(index);
		app.box = { kind, initial: '' };
	}

	/** What the mouse is over, and whether a click there places a note (past the end, or on a rest). */
	function targetAt(e: MouseEvent): { t: ClickTarget; places: boolean; measure: number; adds: boolean } | null {
		if (app.previewOn || app.recording || !api || !result) return null;
		const lookup = api.renderer.boundsLookup;
		if (!lookup) return null;
		const box = host.getBoundingClientRect();
		const t = clickTarget(lookup, result, e.clientX - box.left, e.clientY - box.top);
		if (!t) return null;
		if (t.kind === 'place') return { t, places: true, measure: t.measure, adds: false };
		const loc = locate(editor().score.tracks[t.track] ?? editor().track, t.eventId);
		// Notate: in the selected note's column but off its heads, a click adds that pitch to the chord.
		// Any other note is selected by the first click, wherever in its column.
		const ed = editor();
		const current = t.track === ed.part && ed.cursor.id === t.eventId;
		const adds = view === 'notate' && current && loc?.event.kind === 'note' && !onHead(t.staffY, t.heads);
		return { t, places: loc?.event.kind === 'rest', measure: loc?.measureIndex ?? 0, adds };
	}

	function onMouseDown(e: MouseEvent) {
		if (e.button !== 0) return;
		const hit = targetAt(e);
		if (!hit) return;
		const { t } = hit;
		const ed = editor();
		ghost = null;
		// In All, a click on another instrument's staff edits that instrument.
		if (t.track !== ed.part) ed.setPart(t.track);
		if (view === 'tab' && !e.shiftKey) ed.setString(stringAt(t.staffY, ed.tuning.strings.length));
		const midi = () => (view === 'notate' ? pitchAt(t.staffY, ed.tuning.kind, ed.resolved()[hit.measure].key) : undefined);
		// Mod+click on a note: add the clicked pitch to its chord, or take it out (on a head).
		if (t.kind === 'select' && view === 'notate' && (e.metaKey || e.ctrlKey) && !e.shiftKey) {
			e.preventDefault();
			ed.toggleChordPitch(midi()!, t.eventId);
			return;
		}
		// A click above or below a note's heads adds that pitch to the chord; a click on a head selects.
		if (t.kind === 'select' && hit.adds && !e.shiftKey) {
			ed.toggleChordPitch(midi()!, t.eventId, true);
			return;
		}
		if (t.kind === 'select') {
			if (hit.places && !e.shiftKey) ed.placeOnRest(t.eventId, view, midi());
			else {
				const str = ed.string;
				ed.select(t.eventId, e.shiftKey);
				if (view === 'tab' && !e.shiftKey) ed.setString(str); // the clicked string wins over the note's own
			}
		} else if (!e.shiftKey) ed.placeAtEnd(t.measure, view, midi());
	}

	function onMouseMove(e: MouseEvent) {
		const hit = e.buttons || e.shiftKey ? null : targetAt(e);
		// Off a note's heads a click adds to its chord, so the ghost shows there too (Notate).
		if (!hit?.places && !hit?.adds) {
			ghost = null;
			return;
		}
		const { t } = hit;
		const ed = editor();
		const tuning = trackTuning(ed.score, ed.score.tracks[t.track] ?? ed.track);
		if (view === 'tab') {
			const n = tuning.strings.length;
			const gap = t.staff.h / (n - 1);
			ghost = { x: t.x, y: t.staff.y + (stringAt(t.staffY, n) - 1) * gap, space: gap, ledgers: [], label: '' };
			return;
		}
		// Half a staff space per step, counted down from the top line, rounded as pitchAt rounds.
		const step = t.staff.h / 8;
		const n = 8 - Math.round((1 - t.staffY) * 8);
		const ledgers: number[] = [];
		for (let k = -2; k >= n; k -= 2) ledgers.push(t.staff.y + k * step);
		for (let k = 10; k <= n; k += 2) ledgers.push(t.staff.y + k * step);
		const key = ed.resolved()[hit.measure]?.key ?? 0;
		ghost = { x: t.x, y: t.staff.y + n * step, space: step * 2, ledgers, label: tuning.kind === 'drums' ? drumName(pitchAt(t.staffY, 'drums', 0)) : midiToName(pitchAt(t.staffY, tuning.kind, key), key) };
	}

	function openMeterFor(index: number) {
		editor().goTo(index);
		app.box = { kind: 'meter', initial: '' };
	}
</script>

<svelte:window
	onmousedown={(e) => {
		if (barMenu !== null && !(e.target as HTMLElement).closest('.barline.menu-open')) barMenu = null;
	}}
	onkeydowncapture={(e) => {
		if (barMenu !== null && e.key === 'Escape') {
			barMenu = null;
			e.stopPropagation();
		}
	}}
/>

<div class="scroller" bind:this={scroller} inert={!active}>
	<div class="sheet scroll-paper">
	{#if view === 'tab' && drumPart}
		<p class="drum-note mute">Drums have no tab: this is their drum staff.</p>
	{/if}
	<div class="page">
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="at"
			class:playing={app.playing}
			bind:this={host}
			onmousedown={onMouseDown}
			onmousemove={onMouseMove}
			onmouseleave={() => (ghost = null)}
		></div>
		<div class="overlay">
			{#each selRects as r, i (i)}
				<div class="sel" style:left="{r.x}px" style:top="{r.y}px" style:width="{r.w}px" style:height="{r.h}px"></div>
			{/each}
			{#if cursorRect}
				<div
					class="cursor"
					style:left="{cursorRect.x}px"
					style:top="{cursorRect.y}px"
					style:width="{cursorRect.w}px"
					style:height="{cursorRect.h}px"
				></div>
			{/if}
			{#if stringRect}
				<div class="string" style:left="{stringRect.x}px" style:top="{stringRect.y}px" style:width="{stringRect.w}px" style:height="{stringRect.h}px"></div>
			{/if}
			{#if ghost && active}
				{#if view === 'tab'}
					<div
						class="ghost-string"
						style:left="{ghost.x - Math.max(ghost.space * 1.5, 16) / 2 + ghost.space / 2}px"
						style:top="{ghost.y - ghost.space / 2}px"
						style:width="{Math.max(ghost.space * 1.5, 16)}px"
						style:height="{ghost.space}px"
					></div>
				{:else}
					{#each ghost.ledgers as y (y)}
						<div class="ghost-ledger" style:left="{ghost.x - ghost.space * 0.35}px" style:top="{y}px" style:width="{ghost.space * 1.9}px"></div>
					{/each}
					<div
						class="ghost-head"
						style:left="{ghost.x}px"
						style:top="{ghost.y - ghost.space / 2}px"
						style:width="{ghost.space * 1.2}px"
						style:height="{ghost.space}px"
					></div>
					<span class="ghost-label" style:left="{ghost.x + ghost.space * 1.6}px" style:top="{ghost.y}px">{ghost.label}</span>
				{/if}
			{/if}
			{#each staffBars as b (b.key)}
				<button
					class="staff-bar"
					class:active={b.active}
					style:left="{b.x}px"
					style:top="{b.y}px"
					style:height="{b.h}px"
					style:--inst="var(--inst-{b.color + 1})"
					aria-label="Edit {b.name}"
					title={b.name}
					onmouseenter={() => (ghost = null)}
					onclick={() => editor().setPart(b.track)}
				></button>
			{/each}
			{#each sigAreas as a (`${a.kind}${a.index}-${a.staff}`)}
				<button
					class="sig-area"
					style:left="{a.x}px"
					style:top="{a.y}px"
					style:width="{a.w}px"
					style:height="{a.h}px"
					aria-label={a.kind === 'key' ? `Key signature at measure ${a.index + 1}` : `Time signature at measure ${a.index + 1}`}
					title={a.kind === 'key' ? 'Key signature from here (Mod+K)' : 'Meter and grouping from here (T)'}
					onmouseenter={() => (ghost = null)}
					onclick={() => openBoxAt(a.index, a.kind === 'key' ? 'key' : 'meter')}
				></button>
			{/each}
			{#each barlines as b (b.index)}
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div
					class="barline"
					class:menu-open={barMenu === b.index}
					style:left="{b.x}px"
					style:top="{b.y}px"
					style:height="{b.h}px"
					onmouseenter={() => (ghost = null)}
				>
					<div class="bar-buttons">
						<button class="round" aria-label="Insert a measure here" title="Insert a measure here" onclick={() => editor().insertMeasureAt(b.index)}>+</button>
						{#if !b.last}
							<button
								class="round"
								aria-label="Changes from the next measure"
								aria-expanded={barMenu === b.index}
								title="Changes from the next measure"
								onclick={() => (barMenu = barMenu === b.index ? null : b.index)}>≡</button
							>
						{/if}
					</div>
					{#if barMenu === b.index}
						<div class="bar-menu" role="menu">
							<button role="menuitem" onclick={() => openBoxAt(b.index, 'meter')}>Change time signature</button>
							<button role="menuitem" onclick={() => openBoxAt(b.index, 'key')}>Change key signature</button>
							<button role="menuitem" onclick={() => openBoxAt(b.index, 'bpm')}>Change tempo</button>
						</div>
					{/if}
				</div>
			{/each}
			{#each barLabels as l (l.index)}
				<button class="group-label" style:left="{l.x}px" style:top="{l.y}px" onclick={() => openMeterFor(l.index)} title="Meter and grouping (T)">
					{l.text}
				</button>
			{/each}
			{#each fillMarks as f, i (i)}
				<span class="fill" class:over={f.over} style:left="{f.x}px" style:top="{f.y}px" title={f.over ? 'Overfull measure' : 'Underfull measure'}>{f.text}</span>
			{/each}
		</div>
	</div>
	{#if empty && !app.previewOn}
		<p class="hint styled">{view === 'tab' ? 'Click a string to place a note, then type its fret' : 'Click the staff to place a note, or type A–G'}</p>
	{/if}
	</div>
</div>

<style>
	.scroller {
		position: relative;
		height: 100%;
		overflow: auto;
		/* No background of its own: the page's (with Heathermist's wash) shows through. */
		/* Wide windows widen the gutters beside the sheet, where App.svelte's margin vines grow. */
		padding-inline: clamp(0px, (100cqw - 1100px) / 6, var(--space-xl));
	}
	/* The padding leaves room for the corner flourishes, so they never touch the music. */
	.sheet {
		position: relative;
		margin: var(--space-s) var(--space-s-l);
		padding: var(--space-xl);
		min-height: calc(100% - 2 * var(--space-s));
	}
	/* Corner flourishes (design/VISUAL.md §0): one static mask in the theme's ornament ink. */
	.sheet::before {
		content: '';
		position: absolute;
		inset: var(--space-2xs);
		pointer-events: none;
		background: var(--orn);
		opacity: 0.85;
		mask:
			url('../assets/art/corner-tl.svg') top left / var(--space-2xl) var(--space-2xl) no-repeat,
			url('../assets/art/corner-tr.svg') top right / var(--space-2xl) var(--space-2xl) no-repeat,
			url('../assets/art/corner-bl.svg') bottom left / var(--space-2xl) var(--space-2xl) no-repeat,
			url('../assets/art/corner-br.svg') bottom right / var(--space-2xl) var(--space-2xl) no-repeat;
	}
	/* Turned wooden ends on both rollers. */
	.sheet::after {
		--knob: radial-gradient(
			circle at 40% 35%,
			color-mix(in srgb, var(--rod) 55%, white),
			var(--rod) 45%,
			color-mix(in srgb, var(--rod) 50%, black) 75%,
			transparent 78%
		);
		content: '';
		position: absolute;
		inset: calc((var(--space-3xs) - var(--space-2xs)) / 2) calc(-1 * var(--space-2xs));
		pointer-events: none;
		background:
			var(--knob) top left / var(--space-2xs) var(--space-2xs) no-repeat,
			var(--knob) top right / var(--space-2xs) var(--space-2xs) no-repeat,
			var(--knob) bottom left / var(--space-2xs) var(--space-2xs) no-repeat,
			var(--knob) bottom right / var(--space-2xs) var(--space-2xs) no-repeat;
	}
	.page {
		position: relative;
	}
	.hint {
		margin: 0;
		text-align: center;
		font-size: calc(var(--step-0) * var(--font-scale));
		color: var(--text-mute);
	}
	.at {
		position: relative;
		min-height: 100%;
	}
	.overlay {
		position: absolute;
		inset: 0;
		pointer-events: none;
		/* alphaTab's drawn parts stack themselves; the clickable bits here must be above them. */
		z-index: 1;
	}
	.sel {
		position: absolute;
		background: var(--selection);
		border: var(--hair) solid var(--primary);
	}
	.cursor {
		position: absolute;
		border: var(--line) solid var(--primary);
		background: color-mix(in srgb, var(--primary) 12%, transparent);
	}
	.string {
		position: absolute;
		border: var(--line) solid var(--primary);
		background: color-mix(in srgb, var(--primary) 30%, transparent);
	}
	/* Which instrument a staff is: a bar in its colour just left of the staff. */
	.staff-bar {
		position: absolute;
		width: 5px;
		transform: translateX(-12px);
		padding: 0;
		border: 0;
		border-radius: 2px;
		pointer-events: auto;
		background: color-mix(in srgb, var(--inst) 55%, transparent);
	}
	.staff-bar.active,
	.staff-bar:hover {
		background: var(--inst);
	}
	/* Key and time signatures: a click opens their box. */
	.sig-area {
		position: absolute;
		pointer-events: auto;
		padding: 0;
		border: var(--hair) solid transparent;
		background: transparent;
	}
	.sig-area:hover {
		border-color: var(--primary);
		background: var(--selection);
	}
	/* Barlines: hovering shows + (insert a measure) and ≡ (changes from the next measure) above the staff. */
	.barline {
		position: absolute;
		width: 10px;
		transform: translateX(-50%);
		pointer-events: auto;
	}
	.barline:hover,
	.barline.menu-open {
		background: color-mix(in srgb, var(--primary) 25%, transparent);
	}
	.bar-buttons {
		position: absolute;
		bottom: calc(100% + var(--space-3xs));
		left: 50%;
		transform: translateX(-50%);
		display: flex;
		gap: var(--space-3xs);
		/* Bridges the gap down to the staff, so the mouse can reach the buttons. */
		padding-bottom: var(--space-3xs);
		margin-bottom: calc(-1 * var(--space-3xs));
		opacity: 0;
		pointer-events: none;
	}
	.barline:hover .bar-buttons,
	.barline.menu-open .bar-buttons {
		opacity: 1;
		pointer-events: auto;
	}
	.round {
		width: 1.9em;
		height: 1.9em;
		padding: 0;
		border-radius: 50%;
		border-width: var(--hair);
		border-color: var(--primary);
		display: grid;
		place-items: center;
		line-height: 1;
	}
	.bar-menu {
		position: absolute;
		top: 0;
		left: calc(100% + var(--space-3xs));
		z-index: 2;
		display: grid;
		background: var(--surface);
		border: var(--hair) solid var(--border);
		white-space: nowrap;
	}
	.bar-menu button {
		border: 0;
		text-align: left;
		background: transparent;
	}
	.bar-menu button:hover {
		background: var(--button-hover);
	}
	/* Ghost note: where a click would place a note. */
	.ghost-head {
		position: absolute;
		border-radius: 50%;
		transform: rotate(-20deg);
		background: color-mix(in srgb, var(--primary) 55%, transparent);
	}
	.ghost-ledger {
		position: absolute;
		height: var(--hair);
		background: color-mix(in srgb, var(--primary) 70%, transparent);
	}
	.ghost-label {
		position: absolute;
		transform: translateY(-50%);
		font-size: calc(var(--step--2) * var(--font-scale) * 0.85);
		color: var(--primary);
	}
	.ghost-string {
		position: absolute;
		border: var(--hair) dashed var(--primary);
		background: color-mix(in srgb, var(--primary) 15%, transparent);
	}
	.group-label {
		position: absolute;
		transform: translateY(-110%);
		pointer-events: auto;
		font-size: calc(var(--step--2) * var(--font-scale) * 0.85);
		padding: 0 var(--space-3xs);
		border: 0;
		background: transparent;
		color: var(--text-mute);
	}
	.group-label:hover {
		color: var(--primary);
		background: transparent;
	}
	.fill {
		position: absolute;
		transform: translate(-100%, -110%);
		font-size: calc(var(--step--2) * var(--font-scale) * 0.85);
		color: var(--text-mute);
	}
	.fill.over {
		color: var(--bad);
	}
	/* alphaTab's playback cursor: only while playing, or it looks like a second edit cursor. */
	.at:not(.playing) :global(.at-cursors) {
		visibility: hidden;
	}
	:global(.at-cursor-bar) {
		background: color-mix(in srgb, var(--primary) 15%, transparent);
	}
	:global(.at-cursor-beat) {
		background: var(--primary);
		width: 3px;
	}
	:global(.at-highlight *) {
		fill: var(--primary);
		stroke: var(--primary);
	}
	.drum-note {
		margin: var(--space-2xs) var(--space-s) 0;
	}
</style>
