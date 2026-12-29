// Entrée pour Vercel. DATABASE_URL (Neon) et CODE_INSTALLATION sont obligatoires : sans base, rien ne serait gardé.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { ouvrir } from './base.ts';
import { creerApp } from './app.ts';

/** Dit à l'administrateur quoi corriger, sans jamais montrer l'adresse de la base ni l'erreur technique. */
const raison = (e: any) => {
  const m = String(e?.message ?? ''), c = String(e?.code ?? '');
  if (m === 'DATABASE_URL manquante') return 'La base de données n’est pas reliée. Dans Vercel, ajoutez la variable DATABASE_URL pour l’environnement Production, puis redéployez.';
  if (c === 'ERR_INVALID_URL' || /invalid url/i.test(m)) return 'La variable DATABASE_URL n’est pas une adresse valable. Copiez l’adresse complète depuis Neon, sans guillemets, puis redéployez.';
  if (['28P01', '28000', '3D000'].includes(c)) return 'La base refuse la connexion : mot de passe ou nom de base incorrect dans DATABASE_URL. Copiez à nouveau l’adresse depuis Neon, puis redéployez.';
  if (['ENOTFOUND', 'ECONNREFUSED', 'ETIMEDOUT', 'EAI_AGAIN'].includes(c)) return 'La base de données est introuvable. Vérifiez l’adresse dans DATABASE_URL, puis redéployez.';
  return 'Le service ne peut pas démarrer pour le moment. Réessayez, puis consultez les journaux dans Vercel si cela continue.';
};
const demarrer = async () => { if (!process.env.DATABASE_URL?.trim()) throw new Error('DATABASE_URL manquante'); return creerApp({ base: await ouvrir(process.env.DATABASE_URL.trim()), production: true, codeInstallation: process.env.CODE_INSTALLATION }); };
let pret: ReturnType<typeof demarrer> | null = null;
export default async function (q: IncomingMessage, r: ServerResponse) {
  try { const app = await (pret ??= demarrer()); app(q as any, r as any); }
  catch (e) { pret = null; console.error(e); r.statusCode = 503; r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify({ erreur: raison(e) })); }
}
