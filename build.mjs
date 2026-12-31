import { build } from 'esbuild';
import fs from 'node:fs';
const browser = { bundle: true, format: 'iife', platform: 'browser', target: 'es2020', minify: true, logLevel: 'info', legalComments: 'none' };
// The wallet and launchpad code, loaded only by the office.
await build({ ...browser, entryPoints: ['src/launch/launch.js'], outfile: 'dist/launch.js', globalName: 'DigLaunch', inject: ['src/launch/shim.js'], define: { global: 'globalThis', 'process.env.NODE_ENV': '"production"' } });
await build({ ...browser, entryPoints: { game: 'src/game/main.js', rules: 'src/rules.js', office: 'src/office.js' }, outdir: 'dist' });
fs.writeFileSync('dist/build.txt', Date.now().toString(36));
