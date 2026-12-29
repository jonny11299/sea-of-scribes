import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { alphaTab } from '@coderline/alphatab-vite';

export default defineConfig({
	// Relative asset paths so the built app loads from file:// inside Electron.
	base: './',
	plugins: [
		svelte({
			compilerOptions: { runes: true }
		}),
		alphaTab()
	],
	// 5287, or the next free port if it's taken (scripts/dev.mjs tells Electron which).
	server: { port: 5287, strictPort: false },
	build: { outDir: 'dist', target: 'chrome130' },
	test: {
		include: ['test/**/*.test.ts'],
		environment: 'node'
	}
} as any);
