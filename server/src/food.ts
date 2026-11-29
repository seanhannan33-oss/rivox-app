// Food lookup for the Fuel log: search by name (USDA FoodData Central) and by
// barcode (Open Food Facts, then USDA). Both are public nutrition databases.
// Nothing about the member is sent to either: only the search words or the barcode.

export interface Macros {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface FoodItem {
  id: string;
  name: string;
  /** Empty for plain foods like "Chicken breast". */
  brand: string;
  /** Per 100 g (or 100 ml for drinks). */
  per100: Macros;
  /** One serving, when the source says what that is. */
  serving: { grams: number; label: string } | null;
}

export interface FoodLookup {
  /** Null when name search isn't set up. */
  search(query: string): Promise<FoodItem[]>;
  barcode(code: string): Promise<FoodItem | null>;
}

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : 0;
};
const round1 = (n: number) => Math.round(n * 10) / 10;
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** "CHEDDAR CHEESE" -> "Cheddar cheese". Leaves mixed-case names alone. */
export function tidyName(raw: string): string {
  const t = raw.replace(/\s+/g, " ").trim();
  if (t.length < 2 || t !== t.toUpperCase()) return t;
  return t.charAt(0) + t.slice(1).toLowerCase();
}

/** Calories that can't be right for the macros (a data-entry slip) are worked out from the macros instead. */
function macros(kcal: number, protein: number, carbs: number, fat: number): Macros {
  const fromMacros = protein * 4 + carbs * 4 + fat * 9;
  const sane = kcal > 0 && kcal <= 950;
  return { kcal: Math.round(sane ? kcal : Math.min(950, fromMacros)), protein: round1(protein), carbs: round1(carbs), fat: round1(fat) };
}

// ---------- USDA FoodData Central ----------

interface UsdaNutrient {
  nutrientId?: number;
  nutrientNumber?: string;
  unitName?: string;
  value?: number;
}
interface UsdaFood {
  fdcId?: number;
  description?: string;
  dataType?: string;
  brandOwner?: string | null;
  brandName?: string | null;
  gtinUpc?: string | null;
  servingSize?: number | null;
  servingSizeUnit?: string | null;
  householdServingFullText?: string | null;
  foodNutrients?: UsdaNutrient[];
}

/** USDA search results list nutrients per 100 g. Energy comes under a few different IDs depending on the dataset. */
export function fromUsda(f: UsdaFood): FoodItem | null {
  const name = tidyName(clean(f.description, 80));
  if (!f.fdcId || !name) return null;
  const by = (ids: number[], numbers: string[]) => {
    const hit = (f.foodNutrients ?? []).find(
      (n) => (n.nutrientId !== undefined && ids.includes(n.nutrientId)) || (n.nutrientNumber !== undefined && numbers.includes(n.nutrientNumber)),
    );
    return hit ? { value: num(hit.value), unit: (hit.unitName ?? "").toUpperCase() } : null;
  };
  const energy =
    (f.foodNutrients ?? [])
      .filter((n) => [1008, 2047, 2048].includes(n.nutrientId ?? -1) || ["208", "957", "958"].includes(n.nutrientNumber ?? ""))
      .find((n) => (n.unitName ?? "").toUpperCase() === "KCAL") ?? null;
  const protein = by([1003], ["203"])?.value ?? 0;
  const fat = by([1004], ["204"])?.value ?? 0;
  const carbs = by([1005], ["205"])?.value ?? 0;
  const per100 = macros(num(energy?.value), protein, carbs, fat);
  if (per100.kcal === 0 && protein === 0 && carbs === 0 && fat === 0) return null; // nothing useful to log

  const unit = (f.servingSizeUnit ?? "").toLowerCase();
  const size = num(f.servingSize);
  const serving =
    size > 0 && size <= 2000 && ["g", "grm", "ml", "mlt"].includes(unit)
      ? { grams: round1(size), label: clean(f.householdServingFullText, 40).toLowerCase() || `${round1(size)} ${unit.startsWith("m") ? "ml" : "g"}` }
      : null;
  return { id: `usda:${f.fdcId}`, name, brand: tidyName(clean(f.brandName || f.brandOwner, 40)), per100, serving };
}

/** Plain foods first (chicken breast before a branded chicken product), each group in USDA's own relevance order. */
export function rankUsda(foods: UsdaFood[]): FoodItem[] {
  const generic = (f: UsdaFood) => (f.dataType === "Branded" ? 1 : 0);
  const seen = new Set<string>();
  const out: FoodItem[] = [];
  for (const f of [...foods].sort((a, b) => generic(a) - generic(b))) {
    const item = fromUsda(f);
    if (!item) continue;
    const key = `${item.name.toLowerCase()}|${item.brand.toLowerCase()}`;
    if (seen.has(key)) continue; // the same product is often listed many times
    seen.add(key);
    out.push(item);
  }
  return out.slice(0, 25);
}

