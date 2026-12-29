import { useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Download, RotateCcw, Send } from 'lucide-react';
import { api } from './api.ts';
import { Attente, Champ, Dialogue, Faute, Lien, aller, quand, useAdresse, useCharge, useEnvoi, useMoi } from './ui.tsx';
import { Tete } from './tete.tsx';
import { Feuille } from './feuille.tsx';
import { type Document, type EtatRapport, type Etape, type Periode, type TypeRapport, decaler, estDate, longue, periodeDe } from '../shared/regles.ts';

type Rapport = Periode & { document: Document; agent: { id: string; nom: string } | null; unite: { id: string; nom: string; responsable: string | null } | null; etat: EtatRapport; id: string | null; version: number | null; versions: { version: number; etat: EtatRapport; le: string }[]; circuit: Etape[]; prevu: Etape[]; commentaire: string; commentePar: string; valideLe: string | null; peutSoumettre: boolean; peutDecider: boolean; peutRouvrir: boolean };
export const TYPES: Record<TypeRapport, string> = { jour: 'Journalier', semaine: 'Hebdomadaire', mois: 'Mensuel' };
export const ETATS: Record<EtatRapport, string> = { brouillon: 'Pas encore envoyé', soumis: 'En attente de validation', valide: 'Validé', renvoye: 'À corriger', rouvert: 'Rouvert pour correction' };

