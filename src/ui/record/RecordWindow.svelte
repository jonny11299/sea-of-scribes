<script lang="ts">
	/**
	 * The Record tab (IDEAS 6): an arrangement view after Ableton's. Time runs left to right in bars; a lane per
	 * instrument holds clips of takes (recorded here or dropped in as MIDI files), and an audio lane holds a file to
	 * play along with. Clips move, cut, duplicate, trim and stretch; a clip goes into the score through the Render
	 * panel (Write to score). The top bar's transport is the app's one transport: from here it plays the arrangement,
	 * and whatever is already playing (the score too) shows here and keeps going.
	 */
	import { onMount, flushSync } from 'svelte';
	import { app, editor, isMac, saveSettings } from '../state.svelte';
	import Knob from '../synth/Knob.svelte';
	import {
		rec,
		songTimeline,
		songEnd,
		gridStep,
		snap,
		notesOf,
		clipName,
		change,
		beginDrag,
		dragTo,
		undo,
		redo,
		splitSelected,
		splitAt,
		duplicateSelected,
		deleteSelected,
		copySelected,
		cutSelected,
		paste,
		setClipNative,
		takeOf,
		setLane,
		importMidi,
		finishImport,
		loadAudioFile,
		removeAudio,
		armedLane,
		monitor,
		writeToScore,
		zoom,
		ADAPTIVE,
		FIXED
	} from './record.svelte';
	import { laneOf, clipEnd, copyClip, trimStart, trimEnd, stretchStart, stretchEnd, type Clip } from '../../engine/arrangement';
	import { qToSec, secToQ } from '../../engine/timeline';
	import { INSTRUMENT_COLORS } from '../../engine/model';
	import { peaksPath } from '../synth/shapes';

	const LANE_H = 76;
	const RULER_H = 26;
	const mod = isMac ? '⌘' : 'Ctrl+';

	onMount(() => {
		monitor(true);
		return () => monitor(false);
	});

	const tracks = $derived.by(() => {
		void app.rev;
		return editor().score.tracks.map((t, i) => ({ id: t.id, name: t.name, color: (t.color ?? i) % INSTRUMENT_COLORS }));
	});
	const tl = $derived.by(() => {
		void app.rev;
		return songTimeline();
	});
	const px = $derived(rec.pxPerQ);
	const width = $derived.by(() => {
		void rec.rev;
		void app.rev;
		return songEnd() * px;
	});

	let scroller = $state<HTMLDivElement>();
	let scrollLeft = $state(0);
	let viewW = $state(800);
	const qAt = (clientX: number) => (clientX - scroller!.getBoundingClientRect().left + scroller!.scrollLeft) / px;

	// ---- what's drawn in view: bars, beats, the grid ----
	const lines = $derived.by(() => {
		void rec.grid.mode;
		void rec.grid.adaptive;
		void rec.grid.fixed;
		void rec.grid.triplet;
		const from = scrollLeft / px - 1;
		const to = (scrollLeft + viewW) / px + 1;
		const out: { x: number; kind: 'bar' | 'beat' | 'grid'; label?: string }[] = [];
		for (const m of tl.measures) {
			if (m.q + m.len < from) continue;
			if (m.q > to) break;
			const step = gridStep(m.q);
			const bars = step >= m.len - 1e-9 ? Math.round(step / m.len) : 1;
			const labelEvery = Math.max(1, Math.ceil(40 / (m.len * px)));
			out.push({ x: m.q * px, kind: 'bar', label: m.index % labelEvery === 0 ? String(m.index + 1) : undefined });
			if (bars > 1 || !step) continue;
			for (let q = m.q + step; q < m.q + m.len - 1e-6; q += step) out.push({ x: q * px, kind: Math.abs(((q - m.q) * m.time.den) / 4 - Math.round(((q - m.q) * m.time.den) / 4)) < 1e-6 ? 'beat' : 'grid' });
		}
		return out;
	});

	// ---- where the sound is: the arrangement's playback, or the score's (it plays on when this tab opens) ----
	const running = $derived(rec.playing || rec.scoreAt !== null);
	const at = $derived(rec.playing ? rec.position : (rec.scoreAt ?? rec.playhead));

	// ---- follow the sound ----
	// Following, the view rides along with the sound (on the ferry): the line travels to 40% of the way across, then
	// stays there while the bars glide under it, every frame, with no jumps. Scrolling sideways by hand stops following,
	// as in Ableton.
	const ANCHOR = 0.4;
	$effect(() => {
		const x = at * px;
		if (!running || !rec.follow || !scroller) return;
		const target = Math.max(0, x - viewW * ANCHOR);
		if (target > scroller.scrollLeft || x < scroller.scrollLeft || x > scroller.scrollLeft + viewW) scroller.scrollLeft = target;
	});

	// ---- dragging clips ----
	type Drag = { id: string; kind: 'move' | 'trim-start' | 'trim-end' | 'stretch-start' | 'stretch-end'; q0: number; orig: Clip; lane0: number };
	let drag: Drag | null = null;
	let lanesEl = $state<HTMLDivElement>();
	const EDGE = 7;

	/** Off the grid while dragging or clicking: Cmd (Ctrl), as in Ableton. Alt/Option is copy. */
	const offGrid = (e: MouseEvent) => (isMac ? e.metaKey : e.ctrlKey);

	function clipDown(e: PointerEvent, c: Clip, lane: number) {
		if (e.button !== 0) return;
		e.stopPropagation();
		menu = null;
		rec.selected = c.id;
		rec.lane = c.lane;
		const el = e.currentTarget as HTMLElement;
		const r = el.getBoundingClientRect();
		const x = e.clientX - r.left;
		const handle = (e.target as HTMLElement).dataset.handle;
		const kind: Drag['kind'] = handle === 'stretch-start' || handle === 'stretch-end' ? handle : x < EDGE ? 'trim-start' : x > r.width - EDGE ? 'trim-end' : 'move';
		beginDrag();
		let id = c.id;
		if (kind === 'move' && e.altKey) {
			// Alt-drag: drag a copy, leaving the clip where it was (one undo step with the move).
			const copy = copyClip(c, c.at);
			dragTo((a) => a.clips.push(copy));
			id = copy.id;
			rec.selected = copy.id;
		}
		drag = { id, kind, q0: qAt(e.clientX), orig: { ...c, id }, lane0: lane };
		el.setPointerCapture(e.pointerId);
	}
	function clipMove(e: PointerEvent) {
		if (!drag) return;
		const d = drag;
		const free = offGrid(e);
		const q = qAt(e.clientX);
		const s = (v: number) => (free ? Math.max(0, v) : snap(v));
		const o = d.orig;
		let next: Clip;
		if (d.kind === 'move') {
			const laneIdx = Math.max(0, Math.min(tracks.length - 1, Math.floor((e.clientY - lanesEl!.getBoundingClientRect().top) / LANE_H)));
			next = { ...o, at: s(o.at + q - d.q0), lane: tracks[laneIdx]?.id ?? o.lane };
		} else if (d.kind === 'trim-start') next = trimStart(o, s(q));
		else if (d.kind === 'trim-end') next = trimEnd(o, s(q));
		else if (d.kind === 'stretch-start') next = stretchStart(o, Math.min(s(q), clipEnd(o) - 0.05));
		else next = stretchEnd(o, Math.max(s(q), o.at + 0.05));
		dragTo((a) => {
			const i = a.clips.findIndex((x) => x.id === d.id);
			if (i >= 0) a.clips[i] = next;
		});
	}
	function clipUp() {
		drag = null;
	}

	// ---- the audio lane ----
	let audioDrag: { q0: number; offset: number } | null = null;
	function audioDown(e: PointerEvent) {
		if (e.button !== 0 || !rec.arrangement.audio) return;
		e.stopPropagation();
		audioDrag = { q0: qAt(e.clientX), offset: rec.arrangement.audio.offset };
		beginDrag();
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
	}
	function audioMove(e: PointerEvent) {
		const a = rec.arrangement.audio;
		if (!audioDrag || !a) return;
		let q = audioQ(audioDrag.offset) + qAt(e.clientX) - audioDrag.q0;
		if (!offGrid(e) && q >= 0) q = snap(q);
		// Before the song's start (its first bars cut off), at the opening tempo.
		const offset = q >= 0 ? qToSec(tl, q) : (q * 60) / tl.segments[0].bpm;
		dragTo((x) => x.audio && (x.audio.offset = Math.max(-rec.audioSeconds, offset)));
	}

	/** Seconds on the song's timeline → quarters (linear before the start). */
	const audioQ = (sec: number) => (sec >= 0 ? secToQ(tl, sec) : (sec * tl.segments[0].bpm) / 60);

	// ---- the playhead ----
	const placeAt = (e: MouseEvent) => (offGrid(e) ? Math.max(0, qAt(e.clientX)) : snap(qAt(e.clientX)));
	function setPlayhead(e: PointerEvent, lane?: string) {
		if (e.button !== 0) return;
		menu = null;
		rec.playhead = placeAt(e);
		if (!rec.playing) rec.position = rec.playhead;
		rec.selected = null;
		if (lane) rec.lane = lane;
	}

	// ---- zoom by dragging the ruler (Ableton's): down zooms in, up zooms out, sideways scrolls; a click without a drag
	// puts the playhead there ----
	let rulerDrag: { x0: number; y0: number; q: number; px0: number; moved: boolean } | null = null;
	function rulerDown(e: PointerEvent) {
		if (e.button !== 0 || !scroller) return;
		menu = null;
		rulerDrag = { x0: e.clientX, y0: e.clientY, q: qAt(e.clientX), px0: rec.pxPerQ, moved: false };
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
	}
	function rulerMove(e: PointerEvent) {
		const d = rulerDrag;
		if (!d || !scroller) return;
		if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 4) return;
		d.moved = true;
		setZoom(d.px0 * Math.exp((e.clientY - d.y0) / 90), d.q, e.clientX - scroller.getBoundingClientRect().left);
	}
	function rulerUp(e: PointerEvent) {
		const d = rulerDrag;
		rulerDrag = null;
		if (d && !d.moved) setPlayhead(e);
	}
	/** Zooms to `pxPerQ`, keeping song position `q` at `x` px from the view's left edge. */
	function setZoom(pxPerQ: number, q: number, x: number) {
		if (!scroller) return;
		rec.pxPerQ = Math.max(2, Math.min(400, pxPerQ));
		flushSync(); // the canvas takes its new width before scrolling
		scroller.scrollLeft = Math.max(0, q * rec.pxPerQ - x);
		scrollLeft = scroller.scrollLeft;
		if (running) rec.follow = false;
	}

	// ---- the overview: the whole song, with the part in view as a box. Drag the box to scroll, its edges to zoom (the
	// other edge stays), or click beside it to go there ----
	let overview = $state<HTMLDivElement>();
	let ovW = $state(600);
	const totalQ = $derived(Math.max(width, viewW) / px);
	const box = $derived({ left: (scrollLeft / px / totalQ) * ovW, width: Math.min(ovW, (viewW / px / totalQ) * ovW) });
	let ovDrag: { kind: 'move' | 'start' | 'end'; x0: number; q0: number; q1: number } | null = null;
	function ovDown(e: PointerEvent) {
		if (e.button !== 0 || !overview) return;
		const x = e.clientX - overview.getBoundingClientRect().left;
		const handle = (e.target as HTMLElement).dataset.edge as 'start' | 'end' | undefined;
		const q0 = scrollLeft / px;
		const q1 = q0 + viewW / px;
		if (!handle && (x < box.left || x > box.left + box.width)) {
			// Beside the box: centre the view there.
			scroller!.scrollLeft = Math.max(0, (x / ovW) * totalQ * px - viewW / 2);
			if (running) rec.follow = false;
		}
		ovDrag = { kind: handle ?? 'move', x0: e.clientX, q0: scroller!.scrollLeft / px, q1: scroller!.scrollLeft / px + (q1 - q0) };
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
	}
	function ovMove(e: PointerEvent) {
		const d = ovDrag;
		if (!d || !scroller) return;
		const dq = ((e.clientX - d.x0) / ovW) * totalQ;
		if (d.kind === 'move') {
			scroller.scrollLeft = Math.max(0, (d.q0 + dq) * px);
			if (running) rec.follow = false;
		} else if (d.kind === 'start') {
			const q0 = Math.max(0, Math.min(d.q1 - 0.25, d.q0 + dq));
			setZoom(viewW / (d.q1 - q0), q0, 0);
		} else {
			const q1 = Math.max(d.q0 + 0.25, d.q1 + dq);
			setZoom(viewW / (q1 - d.q0), d.q0, 0);
		}
	}

	// ---- files ----
	let midiInput = $state<HTMLInputElement>();
	let audioInput = $state<HTMLInputElement>();
	let over = $state<string | null>(null);
	const isMidi = (f: File) => /\.(midi?|smf|kar)$/i.test(f.name);
	function dropOnLane(e: DragEvent, lane: string) {
		e.preventDefault();
		over = null;
		const files = [...(e.dataTransfer?.files ?? [])];
		const at = snap(qAt(e.clientX));
		for (const f of files) {
			if (isMidi(f)) void importMidi(f, lane, at);
			else void loadAudioFile(f);
		}
	}
	function pickMidi(e: Event) {
		const f = (e.currentTarget as HTMLInputElement).files?.[0];
		if (f) void importMidi(f, armedLane(), rec.playhead);
		(e.currentTarget as HTMLInputElement).value = '';
	}
	function pickAudio(e: Event) {
		const f = (e.currentTarget as HTMLInputElement).files?.[0];
		if (f) void loadAudioFile(f);
		(e.currentTarget as HTMLInputElement).value = '';
	}

	function wheel(e: WheelEvent) {
		if (!(e.ctrlKey || e.metaKey)) {
			if (running && rec.follow && Math.abs(e.deltaX) > Math.abs(e.deltaY)) rec.follow = false;
			return;
		}
		e.preventDefault();
		const q = qAt(e.clientX);
		const off = e.clientX - scroller!.getBoundingClientRect().left;
		zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15);
		requestAnimationFrame(() => scroller && (scroller.scrollLeft = q * rec.pxPerQ - off));
	}

	// ---- the clip menu (right-click) ----
	let menu = $state<{ x: number; y: number; q: number; lane: string; clip: string | null } | null>(null);
	function openMenu(e: MouseEvent, lane: string, clip: Clip | null) {
		e.preventDefault();
		e.stopPropagation();
		if (clip) rec.selected = clip.id;
		rec.lane = lane;
		menu = { x: e.clientX, y: e.clientY, q: placeAt(e), lane, clip: clip?.id ?? null };
	}
	function pasteHere() {
		if (!menu) return;
		rec.playhead = menu.q;
		rec.lane = menu.lane;
		menu = null;
		paste();
	}
	/** A menu item: closes the menu, then acts on where it was opened. */
	const run = (fn: (m: NonNullable<typeof menu>) => void) => () => {
		const m = menu;
		menu = null;
		if (m) fn(m);
	};

	// ---- the selected clip's details ----
	/** Native BPM, typed: a tempo sets it, an empty field clears it, anything else puts the field back. */
	function commitNative(el: HTMLInputElement) {
		if (!selected) return;
		const text = el.value.trim();
		const v = text === '' ? null : Number(text);
		if (v !== null && !(v >= 10 && v <= 999)) {
			el.value = selected.native ? String(selected.native) : '';
			return;
		}
		if (v !== (selected.native ?? null)) setClipNative(selected.id, v);
	}
	const bars = (q0: number, q1: number) => {
		const a = tl.measures.reduce((b, x) => (x.q <= q0 + 1e-9 ? x : b), tl.measures[0]);
		const len = q1 - q0;
		return `${Math.round((len / a.len) * 100) / 100} bar${Math.abs(len / a.len - 1) < 0.005 ? '' : 's'}`;
	};

	const gridValue = $derived(rec.grid.mode === 'adaptive' ? `a:${rec.grid.adaptive}` : `f:${rec.grid.fixed}`);
	function setGrid(v: string) {
		const [m, x] = v.split(':');
		if (m === 'a') rec.grid = { ...rec.grid, mode: 'adaptive', adaptive: x as typeof rec.grid.adaptive };
		else rec.grid = { ...rec.grid, mode: 'fixed', fixed: Number(x) };
	}

	const selected = $derived(rec.arrangement.clips.find((c) => c.id === rec.selected) ?? null);
	const audioLane = $derived(rec.arrangement.audio);
	const fmtPos = (q: number) => {
		const m = tl.measures.reduce((b, x) => (x.q <= q + 1e-9 ? x : b), tl.measures[0]);
		const beat = ((q - m.q) * m.time.den) / 4;
		return `${m.index + 1}.${Math.floor(beat + 1e-9) + 1}.${Math.floor(((beat % 1) + 1e-9) * 4) + 1}`;
	};
