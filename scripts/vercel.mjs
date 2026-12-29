// Prépare .vercel/output (Build Output API v3) : le site d'un côté, une seule fonction pour /api de l'autre.
import { build } from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const O = '.vercel/output', F = `${O}/functions/api.func`;
await rm(O, { recursive: true, force: true }); await mkdir(F, { recursive: true }); await cp('dist', `${O}/static`, { recursive: true });
await build({ entryPoints: ['server/vercel.ts'], bundle: true, platform: 'node', target: 'node22', format: 'esm', outfile: `${F}/index.mjs`, external: ['@electric-sql/pglite', 'pdfkit', 'pg-native'], banner: { js: "import { createRequire as __cr } from 'node:module'; import { fileURLToPath as __f } from 'node:url'; import { dirname as __d } from 'node:path'; const require = __cr(import.meta.url), __filename = __f(import.meta.url), __dirname = __d(__filename); process.env.RESSOURCES = __dirname;" } });
await cp('server/polices', `${F}/polices`, { recursive: true });
// pdfkit lit des fichiers à côté de lui : on le copie entier, avec ses dépendances.
const vus = new Set();
const copier = async n => { if (vus.has(n)) return; vus.add(n); const d = join('node_modules', n); if (!existsSync(d)) return; await cp(d, `${F}/node_modules/${n}`, { recursive: true, filter: s => !/\.(map|d\.ts|d\.cts)$/.test(s) }); for (const k of Object.keys(JSON.parse(await readFile(join(d, 'package.json'), 'utf8')).dependencies ?? {})) await copier(k); };
await copier('pdfkit');
await writeFile(`${F}/.vc-config.json`, JSON.stringify({ runtime: 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, maxDuration: 60, regions: ['fra1'], memory: 1024 }));
await writeFile(`${O}/config.json`, JSON.stringify({ version: 3, routes: [
  { src: '/(.*)', headers: { 'X-Robots-Tag': 'noindex', 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin' }, continue: true },
  { src: '/assets/(.*)', headers: { 'Cache-Control': 'public, max-age=31536000, immutable' }, continue: true },
  { src: '^/api(?:/.*)?$', dest: '/api' }, { handle: 'filesystem' }, { src: '/(.*)', dest: '/index.html' },
] }));
console.log('Prêt pour Vercel');
