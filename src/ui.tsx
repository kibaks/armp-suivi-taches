import { type ReactNode, createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { ErreurApi, api } from './api.ts';
import type { Permission, Reglages } from '../shared/regles.ts';

export type Moi = { id: string; nom: string; email: string; role: string; roleNom: string; entiteId: string | null; fonction: string; permissions: Permission[]; aChanger: boolean; reglages: Reglages; aujourdhui: string; encadre: boolean; partout: boolean; unites: { id: string; nom: string }[]; aValider: number };
export const Contexte = createContext<{ moi: Moi; recharger: () => Promise<void>; dire: (m: string) => void }>(null as any);
export const useMoi = () => useContext(Contexte);
export const peut = (m: Moi, ...l: Permission[]) => l.some(p => m.permissions.includes(p));

// --- Adresses : une page par chemin, sans bibliothèque.
export const aller = (chemin: string) => { history.pushState(null, '', chemin); window.dispatchEvent(new Event('adresse')); scrollTo(0, 0); };
export function useAdresse() { const lire = () => location.pathname + location.search, [a, poser] = useState(lire); useEffect(() => { const f = () => poser(lire()); addEventListener('popstate', f); addEventListener('adresse', f); return () => { removeEventListener('popstate', f); removeEventListener('adresse', f); }; }, []); return new URL(a, location.origin); }
export const Lien = ({ vers, children, ...r }: { vers: string; children: ReactNode; className?: string; 'aria-current'?: 'page' | undefined; onClick?: () => void; 'aria-label'?: string }) => <a href={vers} {...r} onClick={e => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); r.onClick?.(); aller(vers); }}>{children}</a>;

/** Charge une adresse de l'API et la recharge à la demande. Une réponse tardive d'une ancienne adresse est ignorée. */
export function useCharge<T = any>(chemin: string | null) {
  const [d, poser] = useState<{ de: string; v: T } | null>(null), [erreur, dire] = useState(''), rang = useRef(0);
  const recharger = useCallback(async () => { if (!chemin) return; const n = ++rang.current; dire(''); try { const v = await api<T>('GET', chemin); if (n === rang.current) poser({ de: chemin, v }); } catch (e) { if (n === rang.current) dire((e as Error).message); } }, [chemin]);
  useEffect(() => { void recharger(); }, [recharger]);
  return { d: d?.v ?? null, frais: d?.de === chemin, erreur, recharger };
}
/** Envoi d'un formulaire : bouton bloqué pendant l'envoi, erreurs placées sous les champs. */
export function useEnvoi() {
  const [occupe, occuper] = useState(false), [erreur, dire] = useState(''), [champs, poser] = useState<Record<string, string>>({});
  const envoyer = async (f: () => Promise<unknown>) => { if (occupe) return false; occuper(true); dire(''); poser({}); try { await f(); return true; } catch (e) { dire((e as Error).message); poser((e as ErreurApi).champs ?? {}); return false; } finally { occuper(false); } };
  return { occupe, erreur, champs, envoyer, effacer: () => { dire(''); poser({}); } };
}

type PropsChamp = { nom: string; erreur?: string; aide?: string; children: (p: { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string }) => ReactNode; large?: boolean };
export function Champ({ nom, erreur, aide, children, large }: PropsChamp) { const id = useId(), note = erreur || aide; return <div className={`champ${large ? ' large' : ''}`}><label htmlFor={id}>{nom}</label>{children({ id, ...(erreur ? { 'aria-invalid': true as const } : {}), ...(note ? { 'aria-describedby': id + 'n' } : {}) })}{note && <small id={id + 'n'} className={erreur ? 'faute' : ''}>{note}</small>}</div>; }
export const Case = ({ nom, v, sur, aide }: { nom: string; v: boolean; sur: (v: boolean) => void; aide?: string }) => <label className="case"><input type="checkbox" checked={v} onChange={e => sur(e.target.checked)} /><span>{nom}{aide && <small>{aide}</small>}</span></label>;
export const Faute = ({ children }: { children?: ReactNode }) => children ? <p className="alerte" role="alert">{children}</p> : null;
export const Attente = ({ erreur, reessayer }: { erreur?: string; reessayer?: () => void }) => erreur ? <div className="vide"><p>{erreur}</p>{reessayer && <button onClick={reessayer}>Réessayer</button>}</div> : <p className="vide" role="status"><span className="tourne" aria-hidden="true" />Chargement…</p>;

export function Dialogue({ titre, fermer, children, large }: { titre: string; fermer: () => void; children: ReactNode; large?: boolean }) {
  const r = useRef<HTMLDialogElement>(null), id = useId(); useEffect(() => { const d = r.current!; d.showModal(); return () => d.close(); }, []);
  return <dialog ref={r} aria-labelledby={id} className={large ? 'large' : ''} onCancel={e => { e.preventDefault(); fermer(); }}><header><h2 id={id}>{titre}</h2><button type="button" className="icone" aria-label="Fermer" onClick={fermer}><X size={20} /></button></header>{children}</dialog>;
}
export const sansAccent = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const quand = (d: string) => new Date(d).toLocaleString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Kinshasa' });