export function Rapports() {
  const { moi, dire, recharger: rechargerMoi } = useMoi(), u = useAdresse(), t = u.searchParams.get('type'), type: TypeRapport = t === 'jour' || t === 'mois' ? t : 'semaine', dd = u.searchParams.get('date'), date = estDate(dd) ? dd : moi.aujourdhui, agent = u.searchParams.get('agent') ?? '', unite = u.searchParams.get('unite') ?? '', qui = unite ? '&unite=' + unite : agent ? '&agent=' + agent : '', version = u.searchParams.get('version') ?? '';
  const p = periodeDe(type, date), requete = `type=${type}&date=${date}${qui}${version ? '&version=' + version : ''}`, { d, frais, erreur, recharger } = useCharge<Rapport>('/rapports?' + requete), e = useEnvoi(), [motif, demander] = useState<'renvoyer' | 'rouvrir' | null>(null), [texte, ecrire] = useState('');
  const vers = (x: { type?: TypeRapport; date?: string; version?: string; qui?: string }) => `/rapports?type=${x.type ?? type}&date=${x.date ?? date}${x.qui ?? qui}${x.version ? '&version=' + x.version : ''}`;
  const agir = async (f: () => Promise<unknown>, m: string) => { if (await e.envoyer(f)) { demander(null); ecrire(''); dire(m); await Promise.all([recharger(), rechargerMoi()]); } }, suivant = decaler(p, 1), saisit = moi.permissions.includes('SAISIR_TACHES'), autre = !!agent && agent !== moi.id;
  return <main>
    <Tete titre={unite ? d?.unite ? d.unite.nom : 'Rapport de l’unité' : autre && d?.agent ? d.agent.nom : 'Mes rapports'} sous={<>Rapport {TYPES[type].toLowerCase()}, {p.debut === p.fin ? longue(p.debut) : `du ${longue(p.debut)} au ${longue(p.fin)}`}</>} outils={<><button className="icone" aria-label="Période précédente" onClick={() => aller(vers({ date: decaler(p, -1).debut }))}><ChevronLeft size={20} /></button><input type="date" aria-label="Choisir une date" value={date} max={moi.aujourdhui} onChange={x => estDate(x.target.value) && aller(vers({ date: x.target.value }))} /><button className="icone" aria-label="Période suivante" disabled={suivant.debut > moi.aujourdhui} onClick={() => aller(vers({ date: suivant.debut }))}><ChevronRight size={20} /></button></>} />
    <div className="barre sous-tete">    <nav className="bascule" aria-label="Type de rapport">{(Object.keys(TYPES) as TypeRapport[]).map(x => <Lien key={x} vers={vers({ type: x })} aria-current={x === type ? 'page' : undefined}>{TYPES[x]}</Lien>)}</nav>{moi.unites.length > 0 && !autre && <nav className="bascule" aria-label="Rapport de">{saisit && <Lien vers={vers({ qui: '' })} aria-current={!qui ? 'page' : undefined}>Mon rapport</Lien>}{moi.unites.map(x => <Lien key={x.id} vers={vers({ qui: '&unite=' + x.id })} aria-current={unite === x.id ? 'page' : undefined}>{x.nom}</Lien>)}</nav>}</div>
    {!d || !frais ? <Attente erreur={erreur} reessayer={recharger} /> : <div className="rapport">
      <section className="barre">
        <div><strong className={`etat e-${d.etat}`}>{type === 'jour' && !d.version && !d.unite ? (d.document.lignes.length ? 'Produit à partir de vos saisies' : 'Aucune saisie') : ETATS[d.etat]}</strong>{d.version && d.versions.length > 1 && <label className="version">Version <select value={d.version} onChange={x => aller(vers({ version: x.target.value === String(d.versions[0].version) ? '' : x.target.value }))}>{d.versions.map(v => <option key={v.version} value={v.version}>{v.version}, {quand(v.le)}</option>)}</select></label>}</div>
        <div className="actions">
          {d.document.lignes.length > 0 && (['docx', 'pdf'] as const).map(f => <a key={f} className="bouton" href={`/api/rapports/fichier/${f}?${requete}`} download><Download size={17} /> {f === 'docx' ? 'Word' : 'PDF'}</a>)}
          {d.peutSoumettre && !version && <button className="principal" disabled={e.occupe} onClick={() => agir(() => api('POST', '/rapports/soumettre', { type, date }), d.prevu.length ? 'Rapport envoyé.' : 'Rapport validé.')}><Send size={17} /> {d.prevu.length ? `Envoyer à ${d.prevu[0].nom}` : 'Valider mon rapport'}</button>}
          {d.peutDecider && !version && <><button onClick={() => demander('renvoyer')}><RotateCcw size={17} /> Renvoyer</button><button className="principal" disabled={e.occupe} onClick={() => agir(() => api('POST', `/rapports/${d.id}/decision`, { decision: 'valider' }), 'Rapport validé.')}><Check size={17} /> Valider</button></>}
          {d.peutRouvrir && !version && <button onClick={() => demander('rouvrir')}><RotateCcw size={17} /> Rouvrir</button>}
        </div>
      </section>
      <Faute>{!motif && e.erreur}</Faute>
      {d.commentaire && d.etat !== 'soumis' && <p className="rappel"><strong>{d.commentePar} :</strong> {d.commentaire}</p>}
      {d.circuit.length > 0 && <ol className="circuit">{d.circuit.map(c => <li key={c.id} className={c.decision ? 'fait' : ''}><strong>{c.nom}</strong><small>{c.unite}. {c.decision ? `Validé le ${quand(c.le!)}${c.par !== c.nom ? ` par ${c.par}` : ''}` : d.etat === 'soumis' ? 'En attente' : 'Pas de décision'}</small></li>)}</ol>}
      {d.unite && d.etat === 'brouillon' && d.document.lignes.length > 0 && <p className="aide">Ce rapport réunit les saisies de toutes les personnes de l’unité et de ses sous-unités. Il se met à jour jusqu’à son envoi{d.peutSoumettre ? '' : ` par ${d.unite.responsable ?? 'le responsable, à désigner dans l’organigramme'}`}.</p>}
      <Feuille d={d.document} vide={d.unite || autre ? 'Aucune tâche notée sur cette période.' : 'Aucune tâche notée sur cette période. Notez-les dans Ma journée.'} />
    </div>}
    {motif && d && <Dialogue titre={motif === 'renvoyer' ? 'Renvoyer le rapport' : 'Rouvrir le rapport'} fermer={() => { demander(null); e.effacer(); }}><form className="grille" noValidate onSubmit={x => { x.preventDefault(); void agir(() => motif === 'renvoyer' ? api('POST', `/rapports/${d.id}/decision`, { decision: 'renvoyer', commentaire: texte }) : api('POST', `/rapports/${d.id}/rouvrir`, { commentaire: texte }), motif === 'renvoyer' ? 'Rapport renvoyé.' : 'Rapport rouvert.'); }}>
      <Champ nom={motif === 'renvoyer' ? 'Ce qui doit être corrigé' : 'Pourquoi le rouvrir'} large erreur={e.champs.commentaire} aide={motif === 'rouvrir' ? 'La version validée est conservée. Une nouvelle version sera créée.' : undefined}>{q => <textarea {...q} rows={4} value={texte} onChange={x => ecrire(x.target.value)} maxLength={1000} />}</Champ><Faute>{!e.champs.commentaire && e.erreur}</Faute><div className="actions large"><button className="principal" disabled={e.occupe}>{motif === 'renvoyer' ? 'Renvoyer' : 'Rouvrir'}</button></div></form></Dialogue>}
  </main>;
}

