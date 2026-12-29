import test from 'node:test';
import assert from 'node:assert/strict';
import { type Avancement, type Entite, type Personne, REGLAGES_DEPART as R, chemin, circuitDe, compiler, decaler, descendants, indicateurs, jours, libellePeriode, perimetre, periodeDe } from '../shared/regles.ts';

const a = (tacheId: string, activite: string, jour: string, statut: Avancement['statut'], minutes: number, x: Partial<Avancement> = {}): Avancement => ({ tacheId, activiteId: activite, activite, intitule: tacheId, permanente: false, echeance: null, jour, statut, resultat: '', observation: '', minutes, ...x });
// La semaine du cahier des charges : 11 saisies, 4 tâches.
const SEMAINE = [
  a('Installation', 'Accueil', '2027-01-11', 'en_cours', 180), a('Installation', 'Accueil', '2027-01-12', 'terminee', 240, { resultat: 'Postes en service' }),
  ...[11, 12, 13, 14, 15].map(j => a('Aide', 'Assistance', `2027-01-${j}`, 'terminee', j === 13 ? 180 : 120, { permanente: true, resultat: 'Traitées' })),
  a('Inventaire', 'Matériel', '2027-01-13', 'en_cours', 240, { echeance: '2027-01-14', resultat: 'Commencé' }), a('Inventaire', 'Matériel', '2027-01-14', 'bloquee', 120, { echeance: '2027-01-14', observation: 'liste non reçue' }),
  a('Antivirus', 'Sécurité', '2027-01-14', 'en_cours', 180), a('Antivirus', 'Sécurité', '2027-01-15', 'terminee', 240),
];
const p = periodeDe('semaine', '2027-01-13');

test('11 saisies donnent 4 lignes et 75 % de réalisation', () => {
  assert.equal(SEMAINE.length, 11);
  const l = compiler(SEMAINE, 'semaine', R).flatMap(g => g.taches), i = indicateurs(SEMAINE, p, jours('2027-01-11', '2027-01-15'), '2027-01-20');
  assert.equal(l.length, 4); assert.equal(i.taux, 75); assert.equal(i.minutes, 31 * 60); assert.equal(i.bloquees, 1); assert.equal(i.retards, 1); assert.equal(i.joursSaisis, 5); assert.deepEqual(i.manquants, []);
  const par = Object.fromEntries(l.map(x => [x.tacheId, x]));
  assert.equal(par.Aide.tache, 'Aide (5 jours)'); assert.equal(par.Aide.observation, 'Activité permanente'); assert.equal(par.Installation.resultat, 'Postes en service'); assert.equal(par.Installation.duree, '7 h');
  assert.equal(par.Inventaire.observation, 'Bloqué : liste non reçue. Reporté à la semaine suivante'); assert.equal(par.Inventaire.resultat, 'Commencé');
});
test('une tâche annulée sort du taux', () => { const i = indicateurs([a('x', 'A', '2027-01-11', 'terminee', 0), a('y', 'A', '2027-01-11', 'annulee', 0, { observation: 'doublon' })], p, [], '2027-01-20'); assert.equal(i.taux, 100); });
test('périodes et titres du modèle', () => {
  assert.deepEqual(periodeDe('semaine', '2027-01-03'), { type: 'semaine', debut: '2026-12-28', fin: '2027-01-03' }); assert.deepEqual(periodeDe('mois', '2028-02-10'), { type: 'mois', debut: '2028-02-01', fin: '2028-02-29' });
  assert.equal(decaler(periodeDe('mois', '2026-12-31'), 1).debut, '2027-01-01'); assert.equal(decaler(periodeDe('mois', '2027-03-31'), -1).debut, '2027-02-01');
  assert.equal(libellePeriode('2026-12-01', '2026-12-31'), 'DU 01 AU 31 DECEMBRE 2026'); assert.equal(libellePeriode('2027-01-14', '2027-01-14'), 'LE 14 JANVIER 2027'); assert.equal(libellePeriode('2026-12-28', '2027-01-01'), 'DU 28 DECEMBRE 2026 AU 01 JANVIER 2027'); assert.equal(libellePeriode('2027-03-29', '2027-04-02'), 'DU 29 MARS AU 02 AVRIL 2027');
});
test('organigramme : chemin, périmètre, circuit et boucles', () => {
  const e = (id: string, parentId: string | null, responsableId: string | null): Entite => ({ id, nom: id, type: 'division', parentId, responsableId, ordre: 0, actif: true }), u = (id: string, entiteId: string | null, actif = true): Personne => ({ id, nom: id, entiteId, actif, role: 'AGENT' });
  const E = [e('dg', null, 'DG'), e('dir', 'dg', 'D'), e('div', 'dir', 'C')], P = [u('DG', 'dg'), u('D', 'dir'), u('C', 'div'), u('A', 'div')];
  assert.deepEqual(chemin(E, 'div').map(x => x.id), ['dg', 'dir', 'div']); assert.deepEqual([...perimetre(E, P, 'D')].sort(), ['A', 'C']); assert.equal(perimetre(E, P, 'A').size, 0);
  assert.deepEqual(circuitDe(E, P, P[3], 2).map(x => x.id), ['C', 'D']); assert.deepEqual(circuitDe(E, P, P[2], 2).map(x => x.id), ['D', 'DG']); assert.deepEqual(circuitDe(E, P, P[3], 0), []);
  assert.deepEqual(circuitDe(E, [P[0], P[1], u('C', 'div', false), P[3]], P[3], 1).map(x => x.id), ['D']); // chef désactivé : on passe au niveau supérieur
  const B = [e('x', 'y', null), e('y', 'x', null)]; assert.equal(chemin(B, 'x').length, 2); assert.equal(descendants(B, 'x').size, 2);
});
