import type { SpeciesRec } from '../sim/species'

const START = ['Ver', 'Mor', 'Kal', 'Lun', 'Tam', 'Orn', 'Zan', 'Phol', 'Thal', 'Bren', 'Sol', 'Wyr', 'Gav', 'Ner', 'Dax', 'Ilm', 'Rud', 'Cael', 'Hesp', 'Quor']
const MIDDLE = ['a', 'o', 'i', 'e', 'u']
const END = ['cephalus', 'pus', 'therium', 'ops', 'saurus', 'don', 'ceras', 'nyx', 'gnathus', 'dromeus', 'phagus', 'pelta']
const PLAIN = ['vulgaris', 'medius', 'novus', 'similis', 'alter', 'errans', 'tacitus', 'constans', 'hesternus', 'ultimus', 'mirus', 'dubius', 'simplex', 'levis', 'rufus', 'priscus']

/**
 * Names in the old style. The genus follows descent: a species keeps its parent's genus until it has changed its way of
 * eating or drifted three splits away. The second word describes what set it apart from its parent.
 */
export function nameAll(list: SpeciesRec[]): Map<number, string> {
  const out = new Map<number, string>(), genus = new Map<number, { word: string; depth: number; hunts: boolean }>()
  const used = new Set<string>(), genera = new Set<string>()
  const byId = new Map(list.map((s) => [s.id, s]))
  const coin = (n: number) => {
    for (let k = n; ; k++) {
      const w = START[(k * 7) % START.length] + MIDDLE[(k * 3) % MIDDLE.length] + END[(k * 5) % END.length]
      if (!genera.has(w)) { genera.add(w); return w }
    }
  }
  for (const s of list) {
    const p = byId.get(s.parent), from = genus.get(s.parent), hunts = s.diet > 0.35
    const g = !from || from.hunts !== hunts || from.depth >= 2 ? { word: coin(s.id), depth: 0, hunts } : { word: from.word, depth: from.depth + 1, hunts }
    genus.set(s.id, g)
    const base = p ?? { size: 0.35, speed: 0.35, sense: 0.4, therm: 0.6, diet: 0.1 }
    const shifts: [number, string[]][] = [
      [s.size - base.size, ['magnus', 'gigas', 'robustus']], [base.size - s.size, ['parvus', 'minimus', 'gracilis']],
      [s.speed - base.speed, ['celer', 'volans', 'agilis']], [base.speed - s.speed, ['tardus', 'lentus', 'placidus']],
      [s.sense - base.sense, ['vigilans', 'oculeus', 'attentus']], [base.sense - s.sense, ['caecus', 'obtusus', 'surdus']],
      [s.therm - base.therm, ['torridus', 'aestivus', 'meridianus']], [base.therm - s.therm, ['borealis', 'glacialis', 'hibernus']],
      [s.diet - base.diet - 0.03, ['ferox', 'rapax', 'vorax']],
    ]
    shifts.sort((a, b) => b[0] - a[0])
    const words = [...shifts.filter((x) => x[0] > 0.035).slice(0, 2).flatMap((x) => x[1]), ...PLAIN.slice(s.id % PLAIN.length), ...PLAIN]
    const word = words.find((w) => !used.has(`${g.word} ${w}`)) ?? `sp. ${s.id}`
    used.add(`${g.word} ${word}`)
    out.set(s.id, `${g.word} ${word}`)
  }
  return out
}
