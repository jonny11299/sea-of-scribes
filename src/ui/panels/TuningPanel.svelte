<script lang="ts">
	import { app, editor, saveSettings } from '../state.svelte';
	import { PRESETS, validateStrings, type TuningDef } from '../../engine/tunings';

	let custom = $state(['E2', 'A2', 'D3', 'G3', 'B3', 'E4']);
	let customName = $state('');
	let customKind = $state<'guitar' | 'bass'>('guitar');
	let error = $state('');

	const currentId = $derived.by(() => {
		void app.rev;
		return editor().tuning.id;
	});

	const groups = $derived([
		{ name: 'Guitar', items: PRESETS.filter((p) => p.group === 'Guitar') },
		{ name: '6-string bass', items: PRESETS.filter((p) => p.group === '6-string bass') },
		{ name: 'Custom', items: app.settings.customTunings }
	]);

	function pick(t: TuningDef) {
		if (t.id === currentId) return;
		// The notes keep their pitches; the tab is re-fingered for the new tuning.
		editor().setTuning($state.snapshot(t) as TuningDef);
	}

	function saveCustom() {
		const strings = custom.map((s) => s.trim());
		const err = validateStrings(strings);
		if (err) {
			error = err;
			return;
		}
		const name = customName.trim() || strings.join(' ');
		const def: TuningDef = { id: `custom-${Date.now().toString(36)}`, name, group: 'Custom', kind: customKind, strings };
		app.settings.customTunings = [...app.settings.customTunings, def];
		saveSettings();
		error = '';
		customName = '';
	}

	function removeCustom(id: string) {
		app.settings.customTunings = app.settings.customTunings.filter((t) => t.id !== id);
		saveSettings();
	}
</script>

<section class="panel">
	<h2>Tuning</h2>
	{#if currentId === 'drums'}
		<p class="mute">A drum part has no tuning: each note is a drum (a Drum Sampler pad). Picking a tuning below makes it a guitar again, keeping the notes' pitches.</p>
	{:else}
		<p class="mute">Changing the tuning keeps the notes; the tab follows. Notes it can't reach are red on Tab.</p>
	{/if}

	{#each groups as g (g.name)}
		{#if g.items.length || g.name === 'Custom'}
			<h3>{g.name}</h3>
			<div class="cards">
				{#each g.items as t (t.id)}
					<div class="card" class:current={t.id === currentId}>
						<button class="pick" onclick={() => pick(t)} aria-pressed={t.id === currentId}>
							<span class="art" aria-hidden="true">{t.kind === 'bass' ? '𝄢' : '𝄞'}</span>
							<span class="styled">{t.name}</span>
							<span class="mute strings">{t.strings.join(' ')}</span>
						</button>
						{#if t.group === 'Custom'}<button class="remove" title="Remove" onclick={() => removeCustom(t.id)}>×</button>{/if}
					</div>
				{/each}
			</div>
		{/if}
	{/each}

	<fieldset>
		<legend>New custom tuning (low → high)</legend>
		<div class="strings-in">
			{#each custom as _, i (i)}
				<input bind:value={custom[i]} aria-label="String {6 - i}" spellcheck="false" />
			{/each}
		</div>
		<input placeholder="Name" bind:value={customName} />
		<select bind:value={customKind}>
			<option value="guitar">Guitar (treble 8vb)</option>
			<option value="bass">Bass (bass 8vb)</option>
		</select>
		{#if error}<p class="bad">{error}</p>{/if}
		<button onclick={saveCustom}>Save preset</button>
	</fieldset>
</section>

<style>
	.panel {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-2xs);
	}
	.cards {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-2xs);
	}
	.card {
		position: relative;
	}
	.pick {
		width: 100%;
		display: grid;
		gap: var(--space-3xs);
		text-align: left;
		padding: var(--space-2xs);
		background: var(--bg);
		border-radius: var(--radius-card);
	}
	.card.current .pick {
		border-color: var(--primary);
		background: color-mix(in srgb, var(--primary) 15%, var(--bg));
		color: var(--text);
	}
	.art {
		font-size: calc(var(--step-3) * var(--font-scale));
		line-height: 1;
		color: var(--text-mute);
	}
	.strings {
		font-size: calc(var(--step--2) * var(--font-scale) * 0.9);
	}
	.remove {
		position: absolute;
		top: 0;
		right: 0;
		border: 0;
		background: transparent;
	}
	fieldset {
		border: var(--hair) solid var(--border);
		display: grid;
		gap: var(--space-3xs);
		margin: 0;
		padding: var(--space-2xs);
	}
	.strings-in {
		display: grid;
		grid-template-columns: repeat(6, 1fr);
		gap: var(--space-3xs);
	}
	.strings-in input {
		min-width: 0;
		padding-inline: var(--space-3xs);
	}
	p {
		margin: 0;
	}
</style>
