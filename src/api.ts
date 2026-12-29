export class ErreurApi extends Error { constructor(m: string, public code: number, public champs: Record<string, string> = {}) { super(m); } }
export async function api<T = any>(methode: string, chemin: string, corps?: unknown): Promise<T> {
  let r: Response;
  try { r = await fetch('/api' + chemin, { method: methode, headers: { 'X-Demande': '1', ...(corps === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: corps === undefined ? undefined : JSON.stringify(corps) }); }
  catch { throw new ErreurApi('La connexion est coupée. Vérifiez votre réseau, puis réessayez.', 0); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { if (r.status === 401 && chemin !== '/connexion' && chemin !== '/moi') window.dispatchEvent(new Event('session-finie')); throw new ErreurApi(d.erreur ?? 'Un problème est survenu. Réessayez.', r.status, d.champs); }
  return d;
}