</script>

<div class="record-page">
	<header class="bar" role="toolbar" aria-label="Record">
		<div class="group" role="group" aria-label="Arrangement position">
			<span class="pos" title="Bar . beat . sixteenth">{fmtPos(at)}</span>
			<label title="Ride along with the sound while playing: the line stays put and the bars glide under it"><input type="checkbox" bind:checked={rec.follow} /> Follow</label>
			<label title="Bars of clicks before recording starts">
				<span class="mute">Count-in</span>
				<input class="count" type="number" min="0" max="8" aria-label="Count-in (bars)" bind:value={app.settings.countIn} onchange={saveSettings} />
			</label>
		</div>
		<div class="group" role="group" aria-label="Grid and zoom">
			<label>
				<span class="mute">Grid</span>
				<select aria-label="Grid" value={gridValue} onchange={(e) => setGrid(e.currentTarget.value)}>
					<optgroup label="Adaptive Grid">
						{#each ADAPTIVE as a (a.id)}<option value="a:{a.id}">{a.label}</option>{/each}
					</optgroup>
					<optgroup label="Fixed Grid">
						{#each FIXED as f (f.id)}<option value="f:{f.id}">{f.label}</option>{/each}
					</optgroup>
				</select>
			</label>
			<label title="Divide the grid in threes"><input type="checkbox" bind:checked={rec.grid.triplet} /> Triplet</label>
			<button aria-label="Zoom out" title="Zoom out (−, {mod}scroll, or drag up on the ruler)" onclick={() => zoom(0.8)}>−</button>
			<button aria-label="Zoom in" title="Zoom in (+, {mod}scroll, or drag down on the ruler)" onclick={() => zoom(1.25)}>+</button>
		</div>
		<div class="group" role="group" aria-label="Clip">
			<button disabled={!selected} title="Cut the selected clip in two at the playhead (S)" onclick={splitSelected}>Split</button>
			<button disabled={!selected} title="Copy the clip ({mod}C); Paste puts it at the playhead" onclick={copySelected}>Copy</button>
			<button disabled={!rec.copied} title="Paste the copied clip at the playhead, in the lane last clicked ({mod}V)" onclick={paste}>Paste</button>
			<button disabled={!selected} title="A copy right after it ({mod}D)" onclick={duplicateSelected}>Duplicate</button>
			<button disabled={!selected} title="Delete the clip (Delete; {mod}X cuts it to paste elsewhere); its take stays with the song" onclick={deleteSelected}>Delete</button>
			<button disabled={!rec.canUndo} title="Undo on the Record tab ({mod}Z)" onclick={undo}>Undo</button>
			<button disabled={!rec.canRedo} title="Redo on the Record tab ({mod}⇧Z)" onclick={redo}>Redo</button>
		</div>
		<div class="group" role="group" aria-label="To the score">
			<button class="plaque" disabled={!selected} title="Quantize the selected clip into the score (opens Render take on Notate). Double-click a clip does the same" onclick={() => writeToScore()}
				>Write to score…</button
			>
		</div>
		<div class="group" role="group" aria-label="Files">
			<input bind:this={midiInput} type="file" accept=".mid,.midi,.smf,.kar,audio/midi" hidden onchange={pickMidi} />
			<input bind:this={audioInput} type="file" accept="audio/*,.aif,.aiff,.wav,.mp3,.flac,.ogg" hidden onchange={pickAudio} />
			<button title="Put a MIDI file into the armed lane at the playhead (or drop one on a lane)" onclick={() => midiInput?.click()}>Import MIDI…</button>
			<button title="An audio file to play the parts against (or drop one on the timeline)" onclick={() => audioInput?.click()}>Audio file…</button>
		</div>
	</header>

	<div class="arr" style:--lane-h="{LANE_H}px" style:--ruler-h="{RULER_H}px">
		<div class="heads">
			<div class="head ruler-head mute">{tl.segments.length > 1 ? 'Tempo changes' : `${tl.segments[0].bpm} BPM`}</div>
			<div class="head audio-head">
				<strong>Audio</strong>
				{#if audioLane}
					<span class="name" title={audioLane.name}>{audioLane.name}</span>
					<div class="row">
						<button class="small" aria-pressed={audioLane.mute} title="Mute the audio" onclick={() => change((a) => a.audio && (a.audio.mute = !a.audio.mute))}>M</button>
						<Knob size="s" label="Level" value={audioLane.gainDb} bipolar toPos={(v) => (v + 24) / 36} fromPos={(q) => Math.round((q * 36 - 24) * 10) / 10} format={(v) => `${v > 0 ? '+' : ''}${v} dB`} reset={0} onchange={(gainDb) => change((a) => a.audio && (a.audio.gainDb = gainDb))} />
						<button class="small" title="Remove the audio file" aria-label="Remove the audio file" onclick={removeAudio}>×</button>
					</div>
				{:else}
					<span class="mute small">Drop an audio file</span>
				{/if}
			</div>
			{#each tracks as t (t.id)}
				{@const lane = laneOf(rec.arrangement, t.id)}
				<div class="head lane-head" style:--inst="var(--inst-{t.color + 1})">
					<div class="left">
						<div class="row">
							<span class="swatch"></span>
							<strong class="name" title={t.name}>{t.name}</strong>
						</div>
						<div class="row">
							<button class="small arm" aria-pressed={armedLane() === t.id} aria-label="Arm {t.name}" title="Record into {t.name} (and hear MIDI through it)" onclick={() => (rec.armed = t.id)}>●</button>
							<button class="small" aria-pressed={lane.mute} aria-label="Mute {t.name}" title="Mute this lane" onclick={() => setLane(t.id, { mute: !lane.mute })}>M</button>
						</div>
					</div>
					<Knob size="s" label="Offset" title="Plays (and writes to the score) this much later; negative is earlier. Undoes a steady latency" value={lane.offsetMs} bipolar toPos={(v) => (v + 200) / 400} fromPos={(q) => Math.round(q * 400 - 200)} format={(v) => `${v > 0 ? '+' : ''}${v} ms`} reset={0} onchange={(offsetMs) => setLane(t.id, { offsetMs })} />
				</div>
			{/each}
		</div>

		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="scroll"
			bind:this={scroller}
			bind:clientWidth={viewW}
			onscroll={() => (scrollLeft = scroller!.scrollLeft)}
			onwheel={wheel}
		>
			<div class="canvas" style:width="{Math.max(width, viewW)}px">
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div
					class="ruler"
					onpointerdown={rulerDown}
					onpointermove={rulerMove}
					onpointerup={rulerUp}
					onpointercancel={() => (rulerDrag = null)}
					title="Click to put the playhead here ({mod}: off the grid). Drag down to zoom in, up to zoom out, sideways to scroll"
				>
					{#each lines as l, i (i)}
						{#if l.kind === 'bar'}
							<span class="tick" style:left="{l.x}px"></span>
							{#if l.label}<span class="bar-num" style:left="{l.x + 3}px">{l.label}</span>{/if}
						{/if}
					{/each}
				</div>
				<svg class="grid" width={Math.max(width, viewW)} height={RULER_H + LANE_H * (tracks.length + 1)} aria-hidden="true">
					{#each lines as l, i (i)}
						<line class={l.kind} x1={l.x} x2={l.x} y1={RULER_H} y2={RULER_H + LANE_H * (tracks.length + 1)} />
					{/each}
				</svg>
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div
					class="lane audio-lane"
					class:over={over === 'audio'}
					onpointerdown={(e) => setPlayhead(e)}
					ondragover={(e) => {
						e.preventDefault();
						over = 'audio';
					}}
					ondragleave={() => (over = null)}
					ondrop={(e) => dropOnLane(e, armedLane())}
				>
					{#if audioLane && rec.audioSeconds}
						{@const x0 = audioQ(audioLane.offset) * px}
						{@const x1 = audioQ(audioLane.offset + rec.audioSeconds) * px}
						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<div class="clip audio" class:muted={audioLane.mute} style:left="{x0}px" style:width="{Math.max(4, x1 - x0)}px" onpointerdown={audioDown} onpointermove={audioMove} onpointerup={() => (audioDrag = null)} title="Drag to move the audio in time ({mod}: off the grid)">
							<span class="label">{audioLane.name}</span>
							<svg width={Math.max(4, x1 - x0)} height={LANE_H - 18} preserveAspectRatio="none" viewBox="0 0 {Math.max(4, x1 - x0)} {LANE_H - 18}">
								<path d={peaksPath(rec.audioPeaks, 0, 0, Math.max(4, x1 - x0), LANE_H - 18)} />
							</svg>
						</div>
					{/if}
				</div>
				<div class="lanes" bind:this={lanesEl}>
					{#each tracks as t (t.id)}
						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<div
							class="lane"
							class:over={over === t.id}
							style:--inst="var(--inst-{t.color + 1})"
							onpointerdown={(e) => setPlayhead(e, t.id)}
							oncontextmenu={(e) => openMenu(e, t.id, null)}
							ondragover={(e) => {
								e.preventDefault();
								over = t.id;
							}}
							ondragleave={() => (over = null)}
							ondrop={(e) => dropOnLane(e, t.id)}
							role="list"
							aria-label="{t.name} lane"
						>
							{#each rec.arrangement.clips.filter((c) => c.lane === t.id) as c (c.id)}
								{@const notes = (void rec.rev, notesOf(c))}
								{@const w = Math.max(6, (clipEnd(c) - c.at) * px)}
								{@const lo = Math.min(...notes.map((n) => n.pitch), 127)}
								{@const hi = Math.max(...notes.map((n) => n.pitch), 0)}
								<!-- svelte-ignore a11y_no_static_element_interactions -->
								<div
									class="clip"
									class:selected={rec.selected === c.id}
									class:muted={laneOf(rec.arrangement, t.id).mute}
									style:left="{c.at * px}px"
									style:width="{w}px"
									role="listitem"
									aria-label="Clip {clipName(c)}"
									onpointerdown={(e) => clipDown(e, c, tracks.indexOf(t))}
									onpointermove={clipMove}
									onpointerup={clipUp}
									ondblclick={() => writeToScore(c.id)}
									oncontextmenu={(e) => openMenu(e, t.id, c)}
									title="{clipName(c)}{c.stretch !== 1 ? ` · stretched ×${Math.round(c.stretch * 100) / 100}` : ''}. Drag to move ({mod}: off the grid; {isMac ? 'Option' : 'Alt'}: a copy); edges trim; the corner handles stretch. Right-click for more. Double-click to write it to the score"
								>
									<span class="label">{clipName(c)}{c.stretch !== 1 ? ` ×${Math.round(c.stretch * 100) / 100}` : ''}</span>
									<svg width={w} height={LANE_H - 18}>
										{#each notes as n, k (k)}
											<rect x={(n.q - c.at) * px} y={hi === lo ? (LANE_H - 18) / 2 : 2 + ((hi - n.pitch) / Math.max(1, hi - lo)) * (LANE_H - 24)} width={Math.max(1.5, n.len * px)} height="3" />
										{/each}
									</svg>
									{#if rec.selected === c.id}
										<span class="handle start" data-handle="stretch-start" title="Stretch from the start"></span>
										<span class="handle end" data-handle="stretch-end" title="Stretch from the end"></span>
									{/if}
								</div>
							{/each}
						</div>
					{/each}
				</div>
				<div class="playhead" style:left="{rec.playhead * px}px" aria-hidden="true"></div>
				<!-- Where the sound is. Red only while recording. -->
				{#if running}<div class="position" class:recording={!!rec.recording} style:left="{at * px}px" aria-hidden="true"></div>{/if}
			</div>
		</div>
	</div>

	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="overview"
		bind:this={overview}
		bind:clientWidth={ovW}
		onpointerdown={ovDown}
		onpointermove={ovMove}
		onpointerup={() => (ovDrag = null)}
		onpointercancel={() => (ovDrag = null)}
		title="The whole song. Drag the box to scroll, its edges to zoom; click beside it to go there"
	>
		{#each rec.arrangement.clips as c (c.id)}
			{@const lane = tracks.findIndex((t) => t.id === c.lane)}
			{#if lane >= 0}
				<span
					class="mini"
					style:left="{(c.at / totalQ) * ovW}px"
					style:width="{Math.max(2, ((clipEnd(c) - c.at) / totalQ) * ovW)}px"
					style:top="{2 + (lane / Math.max(1, tracks.length)) * 14}px"
					style:--inst="var(--inst-{tracks[lane].color + 1})"
				></span>
			{/if}
		{/each}
		{#if running}<span class="mini-pos" class:recording={!!rec.recording} style:left="{(at / totalQ) * ovW}px"></span>{/if}
		<div class="box" style:left="{box.left}px" style:width="{Math.max(8, box.width)}px">
			<span class="edge start" data-edge="start" title="Drag to zoom (the right edge stays)"></span>
			<span class="edge end" data-edge="end" title="Drag to zoom (the left edge stays)"></span>
		</div>
	</div>

	{#if selected}
		{@const take = (void rec.rev, takeOf(selected))}
		<div class="inspector" role="group" aria-label="Selected clip">
			<strong class="name" title={clipName(selected)}>{clipName(selected)}</strong>
			<span class="mute">from {fmtPos(selected.at)} · {bars(selected.at, clipEnd(selected))}</span>
			<label title="The tempo the notes were really played at. The clip stretches so each of those beats is one of the song's; empty plays the notes' beats as they are">
				<span>Native BPM</span>
				<input
					class="bpm"
					type="number"
					min="10"
					max="999"
					step="any"
					placeholder={take ? String(take.bpm) : ''}
					aria-label="Native BPM"
					value={selected.native ?? ''}
					onchange={(e) => commitNative(e.currentTarget)}
					onkeydown={(e) => {
						e.stopPropagation();
						if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
					}}
				/>
			</label>
			<span class="mute">
				{#if Math.abs(selected.stretch - 1) > 1e-6}
					{@const pct = Math.round(Math.abs(selected.stretch - 1) * 1000) / 10}
					×{Math.round((1 / selected.stretch) * 1000) / 1000} speed, {pct}% {selected.stretch > 1 ? 'longer' : 'shorter'}
				{:else}at its own beats{/if}
				{#if take}· the take's tempo {take.bpm} BPM{/if}
			</span>
		</div>
	{/if}

	<p class="mute hint">
		Drop MIDI files on a lane, an audio file anywhere. Drag clips to move them ({mod}: off the grid), {isMac ? 'Option' : 'Alt'}-drag to copy, drag
		their edges to trim, their corner handles to stretch. S splits at the playhead, {mod}C / {mod}X / {mod}V copy, cut and paste, {mod}D duplicates,
		Delete removes; right-click for all of these. Drag the ruler down or up to zoom.
	</p>

	{#if menu}
		{@const m = menu}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div class="menu-back" onpointerdown={() => (menu = null)} oncontextmenu={(e) => { e.preventDefault(); menu = null; }}></div>
		<div class="menu" role="menu" aria-label="Clip" style:left="{m.x}px" style:top="{m.y}px">
			{#if m.clip}
				<button role="menuitem" onclick={run(cutSelected)}><span>Cut</span><span class="keys">{mod}X</span></button>
				<button role="menuitem" onclick={run(copySelected)}><span>Copy</span><span class="keys">{mod}C</span></button>
			{/if}
			<button role="menuitem" disabled={!rec.copied} onclick={pasteHere}><span>Paste here</span><span class="keys">{mod}V</span></button>
			{#if m.clip}
				<button role="menuitem" onclick={run(duplicateSelected)}><span>Duplicate</span><span class="keys">{mod}D</span></button>
				<button role="menuitem" onclick={run((m) => splitAt(m.clip, m.q))}><span>Split here</span><span class="keys"></span></button>
				<button role="menuitem" onclick={run(deleteSelected)}><span>Delete</span><span class="keys">Delete</span></button>
				<button role="menuitem" onclick={run((m) => writeToScore(m.clip))}><span>Write to score…</span><span class="keys"></span></button>
			{/if}
		</div>
	{/if}

	{#if rec.importing}
		{@const job = rec.importing}
		{@const bar = tl.measures.reduce((b, x) => (x.q <= job.at + 1e-9 ? x : b), tl.measures[0]).index + 1}
		<div class="dialog-back">
			<div class="dialog" role="dialog" aria-modal="true" aria-label="MIDI file tempo">
				<h2>Use the tempo of {job.name}?</h2>
				<p>
					The file is at {job.fileBpm} BPM{job.file.tempos.length > 1 ? ` (with ${job.file.tempos.length - 1} tempo changes)` : ''}{job.file.meters.length
						? ` in ${job.file.meters.map((m) => `${m.num}/${m.den}`).filter((v, i, a) => a.indexOf(v) === i).join(', ')}`
						: ''}; the song is at {job.songBpm} BPM there.
				</p>
				<div class="choices">
					<button onclick={() => finishImport('everywhere')}>
						<strong>Yes, everywhere</strong>
						<span class="mute">The whole song takes the file's tempo; from bar {bar} on, its meter and tempo changes too. The notes keep their beats.</span>
					</button>
					<button onclick={() => finishImport('here')}>
						<strong>Yes, from bar {bar} on</strong>
						<span class="mute">The song takes the file's tempo and meter from the bar it's dropped on; before that it keeps its own.</span>
					</button>
					<button onclick={() => finishImport('no')}>
						<strong>No</strong>
						<span class="mute">The song keeps its tempo. The notes keep their beats and play at the song's tempo; the clip's Native BPM can change that later.</span>
					</button>
				</div>
				<div class="row end"><button onclick={() => finishImport(null)}>Cancel</button></div>
			</div>
		</div>
	{/if}
</div>

<style>
	.record-page {
		height: 100%;
		display: grid;
		grid-template-rows: auto minmax(0, 1fr) auto auto auto;
		gap: var(--space-2xs);
		padding: var(--space-2xs) var(--space-s);
		min-height: 0;
	}
	.bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-s);
	}
	.group {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-3xs);
	}
	label {
		display: inline-flex;
		align-items: center;
		gap: var(--space-3xs);
	}
	.pos {
		min-width: 5.5em;
		text-align: center;
		font-variant-numeric: tabular-nums;
	}
	.arr {
		display: grid;
		grid-template-columns: 13em minmax(0, 1fr);
		min-height: 0;
		overflow-y: auto;
		border: var(--hair) solid var(--border);
		border-radius: var(--radius-card);
		background: var(--surface);
	}
	.heads {
		border-right: var(--hair) solid var(--border);
	}
	.head {
		height: var(--lane-h);
		padding: var(--space-3xs) var(--space-2xs);
		border-bottom: var(--hair) solid var(--orn-line);
		display: grid;
		align-content: center;
		gap: 2px;
		overflow: hidden;
	}
	.ruler-head {
		height: var(--ruler-h);
		font-size: 0.85em;
	}
	.lane-head {
		border-left: 4px solid var(--inst);
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
	}
	.left {
		display: grid;
		gap: var(--space-3xs);
		min-width: 0;
	}
	.row {
		display: flex;
		align-items: center;
		gap: var(--space-3xs);
		min-width: 0;
	}
	.row.end {
		justify-content: flex-end;
	}
	.name {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.swatch {
		width: 0.8em;
		height: 0.8em;
		border-radius: 50%;
		background: var(--inst);
		flex: none;
	}
	.small {
		padding: 0 0.4em;
		min-width: 1.8em;
		font-size: 0.85em;
	}
	.arm[aria-pressed='true'] {
		color: var(--bad);
		border-color: var(--bad);
		background: transparent;
	}
	.scroll {
		overflow-x: auto;
		overflow-y: hidden;
		position: relative;
	}
	.canvas {
		position: relative;
		min-height: 100%;
	}
	.ruler {
		position: sticky;
		top: 0;
		height: var(--ruler-h);
		border-bottom: var(--hair) solid var(--border);
		background: var(--surface);
		cursor: zoom-in;
		z-index: 2;
	}
	.tick {
		position: absolute;
		bottom: 0;
		height: 40%;
		border-left: var(--hair) solid var(--text-mute);
	}
	.bar-num {
		position: absolute;
		top: 2px;
		font-size: 0.8em;
		color: var(--text-mute);
		font-variant-numeric: tabular-nums;
	}
	.grid {
		position: absolute;
		left: 0;
		top: 0;
		pointer-events: none;
	}
	.grid line {
		stroke-width: 1;
	}
	.grid .bar {
		stroke: color-mix(in srgb, var(--text) 30%, transparent);
	}
	.grid .beat {
		stroke: color-mix(in srgb, var(--text) 14%, transparent);
	}
	.grid .grid {
		stroke: color-mix(in srgb, var(--text) 7%, transparent);
	}
	.lane {
		position: relative;
		height: var(--lane-h);
		border-bottom: var(--hair) solid var(--orn-line);
	}
	.lane.over {
		background: color-mix(in srgb, var(--primary) 10%, transparent);
	}
	.clip {
		position: absolute;
		top: 3px;
		bottom: 3px;
		border-radius: var(--radius);
		background: color-mix(in srgb, var(--inst, var(--primary)) 22%, var(--surface));
		border: var(--hair) solid var(--inst, var(--primary));
		overflow: hidden;
		cursor: grab;
		touch-action: none;
	}
	.clip.audio {
		--inst: var(--text-mute);
	}
	.clip.selected {
		box-shadow: 0 0 0 2px var(--primary);
		z-index: 1;
	}
	.clip.selected .label {
		padding-left: 12px;
	}
	.clip.muted {
		opacity: 0.45;
	}
	.clip::before,
	.clip::after {
		content: '';
		position: absolute;
		top: 0;
		bottom: 0;
		width: 7px;
		cursor: ew-resize;
	}
	.clip::before {
		left: 0;
	}
	.clip::after {
		right: 0;
	}
	.label {
		display: block;
		padding: 0 4px;
		font-size: 0.75em;
		line-height: 14px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		color: var(--text);
	}
	.clip svg {
		display: block;
		pointer-events: none;
	}
	.clip rect {
		fill: var(--inst, var(--primary));
	}
	.clip path {
		fill: var(--text-mute);
	}
	.handle {
		position: absolute;
		top: 0;
		width: 9px;
		height: 9px;
		background: var(--primary);
		cursor: ew-resize;
		z-index: 2;
	}
	.handle.start {
		left: 0;
		border-bottom-right-radius: 4px;
	}
	.handle.end {
		right: 0;
		border-bottom-left-radius: 4px;
	}
	.playhead,
	.position {
		position: absolute;
		top: 0;
		bottom: 0;
		width: 0;
		pointer-events: none;
		z-index: 3;
	}
	.playhead {
		border-left: 2px dashed var(--primary);
	}
	/* Where the sound is: the text colour; red is kept for recording. */
	.position {
		border-left: 2px solid var(--heading);
	}
	.position.recording {
		border-left-color: var(--bad);
	}
	.count {
		width: calc(6ch * var(--ch-floor));
		text-align: center;
	}
	/* Write to score: the quiet emphasis of the top bar's Export, a framed plaque with a double hairline. */
	.plaque:not(:disabled) {
		border-color: var(--orn);
		box-shadow:
			inset 0 0 0 2px var(--surface),
			inset 0 0 0 3px var(--orn-line);
	}
	.overview {
		position: relative;
		height: 20px;
		margin-left: 13em;
		border: var(--hair) solid var(--border);
		border-radius: var(--radius);
		background: var(--surface);
		cursor: pointer;
		touch-action: none;
		overflow: hidden;
	}
	.mini {
		position: absolute;
		height: 3px;
		background: var(--inst);
		pointer-events: none;
	}
	.mini-pos {
		position: absolute;
		top: 0;
		bottom: 0;
		border-left: var(--hair) solid var(--heading);
		pointer-events: none;
	}
	.mini-pos.recording {
		border-left-color: var(--bad);
	}
	.box {
		position: absolute;
		top: 0;
		bottom: 0;
		border: var(--hair) solid var(--primary);
		background: color-mix(in srgb, var(--primary) 12%, transparent);
		cursor: grab;
	}
	.edge {
		position: absolute;
		top: 0;
		bottom: 0;
		width: 7px;
		cursor: ew-resize;
	}
	.edge.start {
		left: -3px;
	}
	.edge.end {
		right: -3px;
	}
	.inspector {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2xs) var(--space-s);
		padding: var(--space-3xs) var(--space-2xs);
		border: var(--hair) solid var(--border);
		border-radius: var(--radius-card);
		background: var(--surface);
	}
	.inspector .name {
		max-width: 20em;
	}
	.bpm {
		width: calc(7ch * var(--ch-floor));
	}
	.menu-back {
		position: fixed;
		inset: 0;
		z-index: 40;
	}
	.menu {
		position: fixed;
		z-index: 41;
		display: grid;
		gap: 2px;
		min-width: 13em;
		padding: var(--space-3xs);
		background: var(--surface);
		border: var(--hair) solid var(--orn-line);
		border-radius: var(--radius-card);
		box-shadow: 0 var(--space-3xs) var(--space-xs) var(--field-shadow);
	}
	.menu button {
		display: flex;
		justify-content: space-between;
		gap: var(--space-s);
		border-color: transparent;
		background: transparent;
		text-align: left;
	}
	.menu button:hover:not(:disabled) {
		background: var(--button-hover);
	}
	.keys {
		color: var(--text-mute);
		font-size: 0.85em;
	}
	.hint {
		margin: 0;
		font-size: 0.85em;
	}
	.dialog-back {
		position: fixed;
		inset: 0;
		display: grid;
		place-items: center;
		background: color-mix(in srgb, var(--bg) 60%, transparent);
		z-index: 50;
	}
	.dialog {
		max-width: 34em;
		display: grid;
		gap: var(--space-2xs);
		padding: var(--space-s);
		background: var(--surface);
		border: var(--hair) solid var(--border);
		border-radius: var(--radius-card);
		box-shadow: 0 0.6rem 2rem color-mix(in srgb, var(--text) 25%, transparent);
	}
	.dialog h2,
	.dialog p {
		margin: 0;
	}
	.choices {
		display: grid;
		gap: var(--space-3xs);
	}
	.choices button {
		display: grid;
		gap: 2px;
		text-align: left;
		white-space: normal;
		padding: var(--space-2xs);
	}
</style>
