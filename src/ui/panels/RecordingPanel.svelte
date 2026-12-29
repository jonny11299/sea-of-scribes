<script lang="ts">
	import { app, saveSettings } from '../state.svelte';
	import { GRIDS, type GridId } from '../../engine/quantize';

	function toggleGrid(id: GridId) {
		const g = app.settings.defaultGrids;
		app.settings.defaultGrids = g.includes(id) ? g.filter((x) => x !== id) : [...g, id];
		saveSettings();
	}
</script>

<section class="panel">
	<h2>Recording</h2>

	<fieldset>
		<legend>Default render grid</legend>
		<div class="grids">
			{#each GRIDS as g (g.id)}
				<label><input type="checkbox" checked={app.settings.defaultGrids.includes(g.id)} onchange={() => toggleGrid(g.id)} /> {g.label}</label>
			{/each}
		</div>
	</fieldset>

	<label class="row">
		<span>Count-in (measures)</span>
		<input type="number" min="0" max="8" bind:value={app.settings.countIn} onchange={saveSettings} />
	</label>
	<label class="row">
		<span>Metronome</span>
		<input type="checkbox" bind:checked={app.settings.metronome} onchange={saveSettings} />
	</label>
	<label class="row">
		<span>Volume</span>
		<input type="range" min="0" max="1" step="0.05" bind:value={app.settings.metronomeVolume} onchange={saveSettings} />
	</label>
	<label class="row">
		<span>Accent on group starts</span>
		<input type="checkbox" bind:checked={app.settings.accentGroups} onchange={saveSettings} />
	</label>
	<label class="row">
		<span>Chord window (ms)</span>
		<input type="number" min="0" max="200" bind:value={app.settings.chordWindowMs} onchange={saveSettings} />
	</label>
	<label class="row" title="Synth Mode: a same-string note within this time, at the last strum's velocity, counts as a hammer-on or pull-off">
		<span>Legato window (ms)</span>
		<input type="number" min="0" max="2000" bind:value={app.settings.legatoWindowMs} onchange={saveSettings} />
	</label>
	<label class="row">
		<span>Commit mode</span>
		<select bind:value={app.settings.commitMode} onchange={saveSettings}>
			<option value="overwrite">Overwrite from the cursor</option>
			<option value="merge">Insert at the cursor</option>
		</select>
	</label>
	<p class="mute">Recording starts at the selected measure, after the count-in. The score updates when you stop.</p>
</section>

<style>
	.panel {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-2xs);
	}
	fieldset {
		border: var(--hair) solid var(--border);
		padding: var(--space-2xs);
		margin: 0;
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
	select {
		min-width: 0;
	}
	p {
		margin: 0;
	}
</style>
