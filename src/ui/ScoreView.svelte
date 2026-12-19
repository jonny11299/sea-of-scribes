<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import * as alphaTab from '@coderline/alphatab';
	import { app, editor, say, preview } from './state.svelte';
	import { player } from './player';
	import { toAlphaTab, type AdapterResult } from '../engine/adapter/alphatab';
	import { groupingToString, timeToString } from '../engine/meter';
	import { toString as fracStr } from '../engine/fraction';

	let { view }: { view: 'notate' | 'tab' } = $props();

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
	let fillMarks = $state<{ x: number; y: number; text: string; over: boolean }[]>([]);

	function cssColor(name: string): alphaTab.model.Color {
		const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#000000';
		const c = document.createElement('canvas').getContext('2d')!;
		c.fillStyle = v;
		const hex = c.fillStyle as string; // normalised #rrggbb
		const n = parseInt(hex.slice(1), 16);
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

	onMount(() => {
		const s = new alphaTab.Settings();
		s.core.fontDirectory = new URL('font/', document.baseURI).href;
		s.core.engine = 'svg';
		s.core.includeNoteBounds = true;
		s.display.layoutMode = alphaTab.LayoutMode.Page;
		s.display.scale = 1.0;
		s.player.enablePlayer = true;
		s.player.soundFont = new URL('soundfont/sonivox.sf2', document.baseURI).href;
		s.player.scrollElement = scroller;
		s.player.enableCursor = true;
		s.player.enableSeekToClick = false;
		s.player.enablePlaybackRangeSelection = false;
		applyTheme(s);
		api = new alphaTab.AlphaTabApi(host, s);
		player.attach(api);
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
				api.updateSettings();
				api.renderScore(result.score, [0]);
				player.setClickMuted(!app.settings.metronome);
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
		const key = `${view}|${app.settings.theme}|${app.settings.groupSize}|${app.previewOn}|${app.previewRev}|${app.settings.accentGroups}`;
		const xml = app.previewOn ? '' : editor().toXml();
		if (xml !== lastXml || key !== lastKey) {
			lastXml = xml;
			lastKey = key;
			render();
		} else updateOverlays();
	});

	$effect(() => {
		void rendered;
		updateOverlays();
	});

	$effect(() => {
		player.setClickMuted(!app.settings.metronome);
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
				const bar = bb.barBounds.visualBounds;
				cursorRect = { x: bb.visualBounds.x - 2, y: bar.y, w: bb.visualBounds.w + 4, h: bar.h };
				// Tab: mark the note on the cursor string (alphaTab counts strings from the lowest).
				if (view === 'tab') {
					const count = ed.tuning.strings.length;
					const nb = bb.notes?.find((n) => n.note.string === count + 1 - ed.string);
					if (nb) {
						const h = nb.noteHeadBounds;
						stringRect = { x: h.x - 3, y: h.y - 2, w: h.w + 6, h: h.h + 4 };
					}
				}
			}
		} else {
			const mb = lookup.findMasterBarByIndex(ed.cursor.measure);
			if (mb) {
				const ml = result.layout.measures[ed.cursor.measure];
				const lastBeat = ml?.beats[ml.beats.length - 1];
				const lastBounds = lastBeat ? boundsOf(lastBeat.event.id).filter((b) => b.barBounds.masterBarBounds === mb).pop() : undefined;
				const x = lastBounds ? lastBounds.visualBounds.x + lastBounds.visualBounds.w + 4 : mb.visualBounds.x + 24;
				cursorRect = { x, y: mb.visualBounds.y, w: 3, h: mb.visualBounds.h };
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
			const top = cursorRect.y;
			const bottom = cursorRect.y + cursorRect.h;
			if (top < scroller.scrollTop || bottom > scroller.scrollTop + scroller.clientHeight)
				scroller.scrollTo({ top: Math.max(0, top - scroller.clientHeight / 3), behavior: 'smooth' });
		}
	}

	function onMouseDown(e: MouseEvent) {
		if (e.button !== 0 || app.previewOn || !api || !result) return;
		const lookup = api.renderer.boundsLookup;
		if (!lookup) return;
		const box = host.getBoundingClientRect();
		const x = e.clientX - box.left;
		const y = e.clientY - box.top;
		const ed = editor();
		// Which bar was clicked?
		let bar: alphaTab.rendering.MasterBarBounds | null = null;
		for (const sys of lookup.staffSystems)
			for (const mb of sys.bars) {
				const v = mb.visualBounds;
				if (x >= v.x && x <= v.x + v.w && y >= v.y && y <= v.y + v.h) bar = mb;
			}
		const beat = lookup.getBeatAtPos(x, y);
		if (bar) {
			const ml = result.layout.measures[bar.index];
			const own = ml?.beats.filter((b) => !b.carried) ?? [];
			const last = own[own.length - 1];
			const lastB = last ? boundsOf(last.event.id).filter((b) => b.barBounds.masterBarBounds === bar).pop() : undefined;
			const pastEnd = !lastB || x > lastB.visualBounds.x + lastB.visualBounds.w + 6;
			if (pastEnd && ml && ml.fill !== 'full' && !(ml.fill === 'overfull')) {
				ed.placeAtEnd(bar.index, view);
				return;
			}
		}
		if (beat) {
			const ref = result.beatToEvent.get(beat.id);
			if (ref) ed.select(ref.eventId, e.shiftKey);
		}
	}

	function openMeterFor(index: number) {
		editor().selectEnd(index);
		app.box = { kind: 'meter', initial: '' };
	}
</script>

<div class="scroller" bind:this={scroller}>
	<div class="page">
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div class="at" bind:this={host} onmousedown={onMouseDown}></div>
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
				<button class="group-label" style:left="{l.x}px" style:top="{l.y}px" onclick={() => openMeterFor(l.index)} title="Meter and grouping (Mod+T)">
					{l.text}
				</button>
			{/each}
			{#each fillMarks as f, i (i)}
				<span class="fill" class:over={f.over} style:left="{f.x}px" style:top="{f.y}px" title={f.over ? 'Overfull measure' : 'Underfull measure'}>{f.text}</span>
			{/each}
		</div>
	</div>
</div>

<style>
	.scroller {
		position: relative;
		height: 100%;
		overflow: auto;
		background: var(--bg);
	}
	.page {
		position: relative;
		padding: var(--space-s) var(--space-s-l);
	}
	.at {
		position: relative;
		min-height: 100%;
	}
	.overlay {
		position: absolute;
		inset: var(--space-s) var(--space-s-l);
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
		border: var(--line) solid var(--accent);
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
	/* alphaTab's playback cursor */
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
