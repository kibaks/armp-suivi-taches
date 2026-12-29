// Repris de Gestion Courrier (OrganisationExplorer) : arborescence, recherche, fil hiérarchique, responsable, sous-unités et personnes.
import { type FormEvent, type ReactNode, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Building2, ChevronDown, ChevronRight, Network, Pencil, Plus, Search, Users } from 'lucide-react';
import { api } from './api.ts';
import { Tete } from './tete.tsx';
import { Attente, Case, Champ, Dialogue, Faute, peut, sansAccent, useCharge, useEnvoi, useMoi } from './ui.tsx';
import { type Entite, type Personne, chemin, descendants } from '../shared/regles.ts';

type P = Personne & { email: string; fonction: string };
export type Organisation = { entites: Entite[]; personnes: P[]; types: { code: string; nom: string }[]; roles: { code: string; nom: string; permissions: string[] }[]; gerees: string[]; dirigees: string[] };
const initiales = (n: string) => n.split(/\s+/).slice(0, 2).map(x => x[0]).join('').toUpperCase();

function EditionUnite({ e, o, parent, fermer }: { e: Entite | null; o: Organisation; parent: string | null; fermer: (m?: string) => void }) {
  const { moi } = useMoi(), [s, poser] = useState({ nom: e?.nom ?? '', type: e?.type ?? o.types[parent ? Math.min(o.types.length - 1, o.types.findIndex(t => t.code === o.entites.find(x => x.id === parent)?.type) + 1) : 0]?.code ?? '', description: e?.description ?? '', parentId: e ? e.parentId ?? '' : parent ?? '', responsableId: e?.responsableId ?? '', ordre: e?.ordre ?? 0, actif: e?.actif ?? true }), { occupe, erreur, champs, envoyer } = useEnvoi(), mettre = (p: Partial<typeof s>) => poser(a => ({ ...a, ...p })), exclus = e ? descendants(o.entites, e.id) : new Set<string>();
  const valider = async (x: FormEvent) => { x.preventDefault(); if (await envoyer(() => api(e ? 'PUT' : 'POST', '/entites' + (e ? '/' + e.id : ''), s))) fermer(e ? 'Unité modifiée.' : 'Unité créée.'); };
  return <Dialogue titre={e ? 'Modifier l’unité' : 'Ajouter une unité'} fermer={() => fermer()}><form className="grille" noValidate onSubmit={valider}>
    <Champ nom="Nom" large erreur={champs.nom}>{p => <input {...p} value={s.nom} onChange={x => mettre({ nom: x.target.value })} maxLength={200} />}</Champ>
    <Champ nom="Type" erreur={champs.type}>{p => <select {...p} value={s.type} onChange={x => mettre({ type: x.target.value })}>{o.types.map(t => <option key={t.code} value={t.code}>{t.nom}</option>)}</select>}</Champ>
    <Champ nom="Unité supérieure" erreur={champs.parentId}>{p => <select {...p} value={s.parentId} onChange={x => mettre({ parentId: x.target.value })}>{moi.partout && <option value="">Aucune</option>}{o.entites.filter(x => !exclus.has(x.id) && o.gerees.includes(x.id)).map(x => <option key={x.id} value={x.id}>{x.nom}</option>)}</select>}</Champ>
    <Champ nom="Responsable" large erreur={champs.responsableId} aide="Il reçoit les rapports des personnes de cette unité et de ses sous-unités.">{p => <select {...p} value={s.responsableId} onChange={x => mettre({ responsableId: x.target.value })}><option value="">Aucun</option>{o.personnes.map(x => <option key={x.id} value={x.id}>{x.nom}</option>)}</select>}</Champ>
    <Champ nom="Description (facultatif)" large>{p => <input {...p} value={s.description} onChange={x => mettre({ description: x.target.value })} maxLength={500} />}</Champ>
    <Champ nom="Rang d’affichage">{p => <input {...p} type="number" min={0} value={s.ordre} onChange={x => mettre({ ordre: Number(x.target.value) })} />}</Champ>
    <div className="large"><Case nom="Unité active" v={s.actif} sur={actif => mettre({ actif })} /></div><Faute>{erreur}</Faute>
    <div className="actions large"><button className="principal" disabled={occupe}>{e ? 'Enregistrer' : 'Ajouter'}</button>{e && peut(moi, 'SUPPRIMER_DEPARTEMENT') && <button type="button" className="danger" disabled={occupe} onClick={async () => { if (await envoyer(() => api('DELETE', '/entites/' + e.id))) fermer('Unité supprimée.'); }}>Supprimer</button>}</div>
  </form></Dialogue>;
}

