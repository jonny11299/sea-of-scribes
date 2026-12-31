<script lang="ts">
	import { app, editor, setPreview, say, saveSettings, takes } from '../state.svelte';
	import { GRIDS, renderTake, tupletSpans, type GridId, type RenderResult } from '../../engine/quantize';
	import { takeMeters } from '../recorder';
	import { shiftTake, type Take } from '../../engine/take';
	import Knob from '../synth/Knob.svelte';
	import VelocityPanel from './VelocityPanel.svelte';

	const r = app.render!;
	const original = $state.snapshot(r.take) as Take;
	// The grids, note lengths and commit mode of the last first render are this one's defaults.
	let grids = $state<GridId[]>([...app.settings.defaultGrids]);
	let legato = $state(app.settings.legato);
	let mode = $state<'overwrite' | 'merge'>(r.replaceTake ? 'overwrite' : app.settings.commitMode);
	let result: RenderResult | null = null;
	let info = $state('');
	let snap = $state(false);

	/**
	 * Offset: −1 to +1 measure (of the measure the render starts at), continuous. Moves every note of the take; the
	 * render follows the first note into the measure it lands in, so the measures before it are left alone.
	 */
	let offset = $state(0);
	const resolved = editor().resolved();
	const barLen = (i: number) => {
		const m = resolved[Math.max(0, Math.min(i, resolved.length - 1))];
		return m ? (m.time.num / m.time.den) * 4 : 4;
	};
	const unit = barLen(r.start);
	const shifted = $derived(
		shiftTake(original, offset * unit, (k) => {
			const m = resolved[r.start - k];
			return m ? { time: m.time, group: m.group } : null;
		})
	);
	const start = $derived(r.start + shifted.shift);
	const written = $derived(tupletSpans(editor().track, editor().layout(), start));
	const sixteenths = (v: number) => v * unit * 4;
	const fmtOffset = (v: number) => {
		const s = sixteenths(v);
		const sign = (x: number) => (x > 0 ? '+' : '');
		return `${sign(v)}${v.toFixed(2)} bar (${sign(s)}${(Math.round(s * 10) / 10).toFixed(1)}/16)`;
	};
	/** One sixteenth earlier or later, from where it is. */
	const nudge = (by: number) => (offset = Math.max(-1, Math.min(1, offset + by / (unit * 4))));

	function toggle(id: GridId) {
		grids = grids.includes(id) ? grids.filter((g) => g !== id) : [...grids, id];
	}

	// Live preview: render into a copy of the score and show it in place.
	$effect(() => {
		const take = shifted.take;
		const at = start;
		const opts = {
			grids: $state.snapshot(grids) as GridId[],
			legato,
			tuplets: snap && mode === 'overwrite' ? written : [],
			chordWindowMs: app.settings.chordWindowMs,
			velocity: $state.snapshot(app.settings.velocity)
		};
		const ed = editor();
		try {
			result = renderTake(take, takeMeters(take), opts);
			const copy = structuredClone(ed.score);
			const ms = copy.tracks[ed.part].measures; // the part being recorded into
			if (r.replaceTake) {
				for (const m of ms) m.events = m.events.map((e) => (e.kind === 'note' && e.take === r.replaceTake ? { kind: 'rest', id: e.id, dur: e.dur } : e));
			}
			if (mode === 'merge') ms.splice(at, 0, ...result.measures.map((events, i) => ({ id: `p${i}`, events })));
			else
				result.measures.forEach((events, i) => {
					while (ms.length <= at + i) ms.push({ id: `p${ms.length}`, events: [] });
					ms[at + i].events = events;
				});
			setPreview(copy);
			const tuplets = result.windows.filter((w) => w.grid.perQuarter % 2 === 1 || w.grid.perQuarter === 6 || w.grid.perQuarter === 12).length;
			info = `${take.notes.length} notes → ${result.measures.length} measures from measure ${at + 1}${tuplets ? `, ${tuplets} tuplet beats` : ''}${
				shifted.dropped ? `, ${shifted.dropped} before the song's start left out` : ''
			}${result.warnings.length ? ` · ${result.warnings.join('; ')}` : ''}`;
		} catch (e) {
			info = `Can't render: ${e instanceof Error ? e.message : e}`;
		}
	});

	function commit() {
		if (!result) return;
		let take = shifted.take;
		// An offset take is a take of its own (so Re-render brings back what was committed), kept with the song.
		if (offset) {
			let id = `${original.id}-o${Math.round(offset * 1000)}`;
			while (takes.has(id) && takes.get(id)!.take !== take) id += 'b';
			take = { ...take, id };
			takes.set(id, { take, saved: false });
			result = renderTake(take, takeMeters(take), {
				grids: $state.snapshot(grids) as GridId[],
				legato,
				tuplets: snap && mode === 'overwrite' ? written : [],
				chordWindowMs: app.settings.chordWindowMs,
				velocity: $state.snapshot(app.settings.velocity)
			});
		}
		setPreview(null);
		const ok = editor().commitRender(result, start, mode, r.replaceTake);
		if (ok) {
			app.settings.legato = legato;
			// A first render's choices are the next one's defaults; a re-render is a one-off fix and changes nothing.
			if (!r.replaceTake) {
				app.settings.defaultGrids = $state.snapshot(grids) as GridId[];
				app.settings.commitMode = mode;
			}
			saveSettings();
			app.render = null;
			say(`Committed take ${take.id}`);
		}
	}

	function cancel() {
		setPreview(null);
		app.render = null;
		say('Render cancelled; the take is kept with the project');
	}
