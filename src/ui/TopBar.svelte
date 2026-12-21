<script lang="ts">
	import { app, editor, type WindowTab } from './state.svelte';
	import * as actions from './actions';
	import { groupingToString, timeToString } from '../engine/meter';

	const tabs: { id: WindowTab; label: string }[] = [
		{ id: 'notate', label: 'Notate' },
		{ id: 'tab', label: 'Tab' },
		{ id: 'synth', label: 'Synth Engine' },
		{ id: 'settings', label: 'Settings' }
	];

	// Values at the selected measure.
	const at = $derived.by(() => {
		void app.rev;
		const ed = editor();
		const [m] = ed.selectedMeasures();
		const r = ed.resolved()[Math.min(m, ed.track.measures.length - 1)];
		return { measure: m, bpm: r?.bpm ?? 120, time: r ? timeToString(r.time) : '4/4', group: r ? groupingToString(r.group) : '' };
	});

	let bpmText = $state('');
	$effect(() => {
		bpmText = String(at.bpm);
	});

	function commitBpm() {
		const v = Number(bpmText);
		if (v && v !== at.bpm) editor().tempo(v);
		else bpmText = String(at.bpm);
	}
</script>

<div class="bar">
	<nav class="tabs" aria-label="Windows">
		{#each tabs as t (t.id)}
			<button class="tab styled" class:active={app.tab === t.id} onclick={() => (app.tab = t.id)}>{t.label}</button>
		{/each}
	</nav>

	<div class="transport" aria-label="Transport">
		<label class="field" title="Tempo from the selected measure on">
			<span class="mute">BPM</span>
			<input
				type="number"
				min="10"
				max="999"
				bind:value={bpmText}
				onchange={commitBpm}
				onkeydown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
			/>
		</label>
		<button class="meter" title="Meter and grouping from the selected measure (T)" onclick={() => (app.box = { kind: 'meter', initial: '' })}>
			<span class="sig">{at.time}</span>
			<span class="mute">{at.group}</span>
		</button>
		<button
			class="rec"
			class:armed={app.recording}
			aria-pressed={!!app.recording}
			title="Record from the selected measure"
			onclick={actions.toggleRecord}
		>
			● {app.recording === 'count-in' ? 'Count-in' : app.recording ? 'Recording' : 'Record'}
		</button>
		<button aria-pressed={app.playing} title="Play from the selected note / stop (Space)" onclick={actions.togglePlay} disabled={!app.playerReady && !app.recording}>
			▶ Play
		</button>
		<button title="Stop" onclick={actions.stop}>■ Stop</button>
		<label class="field" title="Metronome">
			<input type="checkbox" bind:checked={app.settings.metronome} />
			<span>Click</span>
		</label>
	</div>

	<div class="file">
		<span class="name styled" title={app.project.dir ?? 'Not saved yet'}>
			{app.project.name}{editor().dirty && app.rev >= 0 ? ' •' : ''}
		</span>
		<button onclick={actions.openProject}>Open</button>
		<button onclick={() => actions.saveProject()}>Save</button>
		<button onclick={actions.exportGuitarPro} title="Export Guitar Pro 7 (.gp)">Export .gp</button>
	</div>
</div>

<style>
	.bar {
		display: flex;
		align-items: center;
		gap: var(--space-s);
		padding: var(--space-2xs) var(--space-s-l);
		background: var(--surface);
		border-bottom: var(--line) solid var(--border);
		flex-wrap: wrap;
	}
	.tabs {
		display: flex;
		gap: var(--space-3xs);
	}
	.tab {
		font-size: calc(var(--step-0) * var(--font-scale));
		border-color: transparent;
		background: transparent;
	}
	.tab.active {
		border-color: var(--primary);
		color: var(--heading);
	}
	.transport {
		display: flex;
		align-items: center;
		gap: var(--space-3xs);
		margin-inline: auto;
		padding: var(--space-3xs);
		border: var(--line) solid var(--border);
		background: var(--bg);
	}
	.field {
		display: flex;
		align-items: center;
		gap: var(--space-3xs);
		padding-inline: var(--space-3xs);
	}
	.field input[type='number'] {
		width: 7ch;
		text-align: center;
		padding-inline: var(--space-3xs);
		/* No spinner arrows: they covered the last digit. */
		appearance: textfield;
	}
	.meter {
		display: flex;
		gap: var(--space-2xs);
		align-items: baseline;
	}
	.sig {
		font-weight: bold;
	}
	.rec {
		color: var(--bad);
	}
	.rec.armed {
		background: var(--bad);
		border-color: var(--bad);
		color: var(--bg);
	}
	.file {
		display: flex;
		align-items: center;
		gap: var(--space-3xs);
	}
	.name {
		font-size: calc(var(--step-0) * var(--font-scale));
		margin-right: var(--space-2xs);
	}
</style>
