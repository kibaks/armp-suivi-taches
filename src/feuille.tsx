import { Fragment } from 'react';
import type { Document, Ligne } from '../shared/regles.ts';

/** Le tableau synoptique à l'écran, dans la présentation du modèle Word. */
export function Feuille({ d, vide }: { d: Document; vide: string }) {
  const [avant, apres = ''] = d.titre.replaceAll('{periode}', d.periode).split('{nom}'), total = d.colonnes.reduce((s, c) => s + c.largeur, 0);
  const rang = (g: Ligne, n: number) => g.taches.map((t, k) => <tr key={t.tacheId}>{!k && <td rowSpan={g.taches.length} className="num">{n + 1}</td>}{d.colonnes.map(c => c.cle === 'activite' ? !k && <td key={c.cle} rowSpan={g.taches.length}>{g.activite}</td> : <td key={c.cle}>{{ agent: t.agent ?? '', tache: t.tache, resultat: t.resultat, observation: t.observation, statut: t.statut, duree: t.duree }[c.cle]}</td>)}</tr>);
  return <div className="feuille-cadre" tabIndex={0} role="region" aria-label="Aperçu du rapport"><div className="feuille">
    {d.entete.map(e => <p className="f-entete" key={e}>{e}</p>)}
    <p className="f-titre">{avant}<span style={{ color: d.couleurNom }}>{d.nom.toUpperCase()}</span>{apres}</p>
    <table><colgroup><col style={{ width: '4%' }} />{d.colonnes.map(c => <col key={c.cle} style={{ width: `${c.largeur / total * 96}%` }} />)}</colgroup><thead><tr style={{ background: d.couleurEntete }}><th scope="col">N°</th>{d.colonnes.map(c => <th scope="col" key={c.cle}>{c.libelle}</th>)}</tr></thead><tbody>{d.lignes.length ? d.lignes.map((g, n) => <Fragment key={n}>{g.section && g.section !== d.lignes[n - 1]?.section && <tr className="f-section"><th scope="rowgroup" colSpan={d.colonnes.length + 1}>{g.section}</th></tr>}{rang(g, n)}</Fragment>) : <tr><td colSpan={d.colonnes.length + 1} className="f-vide">{vide}</td></tr>}</tbody></table>
    <div className="f-signature"><p>{d.signature}</p><p style={{ color: d.couleurNom }}><strong>{d.signataire ?? d.nom}</strong></p></div>
  </div></div>;
}