</script>

<section class="panel">
	<h2>Render take</h2>
	<p class="mute">Take {original.name ?? original.id} · {original.bpm} BPM · to measure {start + 1}{r.replaceTake ? ' (re-render)' : ''}</p>

	<fieldset>
		<legend>Grid (combine for mixed passages)</legend>
		<div class="grids">
			{#each GRIDS as g (g.id)}
				<label><input type="checkbox" checked={grids.includes(g.id)} onchange={() => toggle(g.id)} /> {g.label}</label>
			{/each}
		</div>
	</fieldset>

	<fieldset>
		<legend>Offset</legend>
		<div class="offset">
			<Knob
				label="Offset"
				title="Moves every note from one measure earlier to one measure later; the score follows as you turn it. Shift for fine, double-click for 0"
				value={offset}
				bipolar
				toPos={(v) => (v + 1) / 2}
				fromPos={(p) => Math.round((p * 2 - 1) * 1000) / 1000}
				format={fmtOffset}
				reset={0}
				onchange={(v) => (offset = v)}
			/>
			<div class="nudge">
				<button title="Every note a sixteenth earlier" disabled={offset <= -1} onclick={() => nudge(-1)}>− 1/16</button>
				<button title="Every note a sixteenth later" disabled={offset >= 1} onclick={() => nudge(1)}>+ 1/16</button>
				<button title="No offset" disabled={!offset} onclick={() => (offset = 0)}>0</button>
			</div>
		</div>
	</fieldset>

	<fieldset>
		<legend>Note lengths</legend>
		<label><input type="radio" bind:group={legato} value={false} /> Keep played note-offs</label>
		<label><input type="radio" bind:group={legato} value={true} /> Extend to the next note (legato)</label>
	</fieldset>

	<fieldset>
		<legend>Bar structure</legend>
		<label class:mute={!written.length || mode === 'merge'} title={written.length ? 'Notes played inside a tuplet of the target measures keep that tuplet' : 'The target measures have no tuplets'}>
			<input type="checkbox" bind:checked={snap} disabled={!written.length || mode === 'merge'} /> Snap to tuplets already written
		</label>
		<label class="row" title="Notes struck within this time are one chord">
			<span>Chord window (ms)</span>
			<input type="number" min="0" max="200" bind:value={app.settings.chordWindowMs} onchange={saveSettings} />
		</label>
	</fieldset>

	<VelocityPanel />

	<label class="row">
		<span>Commit</span>
		<select bind:value={mode} disabled={!!r.replaceTake}>
			<option value="overwrite">Overwrite measures</option>
			<option value="merge">Insert measures</option>
		</select>
	</label>

	<p>{info}</p>
	<div class="buttons">
		<button onclick={cancel}>Cancel</button>
		<button class="on" onclick={commit}>Commit</button>
	</div>
</section>

<style>
	.panel {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-2xs);
	}
	fieldset {
		border: var(--hair) solid var(--border);
		display: grid;
		gap: var(--space-3xs);
		margin: 0;
		padding: var(--space-2xs);
	}
	.grids {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-3xs);
	}
	.row {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: var(--space-2xs);
	}
	.row input[type='number'] {
		width: calc(8ch * var(--ch-floor));
		flex: none;
	}
	.offset {
		display: flex;
		align-items: center;
		gap: var(--space-s);
	}
	.nudge {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3xs);
	}
	.buttons {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-2xs);
	}
	p {
		margin: 0;
	}
</style>
