<script lang="ts">
	import { app } from './state.svelte';
	import Glossary from './Glossary.svelte';

	const close = () => (app.help = false);
	let box: HTMLDivElement;
	$effect(() => box.focus());
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="scrim" onclick={close}>
	<div class="box scroll-paper" bind:this={box} role="dialog" tabindex="-1" aria-label="Controls" onclick={(e) => e.stopPropagation()}>
		<h2>Controls</h2>
		<Glossary />
		<button onclick={close}>Close</button>
	</div>
</div>

<style>
	.scrim {
		position: fixed;
		inset: 0;
		z-index: 10;
		display: grid;
		place-items: center;
		background: color-mix(in srgb, var(--bg) 60%, transparent);
	}
	.box {
		display: grid;
		gap: var(--space-s);
		max-height: 90vh;
		width: min(94vw, 72em);
		overflow: auto;
		padding: var(--space-s) var(--space-m);
		outline: 0;
	}
	button {
		justify-self: end;
	}
</style>
