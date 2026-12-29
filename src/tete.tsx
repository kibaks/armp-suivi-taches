import type { ReactNode } from 'react';
/** Bandeau de page. Le toit bleu et le triangle rouge viennent du « A » du logo de l'ARMP. */
export function Tete({ titre, sous, outils, children }: { titre: string; sous?: ReactNode; outils?: ReactNode; children?: ReactNode }) {
  return <header className="tete"><svg className="toit" viewBox="0 0 420 220" aria-hidden="true"><path d="M150 0h58l150 220h-62z" /><path d="M104 74h60L66 220H4z" /><path className="tri" d="M214 146l52 74H162z" /></svg><div className="tete-c"><div><h1>{titre}</h1>{sous && <p>{sous}</p>}</div>{outils && <div className="navig">{outils}</div>}</div>{children}</header>;
}