export function Organigramme() {
  const { moi, dire } = useMoi(), { d, erreur, recharger } = useCharge<Organisation>('/organisation'), [choix, choisir] = useState(''), [q, chercher] = useState(''), [plies, plier] = useState<Set<string>>(new Set()), [edite, editer] = useState<{ e: Entite | null } | null>(null), gere = peut(moi, 'MODIFIER_DEPARTEMENT');
  const type = useMemo(() => new Map(d?.types.map(t => [t.code, t.nom])), [d]), role = useMemo(() => new Map(d?.roles.map(r => [r.code, r.nom])), [d]);
  if (!d) return <main><Attente erreur={erreur} reessayer={recharger} /></main>;
  const { entites, personnes } = d, enfants = (id: string | null) => entites.filter(e => (e.parentId && entites.some(x => x.id === e.parentId) ? e.parentId : null) === id), membres = (id: string) => personnes.filter(p => p.entiteId === id), u = entites.find(e => e.id === choix) ?? entites.find(e => e.id === moi.entiteId) ?? enfants(null)[0];
  const geree = (id: string) => d.gerees.includes(id), modifiable = !!u && gere && (moi.partout || (geree(u.id) && !d.dirigees.includes(u.id)));
  const mot = sansAccent(q.trim()), trouves = mot ? entites.filter(e => sansAccent(e.nom + ' ' + membres(e.id).map(p => p.nom).join(' ')).includes(mot)) : [];
  const arbre = (id: string | null, n = 0): ReactNode => <ul>{enfants(id).map(e => { const sous = enfants(e.id).length > 0, ouvert = !plies.has(e.id); return <li key={e.id}><div className={`org-rang${u?.id === e.id ? ' choisi' : ''}${e.actif ? '' : ' inactif'}${geree(e.id) && !moi.partout ? ' mien' : ''}`} style={{ paddingLeft: Math.min(n, 6) * 14 + 4 }}>{sous ? <button className="icone" aria-label={`${ouvert ? 'Réduire' : 'Développer'} ${e.nom}`} aria-expanded={ouvert} onClick={() => plier(a => { const s = new Set(a); s.has(e.id) ? s.delete(e.id) : s.add(e.id); return s; })}>{ouvert ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</button> : <i />}<button className="org-nom" aria-current={u?.id === e.id ? 'true' : undefined} onClick={() => choisir(e.id)}>{e.nom}</button></div>{sous && ouvert && arbre(e.id, n + 1)}</li>; })}</ul>;
  const fiche = (p: P, chef = false) => <li key={p.id} className="personne"><span className="pastille" aria-hidden="true">{initiales(p.nom)}</span><div><strong>{p.nom}</strong><small>{p.fonction || role.get(p.role) || p.role}{chef ? ', responsable de l’unité' : ''}</small></div></li>;
  const resp = u && personnes.find(p => p.id === u.responsableId), sous = u ? enfants(u.id) : [], gens = u ? membres(u.id).filter(p => p.id !== resp?.id) : [];
  return <main><Tete titre="Organigramme" sous={moi.partout ? `${entites.length} unités, ${personnes.filter(p => p.entiteId).length} personnes rattachées` : 'Votre périmètre, situé dans l’organisation'} outils={gere && (moi.partout || (u && geree(u.id))) && <button className="or" onClick={() => editer({ e: null })}><Plus size={18} /> Ajouter une {moi.partout ? 'unité' : 'sous-unité'}</button>} />
    {!u ? <p className="vide">Aucune unité pour l’instant.{gere ? ' Commencez par la direction générale, puis ajoutez les directions et les divisions.' : ''}</p> : <div className="org">
      <aside><label className="recherche"><Search size={17} /><input type="search" aria-label="Rechercher une unité ou une personne" placeholder="Unité ou personne" value={q} onChange={e => chercher(e.target.value)} /></label><nav aria-label="Unités">{mot ? trouves.length ? <ul>{trouves.map(e => <li key={e.id}><div className={`org-rang${u.id === e.id ? ' choisi' : ''}`}><button className="org-nom" onClick={() => choisir(e.id)}>{e.nom}<small>{type.get(e.type)}</small></button></div></li>)}</ul> : <p className="aide">Aucun résultat. Essayez un autre nom.</p> : arbre(null)}</nav></aside>
      <section className="org-detail"><nav className="fil" aria-label="Rattachement">{chemin(entites, u.id).map((e, i, l) => <span key={e.id}>{i > 0 && <ChevronRight size={13} />}<button aria-current={i === l.length - 1 ? 'page' : undefined} onClick={() => choisir(e.id)}>{e.nom}</button></span>)}</nav>
        <div className="org-titre"><span className="org-signe"><Network size={22} /></span><div><h2>{u.nom}</h2><p>{type.get(u.type)}{u.actif ? '' : ', unité inactive'}{u.description ? `. ${u.description}` : ''}</p></div>{modifiable && <button onClick={() => editer({ e: u })}><Pencil size={16} /> Modifier</button>}</div>
        {u.parentId && <button className="simple" onClick={() => choisir(u.parentId!)}><ArrowLeft size={15} /> Unité supérieure</button>}
        <h3>Responsable</h3>{resp ? <ul>{fiche(resp, true)}</ul> : <p className="aide">Aucun responsable. Les rapports de cette unité remontent au niveau supérieur.</p>}
        <h3>Personnes ({gens.length})</h3>{gens.length ? <ul className="gens">{gens.map(p => fiche(p))}</ul> : <p className="aide"><Users size={15} /> Personne d’autre n’est rattaché directement à cette unité.</p>}
        <h3>Unités rattachées ({sous.length})</h3>{sous.length ? <ul className="sous">{sous.map(e => <li key={e.id}><button onClick={() => choisir(e.id)}><Building2 size={17} /><span><strong>{e.nom}</strong><small>{type.get(e.type)}, {membres(e.id).length} personne{membres(e.id).length > 1 ? 's' : ''}</small></span><ArrowRight size={16} /></button></li>)}</ul> : <p className="aide">C’est le dernier niveau de cette branche.</p>}
      </section></div>}
    {edite && <EditionUnite e={edite.e} o={d} parent={u?.id ?? null} fermer={m => { editer(null); if (m) { dire(m); void recharger(); } }} />}
  </main>;
}
