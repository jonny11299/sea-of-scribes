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
	/* Ornaments (design/VISUAL.md §0): a double hairline rule along the bottom, fading at both ends. Static only;
	   nothing here repaints while editing or playing. */
	.bar {
		position: relative;
		display: flex;
		align-items: center;
		gap: var(--space-s);
		padding: var(--space-2xs) var(--space-s-l) calc(var(--space-2xs) + 0.75rem);
		background:
			linear-gradient(90deg, transparent, var(--orn) 12%, var(--orn) 88%, transparent) bottom 0 left 0 / 100% var(--hair) no-repeat,
			linear-gradient(90deg, transparent, var(--orn-line) 18%, var(--orn-line) 82%, transparent) bottom 4px left 0 / 100% var(--hair) no-repeat,
			var(--surface);
		flex-wrap: wrap;
	}
	.tabs {
		display: flex;
		gap: var(--space-3xs);
	}
	/* Window tabs: no boxes. Muted text, and a swash with a flower under the open one. */
	.tab {
		position: relative;
		font-size: calc(var(--step-0) * var(--font-scale));
		border-color: transparent;
		background: transparent;
		padding-bottom: 0.55em;
		color: var(--text-mute);
	}
	.tab:hover {
		background: transparent;
		color: var(--heading);
	}
	.tab.active {
		color: var(--heading);
	}
	.tab.active::after {
		content: '';
		position: absolute;
		left: 8%;
		right: 8%;
		bottom: 0;
		height: 0.55em;
		background: var(--orn);
		mask: url('../assets/art/swash.svg') center / 100% 100% no-repeat;
	}
	.tab:focus-visible {
		outline: var(--hair) solid var(--orn);
	}
	/* Transport as a cartouche: a hairline frame with an inner hairline, and a curling scroll at each end. */
	.transport {
		position: relative;
		display: flex;
		align-items: center;
		margin-inline: auto;
		padding: var(--space-3xs) 0.5em;
		border: var(--hair) solid var(--orn-line);
		border-radius: 999px;
		background: var(--bg);
		box-shadow:
			inset 0 0 0 3px var(--bg),
			inset 0 0 0 4px color-mix(in srgb, var(--orn) 22%, transparent);
	}
	.transport::before,
	.transport::after {
		content: '';
		position: absolute;
		top: 50%;
		width: 14px;
		height: 34px;
		translate: 0 -50%;
		background: var(--orn);
		pointer-events: none;
	}
	.transport::before {
		left: -15px;
		mask: url('../assets/art/cap-l.svg') center / contain no-repeat;
	}
	.transport::after {
		right: -15px;
		mask: url('../assets/art/cap-r.svg') center / contain no-repeat;
	}
	/* Flat inside the frame until hovered. */
	.transport button {
		padding-inline: 0.55em;
		border-color: transparent;
		background: transparent;
		border-radius: 999px;
	}
	.transport button:hover {
		background: var(--button-hover);
	}
	.transport button[aria-pressed='true'] {
		background: var(--primary);
		color: var(--bg);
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
		border: 0;
		border-bottom: var(--hair) solid var(--orn-line);
		border-radius: 0;
		background: transparent;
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
		font-weight: bold;
	}
	/* Recording stays red even though it is also a pressed button. */
	.transport .rec.armed[aria-pressed] {
		background: var(--bad);
		border-color: var(--bad);
		color: var(--bg);
	}
	.file {
		display: flex;
		align-items: center;
		gap: var(--space-3xs);
	}
	.file button {
		border: var(--hair) solid var(--orn-line);
		border-radius: 4px;
	}
	/* The main file action gets a framed plaque: a double hairline. */
	.file button:last-child {
		border-color: var(--orn);
		box-shadow:
			inset 0 0 0 2px var(--surface),
			inset 0 0 0 3px var(--orn-line);
	}
	/* The song's name between two sprigs. */
	.name {
		display: inline-flex;
		align-items: center;
		gap: 0.35em;
		font-size: calc(var(--step-0) * var(--font-scale));
		margin-right: var(--space-2xs);
		color: var(--heading);
	}
	.name::before,
	.name::after {
		content: '';
		width: 1.5em;
		height: 0.75em;
		background: var(--orn);
		mask: url('../assets/art/sprig.svg') center / contain no-repeat;
	}
	.name::before {
		scale: -1 1;
	}
</style>
