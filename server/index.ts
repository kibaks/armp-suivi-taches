import express from 'express';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ouvrir } from './base.ts';
import { creerApp } from './app.ts';
import { MOT_DE_PASSE_ESSAI, charger } from './demo.ts';

const env = process.env, production = env.NODE_ENV === 'production', demo = env.DEMO === '1' && !production, port = Number(env.PORT ?? 3000);
if (production && !env.DATABASE_URL) throw new Error('La variable DATABASE_URL est obligatoire.');
const data = env.DATA_DIR ?? 'data'; if (!env.DATABASE_URL) mkdirSync(data, { recursive: true });
const base = await ouvrir(env.DATABASE_URL, join(data, demo ? 'base-essai' : 'base'));
if (demo && await charger(base)) console.log('Données fictives chargées.');
const app = creerApp({ base, production, codeInstallation: env.CODE_INSTALLATION });
if (existsSync('dist')) { app.use(express.static('dist', { index: false, maxAge: '1h' })); app.get('/{*p}', (_q, r) => { r.set('Cache-Control', 'no-cache'); r.sendFile(join(process.cwd(), 'dist/index.html')); }); }
const serveur = app.listen(port, () => { console.log(`Suivi des tâches : http://localhost:${port}`); if (demo) console.log(`Comptes d'essai : admin@, dg@, directeur@, chef@, agent@essai.cd. Mot de passe : ${MOT_DE_PASSE_ESSAI}`); });
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => serveur.close(async () => { await base.fermer(); process.exit(0); }));
