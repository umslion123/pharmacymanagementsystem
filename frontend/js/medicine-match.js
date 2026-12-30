// Finding the saved medicine that a pack's printed text is talking about (used by Scan to Sell when a barcode cannot
// be read or is not in the records). Pure functions, no browser needed.
//
// The text on a pack is only a clue, so the result is a short RANKED LIST for the pharmacist to confirm with one
// tap. It is never added to a bill by itself.

// Words that describe the form or the standard, not the brand: dropped before names are compared.
const FILLER = new Set(['mg', 'mcg', 'ug', 'g', 'iu', 'ml', 'tablet', 'tablets', 'tab', 'tabs', 'capsule', 'capsules', 'cap', 'caps', 'syrup', 'suspension', 'injection', 'cream', 'ointment', 'drops', 'drop', 'gel', 'bp', 'usp', 'ip', 'film', 'coated', 'film-coated', 'for', 'oral', 'and', 'the']);

/** "Augmentin 625 mg" -> ['augmentin', '625'] */
export function words(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9.\s%/-]/g, ' ')
    .split(/[\s/-]+/)
    .map((w) => w.replace(/^[.%]+|[.%]+$/g, ''))
    .filter((w) => w && !FILLER.has(w) && (w.length > 1 || /\d/.test(w)));
}

/** "500 mg" / "500mg" / "0.5 g" -> "500mg" (null when there is no amount with a unit). */
export function strengthKey(text) {
  const m = /(\d+(?:[.,]\d+)?)\s*(mg|mcg|µg|ug|g|iu|ml|%)/i.exec(String(text ?? ''));
  if (!m) return null;
  const unit = m[2].toLowerCase().replace('µg', 'mcg').replace('ug', 'mcg');
  return `${Number(m[1].replace(',', '.'))}${unit}`;
}

/** What to ask the database: the first real word of the brand and of the generic name. */
export function searchTerms(values = {}) {
  const terms = [];
  const first = (text, min) => words(text).find((w) => /[a-z]/.test(w) && w.length >= min);
  const brand = first(values.name, 3);
  const generic = first(values.genericName, 4);
  if (brand) terms.push(brand);
  if (generic && generic !== brand) terms.push(generic);
  return terms;
}

/**
 * Ranks saved medicines against what was read from the pack.
 * values: { name, genericName, strength, manufacturer } (any may be missing)
 * candidates: medicine rows from the backend ({ id, name, genericName, strength, manufacturer, ... })
 * Returns [{ medicine, score, reason }] best first, only plausible ones (never more than 5).
 * `best` is set on the first item when it clearly beats the others.
 */
export function rankMatches(values = {}, candidates = []) {
  const ocrName = words(values.name);
  const ocrGeneric = words(values.genericName);
  const ocrStrength = strengthKey(values.strength) ?? strengthKey(values.name);
  const ocrMaker = words(values.manufacturer)[0];
  const ranked = [];
  for (const medicine of candidates) {
    const nameWords = words(medicine.name);
    const withStrength = [...nameWords, ...words(medicine.strength)];
    let score = 0;
    let reason = '';
    if (ocrName.length) {
      const share = ocrName.filter((w) => withStrength.includes(w)).length / ocrName.length; // how much of what was read is in this medicine
      const covers = nameWords.length > 0 && nameWords.every((w) => ocrName.includes(w)); // everything in this medicine's name was read
      if (covers && share === 1) { score += 65; reason = 'name matches'; }
      else if (covers) { score += 50; reason = 'name matches'; }
      else if (share === 1) { score += 45; reason = 'similar name'; } // for example "Panadol" read, "Panadol Extra" saved
      else if (nameWords[0] && ocrName.includes(nameWords[0])) { score += 35; reason = 'same brand'; }
      // "Augmentin 625": the number printed with the name picks the right strength
      const numbers = ocrName.filter((w) => /^\d+(\.\d+)?$/.test(w));
      if (score && numbers.length && words(medicine.strength).some((w) => numbers.includes(w))) score += 20;
    }
    const candGeneric = words(medicine.genericName);
    if (ocrGeneric.length && candGeneric.length && ocrGeneric.some((w) => candGeneric.includes(w))) {
      score += ocrName.length ? 15 : 40;
      reason = reason || 'same generic name';
    }
    if (!score) continue;
    const cs = strengthKey(medicine.strength);
    if (ocrStrength && cs) score += ocrStrength === cs ? 25 : -40;
    if (ocrMaker && words(medicine.manufacturer).includes(ocrMaker)) score += 5;
    if (score >= 35) ranked.push({ medicine, score, reason });
  }
  ranked.sort((a, b) => b.score - a.score || a.medicine.name.localeCompare(b.medicine.name));
  const top = ranked.slice(0, 5);
  if (top[0] && top[0].score >= 80 && (!top[1] || top[0].score - top[1].score >= 20)) top[0].best = true;
  return top;
}
