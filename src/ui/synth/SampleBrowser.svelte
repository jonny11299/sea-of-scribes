<script lang="ts">
	/**
	 * The sample folders: User (where dropped files are copied), Default (ships with the app), Multi-Sample
	 * (the multi-sampled instruments, which ship with the app) and Recent.
	 */
	import { synth, importSample, loadLibrarySample } from './synth.svelte';
	import { library, defaultSamples, instrumentSamples } from './library.svelte';
	import { openFolder } from './library';
	import { SAMPLE_DRAG } from './drag';
	import { inElectron } from '../platform';
	import { isMac } from '../state.svelte';

	/**
	 * On the Drum Sampler: each sample has one button, onto the selected pad, and the Multi-Sample folder is left
	 * out (an instrument is many notes, a pad is one sound).
	 */
	let { pad }: { pad?: { number: number; load: (id: string) => void } } = $props();

	type Folder = 'user' | 'default' | 'instruments' | 'recent';
	const FOLDERS = $derived(
		([
			{ id: 'user', label: 'User' },
			{ id: 'default', label: 'Default' },
			{ id: 'instruments', label: 'Multi-Sample' },
			{ id: 'recent', label: 'Recent' }
		] as { id: Folder; label: string }[]).filter((f) => !pad || f.id !== 'instruments')
	);
	let folder = $state<Folder>('default');
	let over = $state(false);
	let error = $state('');

	const shown = $derived(
		{
			user: library.samples,
			default: defaultSamples,
			instruments: instrumentSamples,
			recent: pad ? library.recentSamples.filter((s) => !s.id.startsWith('inst:')) : library.recentSamples
		}[folder]
	);
	const EMPTY = {
		user: 'Drop audio files here, or on a slot, to keep them',
		default: '',
		instruments: '',
		recent: 'Nothing used yet'
	};
	const slots = $derived(synth.patch.sampler.slots);

	async function drop(e: DragEvent) {
		e.preventDefault();
		over = false;
		error = '';
		const files = [...(e.dataTransfer?.files ?? [])];
		for (const f of files) {
			try {
				await importSample(f);
				folder = 'user';
			} catch (err) {
				error = `Can't add ${f.name}: ${err instanceof Error ? err.message : err}`;
			}
		}
	}
	async function browse() {
		error = '';
		try {
			await openFolder('samples');
		} catch (err) {
			error = `Couldn't open the folder: ${err instanceof Error ? err.message : err}`;
		}
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<fieldset
	class:over
	aria-label="Samples"
	ondragover={(e) => {
		e.preventDefault();
		over = !!e.dataTransfer?.types.includes('Files');
	}}
	ondragleave={() => (over = false)}
	ondrop={drop}
>
	<legend>Samples</legend>
	<div class="tools">
		<div class="folders" role="group" aria-label="Sample folders">
			{#each FOLDERS as f (f.id)}
				<button aria-pressed={folder === f.id} onclick={() => (folder = f.id)}>{f.label}</button>
			{/each}
		</div>
		<button
			onclick={browse}
			disabled={!inElectron}
			title={inElectron ? 'Open your samples folder' : 'Only in the desktop app'}
		>
			Browse in {isMac ? 'Finder' : 'Explorer'}
		</button>
	</div>
	{#if error}<p class="bad">{error}</p>{/if}
	<ul>
		{#each shown as s (s.id)}
			<li
				draggable="true"
				title={pad ? 'Drag onto a pad, or press the button to load the selected pad' : 'Drag onto a slot, or press its number'}
				ondragstart={(e) => e.dataTransfer?.setData(SAMPLE_DRAG, s.id)}
			>
				<span class="name">{s.name}</span>
				{#if pad}
					<button class="to" aria-label="Load {s.name} onto pad {pad.number}" title="Load onto pad {pad.number}" onclick={() => pad.load(s.id)}>Pad {pad.number}</button>
				{:else}
				{#each slots as slot, i (i)}
					<button
						class="to"
						aria-pressed={slot.src === s.id}
						aria-label="Load {s.name} into slot {i + 1}"
						title="Load into slot {i + 1}"
						onclick={() => loadLibrarySample(i, s.id)}
					>
						{i + 1}
					</button>
				{/each}
				{/if}
			</li>
		{:else}
			<li class="mute">{EMPTY[folder]}</li>
		{/each}
	</ul>
</fieldset>

<style>
	fieldset {
		display: grid;
		gap: var(--space-2xs);
		margin: 0;
		padding: var(--space-2xs) var(--space-xs) var(--space-xs);
		border: var(--hair) solid var(--screen-grid);
		border-radius: 0.3em;
		min-width: 0;
	}
	fieldset.over {
		border-color: var(--glow);
		box-shadow: 0 0 0.5em var(--glow);
	}
	legend {
		padding: 0 var(--space-3xs);
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: var(--text-mute);
	}
	.tools {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: var(--space-2xs);
	}
	.folders {
		display: flex;
		gap: var(--space-3xs);
	}
	button {
		border-width: var(--hair);
	}
	button[aria-pressed='true'] {
		background: transparent;
		color: var(--glow);
		border-color: var(--glow);
	}
	p,
	ul {
		margin: 0;
	}
	ul {
		padding: 0;
		list-style: none;
		height: 9em;
		overflow: auto;
	}
	li {
		display: flex;
		align-items: center;
		gap: var(--space-3xs);
		padding: var(--space-3xs);
		border-bottom: var(--hair) solid var(--screen-grid);
	}
	li[draggable] {
		cursor: grab;
	}
	.name {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.to {
		padding: 0 var(--space-2xs);
	}
</style>
