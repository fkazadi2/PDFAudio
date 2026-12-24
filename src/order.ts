import type { Line } from './text'

const middle = ({ box }: Line) => box.y + box.h / 2
export const sameRow = (a: Line, b: Line) => Math.abs(middle(a) - middle(b)) < Math.max(a.box.h, b.box.h) / 2

/** `a` doit-elle être lue avant `b` ? Vrai si elle est au-dessus, ou à gauche sur la même rangée. */
function precedes(a: Line, b: Line): boolean {
  if (sameRow(a, b)) return a.box.x + a.box.w / 2 < b.box.x + b.box.w / 2
  const overlap = Math.min(a.box.x + a.box.w, b.box.x + b.box.w) - Math.max(a.box.x, b.box.x)
  return overlap > 0 && middle(a) < middle(b)
}

/** `a` est-elle le numéro ou la puce de `b`, placée juste à sa droite ? */
export function isLabelOf(a: Line, b: Line): boolean {
  const space = b.box.x - (a.box.x + a.box.w)
  return a.box.w < a.box.h * 3 && sameRow(a, b) && space > 0 && space < a.box.h * 3
}

/**
 * Remet les lignes dans l'ordre de lecture. Un PDF peut enregistrer ses listes ou ses numéros
 * après le reste. L'ordre d'origine est gardé tant qu'il ne saute rien au-dessus, ce qui
 * préserve les colonnes et les cellules de tableau.
 */
export function readingOrder(lines: Line[]): Line[] {
  const before = lines.map((b) => lines.flatMap((a, i) => (a !== b && precedes(a, b) ? [i] : [])))
  const done = new Set<number>()
  const ordered: Line[] = []
  let next = 0
  while (ordered.length < lines.length) {
    const isReady = (i: number) => i < lines.length && !done.has(i) && before[i].every((j) => done.has(j))
    if (!isReady(next)) {
      const left = lines.map((_, i) => i).filter((i) => !done.has(i))
      const ready = left.filter(isReady)
      // Sans candidat (lignes qui se chevauchent), on prend simplement la plus haute.
      next = (ready.length ? ready : left).reduce((a, b) => (middle(lines[b]) < middle(lines[a]) ? b : a))
    }
    done.add(next)
    ordered.push(lines[next])
    // Un numéro ou une puce entraîne aussitôt le texte placé à sa droite.
    const labelled = lines.findIndex((l, i) => isReady(i) && isLabelOf(lines[next], l))
    next = labelled >= 0 ? labelled : next + 1
  }
  return ordered
}
