// Fichiers Word et PDF, fidèles au « tableau synoptique » de la division : A4 en paysage, marges de 2,5 cm, tableau débordant de 1,5 cm à gauche.
import { AlignmentType, BorderStyle, Document as Word, Packer, PageOrientation, Paragraph, ShadingType, Table, TableCell, TableLayoutType, TableRow, TextRun, VerticalAlign, VerticalMergeType, WidthType } from 'docx';
import PDFDocument from 'pdfkit';
import { join } from 'node:path';
import type { Colonne, Document, LigneTache } from '../shared/regles.ts';

const CM = 567, LARGEUR = 15735, NUMERO = 550, POLICE = 'Poppins Light';
const coupe = (titre: string) => { const [a, b = ''] = titre.split('{nom}'); return [a, b]; };
const valeur = (c: Colonne, t: LigneTache, activite: string) => ({ activite, agent: t.agent ?? '', tache: t.tache, resultat: t.resultat, observation: t.observation, statut: t.statut, duree: t.duree })[c.cle];
const parts = (colonnes: Colonne[], total: number) => { const s = colonnes.reduce((n, c) => n + c.largeur, 0); return colonnes.map(c => c.largeur / s * total); };

export async function versWord(d: Document): Promise<Buffer> {
  const [avant, apres] = coupe(d.titre.replaceAll('{periode}', d.periode)), l = parts(d.colonnes, LARGEUR - NUMERO).map(Math.round), rouge = d.couleurNom.slice(1);
  const t = (text: string, o: object = {}) => new TextRun({ text, font: POLICE, ...o }), fort = { bold: true, underline: {} };
  const cellule = (text: string, largeur: number, o: { entete?: boolean; centre?: boolean; fusion?: 'debut' | 'suite' } = {}) => new TableCell({
    width: { size: largeur, type: WidthType.DXA }, verticalAlign: o.entete ? VerticalAlign.CENTER : VerticalAlign.TOP, margins: { left: 108, right: 108 },
    shading: o.entete ? { type: ShadingType.CLEAR, color: 'auto', fill: d.couleurEntete.slice(1) } : undefined, verticalMerge: o.fusion === 'debut' ? VerticalMergeType.RESTART : o.fusion === 'suite' ? VerticalMergeType.CONTINUE : undefined,
    children: (o.fusion === 'suite' ? [''] : text.split('\n')).map(x => new Paragraph({ alignment: o.entete || o.centre ? AlignmentType.CENTER : AlignmentType.LEFT, children: [t(x, { size: 22, bold: o.entete })] })),
  });
  const rangs: TableRow[] = [new TableRow({ tableHeader: true, cantSplit: true, children: [cellule('N°', NUMERO, { entete: true }), ...d.colonnes.map((c, i) => cellule(c.libelle, l[i], { entete: true }))] })];
  let section: string | undefined;
  d.lignes.forEach((g, n) => g.taches.forEach((x, k) => {
    if (!k && g.section && g.section !== section) { section = g.section; rangs.push(new TableRow({ cantSplit: true, children: [new TableCell({ columnSpan: d.colonnes.length + 1, margins: { left: 108, right: 108 }, shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F2F5FA' }, children: [new Paragraph({ keepNext: true, children: [t(g.section, { size: 22, bold: true })] })] })] })); }
    const fusion = g.taches.length > 1 ? (k ? 'suite' as const : 'debut' as const) : undefined;
    rangs.push(new TableRow({ cantSplit: true, children: [cellule(k ? '' : String(n + 1), NUMERO, { centre: true, fusion }), ...d.colonnes.map((c, i) => cellule(valeur(c, x, g.activite), l[i], c.cle === 'activite' ? { fusion } : {}))] }));
  }));
  const trait = { style: BorderStyle.SINGLE, size: 4, color: '000000' };
  return Packer.toBuffer(new Word({
    creator: '', title: `${avant}${d.nom}`, styles: { default: { document: { run: { font: POLICE, size: 24 } } } },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838, orientation: PageOrientation.LANDSCAPE }, margin: { top: 2.5 * CM, bottom: 2.5 * CM, left: 2.5 * CM, right: 2.5 * CM } } },
      children: [
        ...d.entete.map(e => new Paragraph({ spacing: { after: 160 }, children: [t(e, { size: 28, ...fort })] })),
        new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 160, after: 160, line: 360 }, children: [t(avant, { size: 26, ...fort }), t(d.nom.toUpperCase(), { size: 26, color: rouge, ...fort }), ...(apres ? [t(apres, { size: 26, ...fort })] : [])] }),
        new Table({ width: { size: LARGEUR, type: WidthType.DXA }, indent: { size: -856, type: WidthType.DXA }, layout: TableLayoutType.FIXED, columnWidths: [NUMERO, ...l], borders: { top: trait, bottom: trait, left: trait, right: trait, insideHorizontal: trait, insideVertical: trait }, rows: rangs }),
        new Paragraph({ spacing: { before: 320, after: 160 }, indent: { left: 6372 }, alignment: AlignmentType.CENTER, keepNext: true, children: [t(d.signature)] }),
        new Paragraph({ indent: { left: 6372 }, alignment: AlignmentType.CENTER, children: [t(d.signataire ?? d.nom, { bold: true, color: rouge })] }),
      ],
    }],
  }));
}

