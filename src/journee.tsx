import { type FormEvent, useEffect, useState } from 'react';
import { CalendarDays, Check, ChevronLeft, ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from './api.ts';
import { Attente, Case, Champ, Dialogue, Faute, Lien, aller, useAdresse, useCharge, useEnvoi, useMoi } from './ui.tsx';
import { Tete } from './tete.tsx';
import { type JourEtat, Semaine } from './pilotage.tsx';
import { ETATS } from './rapports.tsx';
import { Feuille } from './feuille.tsx';
import { type Avancement, type EtatRapport, type Statut, STATUTS, duree, estDate, longue, longueJour, plus } from '../shared/regles.ts';

type Ouverte = { tacheId: string; activiteId: string; activite: string; intitule: string; permanente: boolean; echeance: string | null; prevue: string | null; confieePar: string | null; dernierJour: string | null; statut: Statut | null; resultat: string | null; observation: string | null };
type Jour = { semaine: JourEtat[]; etatSemaine: EtatRapport; date: string; raison: string | null; absence: string | null; ferie: string | null; clos: boolean; taches: Avancement[]; aReprendre: Ouverte[]; activites: { id: string; nom: string }[]; oublies: string[] };
type Saisie = { tacheId?: string; activite: string; intitule: string; statut: string; resultat: string; observation: string; heures: string; minutes: string; echeance: string; permanente: boolean };
const VIDE: Saisie = { activite: '', intitule: '', statut: 'terminee', resultat: '', observation: '', heures: '', minutes: '', echeance: '', permanente: false };
const CLE = 'suivi:brouillon';

function Formulaire({ jour, depart, fini, annuler }: { jour: Jour; depart: Saisie; fini: (m: string) => void; annuler?: () => void }) {
  const { moi } = useMoi(), g = moi.reglages, neuf = !depart.tacheId, [s, poser] = useState(depart), { occupe, erreur, champs, envoyer } = useEnvoi(), mettre = (p: Partial<Saisie>) => poser(a => ({ ...a, ...p }));
  // Le texte en cours survit à une coupure ou à une page fermée.
  useEffect(() => { if (neuf) try { s.intitule || s.resultat || s.observation ? localStorage.setItem(CLE, JSON.stringify(s)) : localStorage.removeItem(CLE); } catch { /* stockage refusé */ } }, [s, neuf]);
  const valider = async (e: FormEvent) => {
    e.preventDefault(); const act = jour.activites.find(a => a.nom.toLowerCase() === s.activite.trim().toLowerCase());
    const corps = { jour: jour.date, activiteId: act?.id, activite: s.activite, intitule: s.intitule, statut: s.statut, resultat: s.resultat, observation: s.observation, minutes: (Number(s.heures) || 0) * 60 + (Number(s.minutes) || 0), echeance: s.echeance || null, permanente: s.permanente };
    if (await envoyer(() => neuf ? api('POST', '/taches', corps) : api('PUT', '/taches/' + s.tacheId, corps))) { if (neuf) poser({ ...VIDE, activite: s.activite }); fini(neuf ? 'Tâche ajoutée.' : 'Tâche mise à jour.'); }
  };
  const bloque = s.statut === 'bloquee', annule = s.statut === 'annulee', aFaire = s.statut === 'a_faire';
  return <form onSubmit={valider} className="grille" noValidate>
    <Champ nom="Activité" large erreur={champs.activite} aide={g.saisie.activitesLibres ? 'Choisissez dans la liste ou écrivez-en une nouvelle.' : undefined}>{p => g.saisie.activitesLibres ? <><input {...p} list="activites" value={s.activite} onChange={e => mettre({ activite: e.target.value })} maxLength={160} autoComplete="off" /><datalist id="activites">{jour.activites.map(a => <option key={a.id} value={a.nom} />)}</datalist></> : <select {...p} value={s.activite} onChange={e => mettre({ activite: e.target.value })}><option value="">Choisir…</option>{jour.activites.map(a => <option key={a.id}>{a.nom}</option>)}</select>}</Champ>
    <Champ nom="Tâche accomplie" large erreur={champs.intitule}>{p => <input {...p} value={s.intitule} onChange={e => mettre({ intitule: e.target.value })} maxLength={300} autoComplete="off" />}</Champ>
    <fieldset className="large segments"><legend>Où en est-elle ?</legend>{[...(neuf ? ['a_faire'] : []), ...STATUTS.filter(x => !neuf || x !== 'annulee')].map(x => <label key={x} className={`s-${x}`}><input type="radio" name={neuf ? 'statut' : 'statut-modif'} value={x} checked={s.statut === x} onChange={() => mettre({ statut: x })} /><span>{x === 'a_faire' ? 'À faire' : g.statuts[x as Statut]}</span></label>)}</fieldset>
    {!aFaire && <><Champ nom={`Résultat obtenu${s.statut === 'terminee' && g.saisie.resultatObligatoire ? '' : ' (facultatif)'}`} large erreur={champs.resultat}>{p => <input {...p} value={s.resultat} onChange={e => mettre({ resultat: e.target.value })} maxLength={1000} placeholder="Livrable, décision ou chiffre" autoComplete="off" />}</Champ>
    <Champ nom={bloque ? 'Ce qui bloque et ce qu’il faut' : annule ? 'Motif de l’annulation' : 'Observation (facultatif)'} large erreur={champs.observation}>{p => <input {...p} value={s.observation} onChange={e => mettre({ observation: e.target.value })} maxLength={1000} autoComplete="off" />}</Champ></>}
    {g.saisie.duree !== 'non' && !aFaire && <fieldset className="duree"><legend>Temps passé{g.saisie.duree === 'facultative' ? ' (facultatif)' : ''}</legend><input aria-label="Heures" inputMode="numeric" value={s.heures} onChange={e => mettre({ heures: e.target.value.replace(/\D/g, '').slice(0, 2) })} /><span>h</span><input aria-label="Minutes" inputMode="numeric" value={s.minutes} onChange={e => mettre({ minutes: e.target.value.replace(/\D/g, '').slice(0, 2) })} /><span>min</span>{champs.minutes && <small className="faute">{champs.minutes}</small>}</fieldset>}
    {g.saisie.echeance && <Champ nom="Échéance (facultatif)" erreur={champs.echeance}>{p => <input {...p} type="date" value={s.echeance} onChange={e => mettre({ echeance: e.target.value })} />}</Champ>}
    <div className="large"><Case nom="Tâche permanente" aide="Elle revient chaque jour, même une fois terminée." v={s.permanente} sur={permanente => mettre({ permanente })} /></div>
    <Faute>{erreur}</Faute>
    <div className="actions large"><button className="principal" disabled={occupe}>{neuf ? <><Plus size={18} /> Ajouter la tâche</> : 'Enregistrer'}</button>{annuler && <button type="button" onClick={annuler}>Annuler</button>}</div>
  </form>;
}

export function Journee() {
  const { moi, dire } = useMoi(), u = useAdresse(), demande = u.searchParams.get('date'), date = estDate(demande) ? demande : moi.aujourdhui, { d, frais, erreur, recharger } = useCharge<Jour>('/jour?date=' + date), apercu = useCharge('/rapports?type=jour&date=' + date), [modif, modifier] = useState<Saisie | null>(null), clore = useEnvoi();
  const voir = (j: string) => aller(j === moi.aujourdhui ? '/' : '/?date=' + j), refaire = async () => { await Promise.all([recharger(), apercu.recharger()]); }, fini = async (m: string) => { modifier(null); dire(m); await refaire(); };
  const brouillon = (): Saisie => { try { return { ...VIDE, ...JSON.parse(localStorage.getItem(CLE) ?? '{}') }; } catch { return VIDE; } };
  const deAvancement = (a: Avancement): Saisie => ({ tacheId: a.tacheId, activite: a.activite, intitule: a.intitule, statut: a.statut, resultat: a.resultat, observation: a.observation, heures: a.minutes ? String(Math.floor(a.minutes / 60)) : '', minutes: a.minutes % 60 ? String(a.minutes % 60) : '', echeance: a.echeance ?? '', permanente: a.permanente });
  const deOuverte = (o: Ouverte): Saisie => ({ ...VIDE, tacheId: o.tacheId, activite: o.activite, intitule: o.intitule, statut: o.permanente ? 'terminee' : o.statut === 'bloquee' ? 'bloquee' : 'en_cours', observation: o.statut === 'bloquee' ? o.observation ?? '' : '', echeance: o.echeance ?? '', permanente: o.permanente });
  const total = d?.taches.reduce((s, t) => s + t.minutes, 0) ?? 0;
  return <main>
    <Tete titre={date === moi.aujourdhui ? 'Ma journée' : 'Une autre journée'} sous={<>{longueJour(date)}{d?.ferie ? `, férié : ${d.ferie}` : ''}{d?.absence ? `, absence : ${d.absence}` : ''}</>} outils={<><button className="icone" aria-label="Jour précédent" onClick={() => voir(plus(date, -1))}><ChevronLeft size={20} /></button><input type="date" aria-label="Choisir un jour" value={date} max={moi.aujourdhui} onChange={e => estDate(e.target.value) && voir(e.target.value)} /><button className="icone" aria-label="Jour suivant" disabled={date >= moi.aujourdhui} onClick={() => voir(plus(date, 1))}><ChevronRight size={20} /></button></>}>{d && <div className="tete-semaine"><span>Ma semaine</span><Semaine jours={d.semaine} actif={date} vers={j => j === moi.aujourdhui ? '/' : '/?date=' + j} /><Lien vers={'/rapports?type=semaine&date=' + date}>Rapport hebdomadaire : {ETATS[d.etatSemaine].toLowerCase()}</Lien></div>}</Tete>
    {!!d?.oublies.length && <p className="rappel">À compléter : {d.oublies.map((j, i) => <span key={j}>{i > 0 && ', '}<Lien vers={'/?date=' + j}>{longue(j)}</Lien></span>)}. Il vous reste {moi.reglages.saisie.joursRattrapage} jours au plus après chaque date.</p>}
    {!d || !frais ? <Attente erreur={erreur} reessayer={recharger} /> : <div className="deux">
      <div>
        {d.raison ? <p className="rappel">{d.raison}</p> : <section className="bloc"><h2>Ajouter une tâche</h2><Formulaire key={date} jour={d} depart={brouillon()} fini={fini} /></section>}
        {!d.raison && d.aReprendre.length > 0 && <section className="bloc"><h2>À reprendre</h2><ul className="liste">{d.aReprendre.map(o => <li key={o.tacheId}><div><strong>{o.intitule}</strong><small>{o.activite}. {o.confieePar ? `Confiée par ${o.confieePar}. ` : ''}{o.dernierJour ? `${moi.reglages.statuts[o.statut!]} le ${longue(o.dernierJour)}${o.statut === 'bloquee' ? ` : ${o.observation}` : ''}` : o.prevue ? `Prévue le ${longue(o.prevue)}` : 'Pas encore commencée'}{o.echeance ? `. Échéance le ${longue(o.echeance)}` : ''}</small></div><button onClick={() => modifier(deOuverte(o))}>Mettre à jour</button></li>)}</ul></section>}
        <section className="bloc"><h2>{d.taches.length ? `${d.taches.length} tâche${d.taches.length > 1 ? 's' : ''} notée${d.taches.length > 1 ? 's' : ''}${total ? `, ${duree(total)}` : ''}` : 'Aucune tâche notée'}</h2>
          {d.taches.length ? <ul className="liste">{d.taches.map(t => <li key={t.tacheId}><div><strong>{t.intitule}</strong><small><span className={`etat s-${t.statut}`}>{moi.reglages.statuts[t.statut]}</span> {t.activite}{t.minutes ? `, ${duree(t.minutes)}` : ''}</small></div>{!d.raison && <span className="outils"><button className="icone" aria-label={`Modifier ${t.intitule}`} onClick={() => modifier(deAvancement(t))}><Pencil size={17} /></button><button className="icone" aria-label={`Retirer ${t.intitule} de cette journée`} onClick={async () => { if (await clore.envoyer(() => api('DELETE', `/taches/${t.tacheId}?jour=${date}`))) await fini('Tâche retirée de la journée.'); }}><Trash2 size={17} /></button></span>}</li>)}</ul> : <p className="aide">Notez ce que vous avez fait, même en quelques mots. Le rapport se remplit tout seul.</p>}
          <Faute>{clore.erreur}</Faute>
          {d.clos ? <p className="fait"><Check size={18} /> Journée close. Elle se rouvre si vous la modifiez.</p> : d.taches.length > 0 && !d.raison && <button className="principal" disabled={clore.occupe} onClick={async () => { if (await clore.envoyer(() => api('POST', '/jour/clore', { date }))) await fini('Journée close.'); }}><Check size={18} /> Clore ma journée</button>}
        </section>
      </div>
      <aside><div className="apercu-tete"><h2>Mon rapport du jour</h2><Lien vers={`/rapports?type=jour&date=${date}`}><CalendarDays size={16} /> Ouvrir et télécharger</Lien></div>{apercu.d && <Feuille d={apercu.d.document} vide="Vos tâches du jour apparaîtront ici." />}</aside>
    </div>}
    {modif && d && <Dialogue titre="Mettre à jour la tâche" fermer={() => modifier(null)}><Formulaire jour={d} depart={modif} fini={fini} annuler={() => modifier(null)} /></Dialogue>}
  </main>;
}
