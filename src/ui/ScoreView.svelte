<script lang="ts">
	import { onMount, onDestroy, untrack } from 'svelte';
	import * as alphaTab from '@coderline/alphatab';
	import { app, editor, say, preview } from './state.svelte';
	import { player } from './player';
	import { toAlphaTab, type AdapterResult } from '../engine/adapter/alphatab';
	import { groupingToString } from '../engine/meter';
	import { clickTarget, pitchAt, stringAt } from './hit';
	import { toString as fracStr } from '../engine/fraction';

	let { view, active }: { view: 'notate' | 'tab'; active: boolean } = $props();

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
		});
		api.playerReady.on(() => (app.playerReady = true));
		api.playerStateChanged.on((e) => (app.playing = e.state === alphaTab.synth.PlayerState.Playing));
		api.error.on((e) => say(`Render error: ${e.message}`));
		render();
	});

	onDestroy(() => {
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
			try {
				result = toAlphaTab(score, {
					view,
					clickTrack: true,
					accentGroups: app.settings.accentGroups,
					groupSize: app.settings.groupSize,
					title: ''
				});
				app.warnings = result.warnings;
				applyTheme(api.settings);
				applyAnimations(api.settings);
				api.settings.display.scale = app.settings.zoom;
				api.updateSettings();
				api.renderScore(result.score, [0]);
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
		const key = `${view}|${app.settings.theme}|${app.settings.groupSize}|${app.previewOn}|${app.previewRev}|${app.settings.accentGroups}|${app.settings.zoom}|${app.settings.animations}`;
		const xml = app.previewOn ? '' : editor().toXml();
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
		const last = result?.layout.measures[result.layout.measures.length - 1].beats.at(-1);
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
			return;
		}
		const ed = editor();
		const ids = ed.selectedIds();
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
				// Full height of the bar, so notes above or below the staff stay inside the box.
				const bar = bb.barBounds.masterBarBounds.visualBounds;
				cursorRect = { x: bb.visualBounds.x - 4, y: bar.y, w: bb.visualBounds.w + 8, h: bar.h };
				if (view === 'tab') stringRect = stringBox(bb.barBounds.visualBounds, bb.visualBounds.x + bb.visualBounds.w / 2);
			}
		} else {
			const mb = lookup.findMasterBarByIndex(ed.cursor.measure);
			if (mb) {
				const ml = result.layout.measures[ed.cursor.measure];
				const lastBeat = ml?.beats[ml.beats.length - 1];
				const lastBounds = lastBeat ? boundsOf(lastBeat.event.id).filter((b) => b.barBounds.masterBarBounds === mb).pop() : undefined;
				const x = lastBounds ? lastBounds.visualBounds.x + lastBounds.visualBounds.w + 4 : (mb.bars[0]?.beats[0]?.visualBounds.x ?? mb.visualBounds.x + 24) + 4;
				cursorRect = { x, y: mb.visualBounds.y, w: 3, h: mb.visualBounds.h };
				const staff = mb.bars[0]?.visualBounds;
				if (view === 'tab' && staff) stringRect = stringBox(staff, x + 1);
			}
		}
		// Grouping labels where the grouping changes; fill warnings.
		const labels: typeof barLabels = [];
		const marks: typeof fillMarks = [];
		for (const ml of result.layout.measures) {
			const mb = lookup.findMasterBarByIndex(ml.index);
			if (!mb) continue;
			const r = ml.resolved;
			if (r.changes.group || r.changes.time) {
				const text = app.settings.showAdditiveTime ? `${groupingToString(r.group)}/${r.time.den}` : groupingToString(r.group);
				if (r.group.length > 1 || r.changes.group) labels.push({ x: mb.visualBounds.x + 4, y: mb.visualBounds.y, text, index: ml.index });
			}
			if (ml.fill !== 'full' && !(ml.index === result.layout.measures.length - 1 && ml.beats.length === 0)) {
				marks.push({
					x: mb.visualBounds.x + mb.visualBounds.w - 4,
					y: mb.visualBounds.y,
					text: `${ml.fill === 'overfull' ? '+' : '−'}${fracStr(ml.delta)}`,
					over: ml.fill === 'overfull'
				});
			}
		}
		barLabels = labels;
		fillMarks = marks;
		// Keep the cursor in view.
		if (cursorRect && scroller) {
			const offset = host.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
			const top = cursorRect.y + offset;
			const bottom = top + cursorRect.h;
			if (top < scroller.scrollTop || bottom > scroller.scrollTop + scroller.clientHeight)
				scroller.scrollTo({ top: Math.max(0, top - scroller.clientHeight / 3), behavior: app.settings.animations ? 'smooth' : 'auto' });
		}
	}

	function onMouseDown(e: MouseEvent) {
		if (e.button !== 0 || app.previewOn || app.recording || !api || !result) return;
		const lookup = api.renderer.boundsLookup;
		if (!lookup) return;
		const box = host.getBoundingClientRect();
		const x = e.clientX - box.left;
		const y = e.clientY - box.top;
		const ed = editor();
		const t = clickTarget(lookup, result, x, y);
		if (!t) return;
		if (view === 'tab' && !e.shiftKey) ed.setString(stringAt(t.staffY, ed.tuning.strings.length));
		if (t.kind === 'select') {
			const str = ed.string;
			ed.select(t.eventId, e.shiftKey);
			if (view === 'tab' && !e.shiftKey) ed.setString(str); // the clicked string wins over the note's own
		} else if (!e.shiftKey)
			ed.placeAtEnd(t.measure, view, view === 'notate' ? pitchAt(t.staffY, ed.tuning.kind, ed.resolved()[t.measure].key) : undefined);
	}

	function openMeterFor(index: number) {
		editor().goTo(index);
		app.box = { kind: 'meter', initial: '' };
	}
</script>

<div class="scroller" bind:this={scroller} inert={!active}>
	<div class="sheet scroll-paper">
	<div class="page">
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div class="at" class:playing={app.playing} bind:this={host} onmousedown={onMouseDown}></div>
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
		background: var(--bg);
	}
	.sheet {
		margin: var(--space-s) var(--space-s-l);
		padding: var(--space-m) var(--space-s-m);
		min-height: calc(100% - 2 * var(--space-s));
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
</style>
