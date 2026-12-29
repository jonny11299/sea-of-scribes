<script lang="ts">
	import { app, editor, setPreview, say } from '../state.svelte';
	import { GRIDS, renderTake, tupletSpans, type GridId, type RenderResult } from '../../engine/quantize';
	import { takeMeters } from '../recorder';
	import type { Take } from '../../engine/take';

	const r = app.render!;
	const take = $state.snapshot(r.take) as Take;
	let grids = $state<GridId[]>([...app.settings.defaultGrids]);
	let legato = $state(app.settings.legato);
	let mode = $state<'overwrite' | 'merge'>(r.replaceTake ? 'overwrite' : app.settings.commitMode);
	let result: RenderResult | null = null;
	let info = $state('');
	const written = tupletSpans(editor().track, editor().layout(), r.start);
	let snap = $state(false);

	function toggle(id: GridId) {
		grids = grids.includes(id) ? grids.filter((g) => g !== id) : [...grids, id];
	}

	// Live preview: render into a copy of the score and show it in place.
	$effect(() => {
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
			if (mode === 'merge') ms.splice(r.start, 0, ...result.measures.map((events, i) => ({ id: `p${i}`, events })));
			else
				result.measures.forEach((events, i) => {
					while (ms.length <= r.start + i) ms.push({ id: `p${ms.length}`, events: [] });
					ms[r.start + i].events = events;
				});
			setPreview(copy);
			const tuplets = result.windows.filter((w) => w.grid.perQuarter % 2 === 1 || w.grid.perQuarter === 6 || w.grid.perQuarter === 12).length;
			info = `${take.notes.length} notes → ${result.measures.length} measures${tuplets ? `, ${tuplets} tuplet beats` : ''}${result.warnings.length ? ` · ${result.warnings.join('; ')}` : ''}`;
		} catch (e) {
			info = `Can't render: ${e instanceof Error ? e.message : e}`;
		}
	});

	function commit() {
		if (!result) return;
		setPreview(null);
		const ok = editor().commitRender(result, r.start, mode, r.replaceTake);
		if (ok) {
			app.settings.legato = legato;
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
	<p class="mute">Take {take.id} · {take.bpm} BPM · to measure {r.start + 1}{r.replaceTake ? ' (re-render)' : ''}</p>

	<fieldset>
		<legend>Grid (combine for mixed passages)</legend>
		<div class="grids">
			{#each GRIDS as g (g.id)}
				<label><input type="checkbox" checked={grids.includes(g.id)} onchange={() => toggle(g.id)} /> {g.label}</label>
			{/each}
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
	</fieldset>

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
