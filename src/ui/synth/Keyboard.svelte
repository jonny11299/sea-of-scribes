<script lang="ts">
	/** A small keyboard for trying the sound. Click or drag across keys. */
	import { engine } from './synth.svelte';
	import { noteName } from '../../audio/patch';

	const FROM = 40; // E2, the guitar's low E
	const TO = 76; // E5
	const BLACK = new Set([1, 3, 6, 8, 10]);
	const keys = Array.from({ length: TO - FROM + 1 }, (_, i) => FROM + i);
	const whites = keys.filter((k) => !BLACK.has(k % 12));

	let down = $state<number | null>(null);
	let pressing = false;

	function press(k: number) {
		if (down === k) return;
		if (down !== null) engine.noteOff(down);
		down = k;
		engine.noteOn(k, 100);
	}
	function release() {
		pressing = false;
		if (down !== null) engine.noteOff(down);
		down = null;
	}
	function keyAt(e: PointerEvent): number | null {
		const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
		const k = el?.dataset.key;
		return k ? Number(k) : null;
	}
</script>

<svelte:window onpointerup={release} onblur={release} />

<div
	class="kb"
	role="group"
	aria-label="Try the sound"
	onpointerdown={(e) => {
		const k = keyAt(e);
		if (k === null) return;
		pressing = true;
		e.preventDefault();
		press(k);
	}}
	onpointermove={(e) => {
		if (!pressing) return;
		const k = keyAt(e);
		if (k !== null) press(k);
	}}
>
	{#each whites as k (k)}
		<div class="white" class:down={down === k} data-key={k} title={noteName(k)}>
			{#if k % 12 === 0}<span>{noteName(k)}</span>{/if}
			{#if BLACK.has((k + 1) % 12) && k + 1 <= TO}
				<div
					class="black"
					class:down={down === k + 1}
					data-key={k + 1}
					title={noteName(k + 1)}
				></div>
			{/if}
		</div>
	{/each}
</div>

<style>
	.kb {
		display: flex;
		height: 3.2em;
		user-select: none;
		touch-action: none;
		border: var(--hair) solid var(--screen-edge);
		border-radius: 0.25em;
		overflow: hidden;
	}
	.white {
		position: relative;
		flex: 1;
		min-width: 0.9em;
		background: var(--key-white);
		border-right: var(--hair) solid var(--screen-grid);
		display: flex;
		align-items: flex-end;
		justify-content: center;
	}
	.white span {
		font-size: 0.7em;
		color: var(--key-black);
		pointer-events: none;
	}
	.black {
		position: absolute;
		z-index: 1;
		top: 0;
		right: -30%;
		width: 60%;
		height: 60%;
		background: var(--key-black);
		border-radius: 0 0 0.15em 0.15em;
	}
	.white.down,
	.black.down {
		background: var(--glow);
		box-shadow: 0 0 0.6em var(--glow);
	}
</style>