// ---------- Open Food Facts ----------

interface OffProduct {
  product_name?: string;
  brands?: string;
  serving_size?: string;
  serving_quantity?: number | string;
  nutriments?: Record<string, unknown>;
}

export function fromOff(code: string, p: OffProduct | undefined): FoodItem | null {
  const name = tidyName(clean(p?.product_name, 80));
  const n = p?.nutriments ?? {};
  if (!name) return null;
  const kcal = num(n["energy-kcal_100g"]) || num(n["energy_100g"]) / 4.184; // some entries only have kilojoules
  const protein = num(n["proteins_100g"]);
  const carbs = num(n["carbohydrates_100g"]);
  const fat = num(n["fat_100g"]);
  if (kcal === 0 && protein === 0 && carbs === 0 && fat === 0) return null;
  const grams = num(p?.serving_quantity);
  const serving = grams > 0 && grams <= 2000 ? { grams: round1(grams), label: clean(p?.serving_size, 40).toLowerCase() || `${round1(grams)} g` } : null;
  const brand = tidyName(clean((p?.brands ?? "").split(",")[0], 40));
  return { id: `off:${code}`, name, brand, per100: macros(kcal, protein, carbs, fat), serving };
}

/** UPC and EAN barcodes are 8 to 14 digits. */
export function isBarcode(code: string): boolean {
  return /^\d{8,14}$/.test(code);
}

export function cleanQuery(raw: string): string {
  return raw.replace(/[^\p{L}\p{N} %&'.,-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60);
}

const TIMEOUT_MS = 8000;
const CACHE_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX = 800;

/** Remembers answers for a day so popular foods don't use up the USDA hourly allowance. */
class Cache<T> {
  private readonly map = new Map<string, { at: number; value: T }>();
  constructor(private readonly now: () => number) {}
  get(key: string): T | undefined {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    if (this.now() - hit.at > CACHE_MS) {
      this.map.delete(key);
      return undefined;
    }
    return hit.value;
  }
  set(key: string, value: T) {
    if (this.map.size >= CACHE_MAX) this.map.delete(this.map.keys().next().value as string);
    this.map.set(key, { at: this.now(), value });
  }
}

export class PublicFoodLookup implements FoodLookup {
  private readonly searches: Cache<FoodItem[]>;
  private readonly codes: Cache<FoodItem | null>;

  constructor(
    private readonly usdaKey: string,
    private readonly userAgent: string,
    private readonly doFetch: typeof fetch = fetch,
    now: () => number = Date.now,
  ) {
    this.searches = new Cache(now);
    this.codes = new Cache(now);
  }

  private async usda(body: Record<string, unknown>): Promise<UsdaFood[]> {
    const res = await this.doFetch(`https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(this.usdaKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`USDA responded ${res.status}.`);
    const data = (await res.json()) as { foods?: UsdaFood[] };
    return Array.isArray(data.foods) ? data.foods : [];
  }

  async search(query: string): Promise<FoodItem[]> {
    const q = cleanQuery(query).toLowerCase();
    if (q.length < 2) return [];
    const cached = this.searches.get(q);
    if (cached) return cached;
    const foods = await this.usda({ query: q, dataType: ["Foundation", "SR Legacy", "Survey (FNDDS)", "Branded"], pageSize: 50, requireAllWords: true });
    const items = rankUsda(foods);
    this.searches.set(q, items);
    return items;
  }

  async barcode(code: string): Promise<FoodItem | null> {
    if (!isBarcode(code)) return null;
    const cached = this.codes.get(code);
    if (cached !== undefined) return cached;

    let item: FoodItem | null = null;
    try {
      const res = await this.doFetch(
        `https://world.openfoodfacts.org/api/v2/product/${code}?fields=product_name,brands,nutriments,serving_size,serving_quantity`,
        { headers: { "User-Agent": this.userAgent }, signal: AbortSignal.timeout(TIMEOUT_MS) },
      );
      if (res.ok) {
        const data = (await res.json()) as { status?: number; product?: OffProduct };
        if (data.status === 1) item = fromOff(code, data.product);
      }
    } catch (err) {
      console.error("Open Food Facts lookup failed:", err);
    }

    // Not there, or no nutrition on it: US packaged foods are often in USDA under the same barcode.
    if (!item) {
      const bare = code.replace(/^0+/, "");
      const foods = await this.usda({ query: code, dataType: ["Branded"], pageSize: 10 });
      const match = foods.find((f) => (f.gtinUpc ?? "").replace(/^0+/, "") === bare);
      item = match ? fromUsda(match) : null;
    }
    this.codes.set(code, item);
    return item;
  }
}
