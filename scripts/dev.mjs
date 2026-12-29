/**
 * npm run dev: starts Vite on the first free port from 5287 up, then opens Electron on whatever port it got,
 * so a second copy (or another app on 5287) doesn't stop it. Closing the window stops both.
 */
import { createServer } from 'vite';
import { spawn, execFileSync } from 'node:child_process';
import electron from 'electron';

const server = await createServer();
await server.listen();
const url = server.resolvedUrls.local[0].replace(/\/$/, '');
server.printUrls();

execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'electron/tsconfig.json'], { stdio: 'inherit' });

const app = spawn(electron, ['.'], { stdio: 'inherit', env: { ...process.env, VITE_DEV_SERVER_URL: url } });
const stop = async (code) => {
	await server.close();
	process.exit(code ?? 0);
};
app.on('exit', stop);
process.on('SIGINT', () => app.kill());
process.on('SIGTERM', () => app.kill());
