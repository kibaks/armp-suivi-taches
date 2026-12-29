// Entrée pour Vercel. DATABASE_URL (Neon) et CODE_INSTALLATION sont obligatoires : sans base, rien ne serait gardé.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { ouvrir } from './base.ts';
import { creerApp } from './app.ts';

const demarrer = async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL manquante'); return creerApp({ base: await ouvrir(process.env.DATABASE_URL), production: true, codeInstallation: process.env.CODE_INSTALLATION }); };
let pret: ReturnType<typeof demarrer> | null = null;
export default async function (q: IncomingMessage, r: ServerResponse) {
  try { const app = await (pret ??= demarrer()); app(q as any, r as any); }
  catch (e) { pret = null; console.error(e); r.statusCode = 503; r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify({ erreur: 'Le service démarre. Réessayez dans un moment.' })); }
}
