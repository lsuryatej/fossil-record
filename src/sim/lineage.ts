export interface LineageRec {
  id: number;
  parent: number;
  gen: number;
  species: number;
  born: number;
  died: number; // sim time, -1 while alive
  kids: number; // recorded children still in the book
  size: number;
  diet: number;
  hue: number;
}

/** Ancestry records. A record is dropped once its creature is dead and has no recorded descendants. */
export class Lineage {
  readonly recs = new Map<number, LineageRec>();

  add(rec: LineageRec): void {
    this.recs.set(rec.id, rec);
    const p = this.recs.get(rec.parent);
    if (p) p.kids++;
  }

  markDead(id: number, time: number): void {
    let rec = this.recs.get(id);
    if (!rec) return;
    rec.died = time;
    while (rec && rec.died >= 0 && rec.kids === 0) {
      this.recs.delete(rec.id);
      const p = this.recs.get(rec.parent);
      if (p) p.kids--;
      rec = p;
    }
  }

  /** Ancestor chain from the creature up to the oldest recorded ancestor. */
  chain(id: number, max = 400): LineageRec[] {
    const out: LineageRec[] = [];
    let rec = this.recs.get(id);
    while (rec && out.length < max) {
      out.push(rec);
      rec = this.recs.get(rec.parent);
    }
    return out;
  }

  children(id: number, max = 24): LineageRec[] {
    const out: LineageRec[] = [];
    for (const rec of this.recs.values()) {
      if (rec.parent === id) {
        out.push(rec);
        if (out.length >= max) break;
      }
    }
    return out;
  }
}