const RESSOURCES = process.env.RESSOURCES ?? import.meta.dirname;
export function versPdf(d: Document): Promise<Buffer> {
  return new Promise((ok, non) => {
    const pdf = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 0, bufferPages: true, lang: 'fr-FR', info: { Title: `${coupe(d.titre.replaceAll('{periode}', d.periode))[0]}${d.nom}` } }), morceaux: Buffer[] = [];
    pdf.on('data', m => morceaux.push(m)); pdf.on('end', () => ok(Buffer.concat(morceaux))); pdf.on('error', non);
    pdf.registerFont('n', join(RESSOURCES, 'polices/Poppins-Light.ttf')); pdf.registerFont('g', join(RESSOURCES, 'polices/Poppins-SemiBold.ttf'));
    const W = pdf.page.width, H = pdf.page.height, G = 28, T = W - 2 * G, BAS = H - 42, NUM = 28, P = 5, l = parts(d.colonnes, T - NUM), x = l.map((_, i) => G + NUM + l.slice(0, i).reduce((a, b) => a + b, 0)); let y = 50;
    for (const e of d.entete) { pdf.font('g').fontSize(13).fillColor('#000').text(e, 71, y, { underline: true, width: W - 142 }); y = pdf.y + 5; }
    const [avant, apres] = coupe(d.titre.replaceAll('{periode}', d.periode)), nom = d.nom.toUpperCase(); let corps = 12.5; y += 12; pdf.font('g');
    while (corps > 9 && pdf.fontSize(corps).widthOfString(avant + nom + apres) > T) corps -= 0.5;
    const large = pdf.fontSize(corps).widthOfString(avant + nom + apres);
    if (large <= T) { let u = (W - large) / 2; for (const [s, c] of [[avant, '#000'], [nom, d.couleurNom], [apres, '#000']] as const) if (s) { pdf.fillColor(c).text(s, u, y, { underline: true, lineBreak: false }); u += pdf.widthOfString(s); } y += corps * 1.5; }
    else { pdf.fillColor('#000').text(avant, G, y, { underline: true, width: T, align: 'center' }); y = pdf.y; pdf.fillColor(d.couleurNom).text(nom + apres, G, y, { underline: true, width: T, align: 'center' }); y = pdf.y; }
    y += 14;
    const mesure = (s: string, w: number, f = 'n') => pdf.font(f).fontSize(10).heightOfString(s || ' ', { width: w - 2 * P });
    const cadre = (cx: number, cy: number, w: number, h: number) => pdf.rect(cx, cy, w, h).lineWidth(0.6).strokeColor('#000').stroke();
    const entete = () => {
      const h = Math.max(...d.colonnes.map((c, i) => mesure(c.libelle, l[i], 'g'))) + 2 * P; pdf.rect(G, y, T, h).fill(d.couleurEntete); cadre(G, y, NUM, h); pdf.font('g').fontSize(10).fillColor('#000').text('N°', G, y + P, { width: NUM, align: 'center' });
      d.colonnes.forEach((c, i) => { cadre(x[i], y, l[i], h); pdf.font('g').fontSize(10).fillColor('#000').text(c.libelle, x[i] + P, y + P, { width: l[i] - 2 * P, align: 'center' }); }); y += h;
    };
    const page = () => { pdf.addPage({ size: 'A4', layout: 'landscape', margin: 0 }); y = 42; entete(); };
    entete();
    let section: string | undefined;
    d.lignes.forEach((g, n) => {
      if (g.section && g.section !== section) { section = g.section; if (y + 60 > BAS) page(); const h = mesure(section, T, 'g') + 2 * P; pdf.rect(G, y, T, h).fill('#F2F5FA'); cadre(G, y, T, h); pdf.font('g').fontSize(10).fillColor('#000').text(section, G + P + 2, y + P, { width: T - 2 * P }); y += h; }
      const ia = d.colonnes.findIndex(c => c.cle === 'activite'), hauteurs = g.taches.map(t => Math.max(16, ...d.colonnes.map((c, i) => c.cle === 'activite' ? 0 : mesure(valeur(c, t, g.activite), l[i]))) + 2 * P), ha = ia < 0 ? 0 : mesure(g.activite, l[ia]) + 2 * P;
      const total = hauteurs.reduce((a, b) => a + b, 0); if (ha > total) hauteurs[hauteurs.length - 1] += ha - total;
      // Une activité garde ses tâches ensemble ; si elle dépasse une page, son nom est répété à la page suivante.
      for (let k = 0; k < g.taches.length;) {
        const reste = hauteurs.slice(k).reduce((a, b) => a + b, 0); if (y + reste > BAS && (y > 90 || y + hauteurs[k] > BAS) && (reste < BAS - 90 || y + hauteurs[k] > BAS)) page();
        const haut = y; let fait = 0;
        do { const h = hauteurs[k]; d.colonnes.forEach((c, i) => { if (c.cle === 'activite') return; cadre(x[i], y, l[i], h); pdf.font('n').fontSize(10).fillColor('#000').text(valeur(c, g.taches[k], g.activite), x[i] + P, y + P, { width: l[i] - 2 * P, height: BAS - y }); }); y += h; k++; fait++; } while (k < g.taches.length && y + hauteurs[k] <= BAS);
        cadre(G, haut, NUM, y - haut); pdf.font('n').fontSize(10).fillColor('#000').text(String(n + 1), G, haut + P, { width: NUM, align: 'center' });
        if (ia >= 0) { cadre(x[ia], haut, l[ia], y - haut); pdf.font('n').fontSize(10).text(g.activite + (fait < k ? ' (suite)' : ''), x[ia] + P, haut + P, { width: l[ia] - 2 * P }); }
      }
    });
    if (y + 70 > H - 20) { pdf.addPage({ size: 'A4', layout: 'landscape', margin: 0 }); y = 30; }
    y += 24; pdf.font('n').fontSize(11).fillColor('#000').text(d.signature, W / 2, y, { width: W / 2 - G, align: 'center' }); y = pdf.y + 8; pdf.font('g').fillColor(d.couleurNom).text(d.signataire ?? d.nom, W / 2, y, { width: W / 2 - G, align: 'center' });
    const pages = pdf.bufferedPageRange().count; if (pages > 1) for (let i = 0; i < pages; i++) { pdf.switchToPage(i); pdf.font('n').fontSize(8).fillColor('#555').text(`Page ${i + 1} sur ${pages}`, G, H - 28, { width: T, align: 'right', lineBreak: false }); }
    pdf.end();
  });
}
