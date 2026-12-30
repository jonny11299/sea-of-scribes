<script lang="ts">
	/**
	 * The Record tab (IDEAS 6): an arrangement view after Ableton's. Time runs left to right in bars; a lane per
	 * instrument holds clips of takes (recorded here or dropped in as MIDI files), and an audio lane holds a file to
	 * play along with. Clips move, cut, duplicate, trim and stretch; a clip goes into the score through the Render
	 * panel (Write to score). The score's transport is separate: this tab plays the arrangement.
	 */
	import { onMount } from 'svelte';
	import { app, editor, isMac } from '../state.svelte';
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
		duplicateSelected,
		deleteSelected,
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
	import { laneOf, clipEnd, trimStart, trimEnd, stretchStart, stretchEnd, type Clip } from '../../engine/arrangement';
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

	// ---- follow the sound ----
	$effect(() => {
		const x = rec.position * px;
		if (!rec.playing || !rec.follow || !scroller) return;
		if (x < scroller.scrollLeft || x > scroller.scrollLeft + viewW * 0.85) scroller.scrollLeft = Math.max(0, x - viewW * 0.1);
	});

	// ---- dragging clips ----
	type Drag = { id: string; kind: 'move' | 'trim-start' | 'trim-end' | 'stretch-start' | 'stretch-end'; q0: number; orig: Clip; lane0: number };
	let drag: Drag | null = null;
	let lanesEl = $state<HTMLDivElement>();
	const EDGE = 7;

	function clipDown(e: PointerEvent, c: Clip, lane: number) {
		if (e.button !== 0) return;
		e.stopPropagation();
		rec.selected = c.id;
		const el = e.currentTarget as HTMLElement;
		const r = el.getBoundingClientRect();
		const x = e.clientX - r.left;
		const handle = (e.target as HTMLElement).dataset.handle;
		const kind: Drag['kind'] = handle === 'stretch-start' || handle === 'stretch-end' ? handle : x < EDGE ? 'trim-start' : x > r.width - EDGE ? 'trim-end' : 'move';
		drag = { id: c.id, kind, q0: qAt(e.clientX), orig: { ...c }, lane0: lane };
		beginDrag();
		el.setPointerCapture(e.pointerId);
	}
	function clipMove(e: PointerEvent) {
		if (!drag) return;
		const d = drag;
		const free = e.altKey; // Alt: off the grid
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
		if (!e.altKey && q >= 0) q = snap(q);
		// Before the song's start (its first bars cut off), at the opening tempo.
		const offset = q >= 0 ? qToSec(tl, q) : (q * 60) / tl.segments[0].bpm;
		dragTo((x) => x.audio && (x.audio.offset = Math.max(-rec.audioSeconds, offset)));
	}

	/** Seconds on the song's timeline → quarters (linear before the start). */
	const audioQ = (sec: number) => (sec >= 0 ? secToQ(tl, sec) : (sec * tl.segments[0].bpm) / 60);

	// ---- the playhead ----
	function setPlayhead(e: PointerEvent) {
		if (e.button !== 0) return;
		rec.playhead = e.altKey ? Math.max(0, qAt(e.clientX)) : snap(qAt(e.clientX));
		if (!rec.playing) rec.position = rec.playhead;
		rec.selected = null;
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
		if (!(e.ctrlKey || e.metaKey)) return;
		e.preventDefault();
		const q = qAt(e.clientX);
		const off = e.clientX - scroller!.getBoundingClientRect().left;
		zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15);
		requestAnimationFrame(() => scroller && (scroller.scrollLeft = q * rec.pxPerQ - off));
	}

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
			<span class="mute">The transport above plays and records this tab.</span>
			<span class="pos" title="Bar . beat . sixteenth">{fmtPos(rec.playing ? rec.position : rec.playhead)}</span>
			<label title="Scroll along with the sound while playing"><input type="checkbox" bind:checked={rec.follow} /> Follow</label>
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
			<button aria-label="Zoom out" title="Zoom out (−, or {mod}scroll)" onclick={() => zoom(0.8)}>−</button>
			<button aria-label="Zoom in" title="Zoom in (+, or {mod}scroll)" onclick={() => zoom(1.25)}>+</button>
		</div>
		<div class="group" role="group" aria-label="Clip">
			<button disabled={!selected} title="Cut the selected clip at the playhead (S)" onclick={splitSelected}>Split</button>
			<button disabled={!selected} title="A copy right after it ({mod}D)" onclick={duplicateSelected}>Duplicate</button>
			<button disabled={!selected} title="Delete the clip (Delete); its take stays with the song" onclick={deleteSelected}>Delete</button>
			<button disabled={!selected} title="Quantize this clip into the score (opens the Render panel)" onclick={() => writeToScore()}>Write to score…</button>
			<button disabled={!rec.canUndo} title="Undo on the Record tab ({mod}Z)" onclick={undo}>Undo</button>
			<button disabled={!rec.canRedo} title="Redo on the Record tab ({mod}⇧Z)" onclick={redo}>Redo</button>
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
				<div class="ruler" onpointerdown={setPlayhead} title="Click to put the playhead here (Alt: off the grid)">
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
					onpointerdown={setPlayhead}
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
						<div class="clip audio" class:muted={audioLane.mute} style:left="{x0}px" style:width="{Math.max(4, x1 - x0)}px" onpointerdown={audioDown} onpointermove={audioMove} onpointerup={() => (audioDrag = null)} title="Drag to move the audio in time (Alt: off the grid)">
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
							onpointerdown={setPlayhead}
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
									title="{clipName(c)}{c.stretch !== 1 ? ` · stretched ×${Math.round(c.stretch * 100) / 100}` : ''}. Drag to move (Alt: off the grid); edges trim; the corner handles stretch. Double-click to write it to the score"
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
				{#if rec.playing}<div class="position" style:left="{rec.position * px}px" aria-hidden="true"></div>{/if}
			</div>
		</div>
	</div>
	<p class="mute hint">
		Drop MIDI files on a lane, an audio file anywhere. Drag clips to move them (Alt: off the grid), their edges to trim, their corner handles to
		stretch. S splits at the playhead, {mod}D duplicates, Delete removes. Write to score quantizes a clip into the notation.
	</p>

	{#if rec.importing}
		{@const job = rec.importing}
		<div class="dialog-back">
			<div class="dialog" role="dialog" aria-modal="true" aria-label="MIDI file tempo">
				<h2>{job.name} has its own tempo</h2>
				<p>
					The file is at {job.fileBpm} BPM{job.file.tempos.length > 1 ? ` (with ${job.file.tempos.length - 1} tempo changes)` : ''}{job.file.meters.length
						? ` in ${job.file.meters.map((m) => `${m.num}/${m.den}`).filter((v, i, a) => a.indexOf(v) === i).join(', ')}`
						: ''}; the song is at {job.songBpm} BPM there.
				</p>
				<div class="choices">
					<button onclick={() => finishImport('file')}>
						<strong>Use the file's tempo and meter</strong>
						<span class="mute">The song takes them on from the bar it's dropped on. The notes keep their beats and their timing.</span>
					</button>
					<button onclick={() => finishImport('song')}>
						<strong>Fit it to the song</strong>
						<span class="mute">The notes keep their beats and play at the song's tempo.</span>
					</button>
					<button onclick={() => finishImport('exact')}>
						<strong>Keep its timing exact</strong>
						<span class="mute">The notes keep their time in seconds, wherever that falls in the song's bars, as a recording would.</span>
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
		grid-template-rows: auto minmax(0, 1fr) auto;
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
		cursor: text;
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
	.position {
		border-left: 2px solid var(--bad);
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
