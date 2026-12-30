// Asks free public databases what a barcode is, for a barcode that is not in the pharmacy's own system yet.
// Only the barcode number leaves the browser. Everything returned is a SUGGESTION: the pharmacist checks it
// in the review dialog before anything is saved.
//
// Sources (all free, no key, no account):
//   openFDA drug labels   https://open.fda.gov   US drug labels, searched by the UPC printed on them
//   Open Products Facts   https://world.openproductsfacts.org   community database of everyday products
// Medicines sold only in Pakistan are often in neither, so "not found" is normal and not an error.
import { EXTERNAL_LOOKUP_TIMEOUT_MS } from './config.js';
import { dosageFormFrom, strengthFrom, titleCase } from './pack-text.js';

const FDA_URL = 'https://api.fda.gov/drug/label.json';
const OPF_URL = 'https://world.openproductsfacts.org/api/v2/product';

const first = (value) => (Array.isArray(value) ? value.find((v) => typeof v === 'string' && v.trim()) : value);
const clean = (value) => {
  const text = String(first(value) ?? '').replace(/\s+/g, ' ').trim();
  return text ? titleCase(text) : null;
};
const compact = (object) => Object.fromEntries(Object.entries(object).filter(([, v]) => v));

/** The different ways one barcode is written in US data: UPC-A (12) and EAN-13 (13). */
export function upcForms(code) {
  const digits = String(code ?? '').trim();
  if (!/^\d{8,14}$/.test(digits)) return [];
  const forms = new Set([digits]);
  const bare = digits.replace(/^0+/, '');
  for (const length of [12, 13]) if (bare.length <= length) forms.add(bare.padStart(length, '0'));
  return [...forms];
}

/** One openFDA label (or the whole answer) turned into the fields our forms use. */
export function normalizeOpenFda(json) {
  const label = json?.results?.[0];
  const o = label?.openfda;
  if (!label || !o) return null;
  const text = [label.active_ingredient, label.package_label_principal_display_panel, label.spl_product_data_elements].flat().filter(Boolean).join('\n');
  const found = compact({
    name: clean(o.brand_name),
    genericName: clean(o.generic_name) ?? clean(o.substance_name),
    manufacturer: clean(o.manufacturer_name),
    strength: strengthFrom(text),
    dosageForm: dosageFormFrom(text),
  });
  return found.name ? found : null;
}

/** An Open Products Facts answer. Brands are not manufacturers, so only the names are used. */
export function normalizeOpenProducts(json) {
  const p = json?.status === 1 || json?.product ? json.product : null;
  if (!p) return null;
  const found = compact({ name: clean(p.product_name), genericName: clean(p.generic_name) });
  return found.name ? found : null;
}

class NotFound extends Error {}

async function getJson(fetchImpl, url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, { signal: controller.signal, headers: { Accept: 'application/json' }, credentials: 'omit' });
    if (response.status === 404) throw new NotFound();
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

const PROVIDERS = [
  {
    name: 'openFDA',
    url: (forms) => `${FDA_URL}?search=${encodeURIComponent(`openfda.upc:(${forms.map((f) => `"${f}"`).join(' OR ')})`)}&limit=1`,
    normalize: normalizeOpenFda,
  },
  {
    name: 'Open Products Facts',
    url: (forms, code) => `${OPF_URL}/${encodeURIComponent(code)}.json?fields=product_name,generic_name`,
    normalize: normalizeOpenProducts,
  },
];

/**
 * Looks the barcode up in every source at the same time.
 * Returns { product, sources, reached, failed }:
 *   product  the fields found ({ name, genericName, manufacturer, strength, dosageForm }) or null,
 *   sources  the names of the databases that knew this barcode,
 *   reached  how many databases answered, failed how many could not be reached (offline, blocked, too slow).
 * It never throws: a database that is down simply counts as "failed".
 */
export async function lookupPublicDatabases(code, { fetchImpl = globalThis.fetch?.bind(globalThis), timeoutMs = EXTERNAL_LOOKUP_TIMEOUT_MS } = {}) {
  const forms = upcForms(code);
  if (!forms.length || !fetchImpl) return { product: null, sources: [], reached: 0, failed: 0, skipped: true };

  const results = await Promise.all(
    PROVIDERS.map(async (provider) => {
      try {
        const json = await getJson(fetchImpl, provider.url(forms, forms[0]), timeoutMs);
        return { provider: provider.name, reached: true, product: provider.normalize(json) };
      } catch (error) {
        return { provider: provider.name, reached: error instanceof NotFound, product: null };
      }
    }),
  );

  const hits = results.filter((r) => r.product);
  const product = hits.length ? Object.assign({}, ...hits.map((h) => h.product).reverse()) : null; // first source wins per field
  return {
    product,
    sources: hits.map((h) => h.provider),
    reached: results.filter((r) => r.reached).length,
    failed: results.filter((r) => !r.reached).length,
  };
}
