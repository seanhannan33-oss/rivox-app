import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanQuery, fromOff, fromUsda, isBarcode, PublicFoodLookup, rankUsda, tidyName } from "../src/food.ts";

const nutrient = (nutrientId: number, value: number, unitName = "G") => ({ nutrientId, value, unitName });
const cheddar = {
  fdcId: 328637,
  description: "Cheese, cheddar",
  dataType: "SR Legacy",
  foodNutrients: [nutrient(1003, 24.9), nutrient(1004, 33.31), nutrient(1005, 1.28), nutrient(1008, 403, "KCAL")],
};
const bar = {
  fdcId: 99,
  description: "PROTEIN BAR, CHOCOLATE",
  dataType: "Branded",
  brandOwner: "ACME FOODS",
  gtinUpc: "0012345678905",
  servingSize: 60,
  servingSizeUnit: "g",
  householdServingFullText: "1 BAR",
  foodNutrients: [nutrient(1003, 33.3), nutrient(1004, 11.7), nutrient(1005, 36.7), nutrient(1008, 367, "KCAL")],
};

test("USDA foods become per-100g items with a serving when one is given", () => {
  assert.deepEqual(fromUsda(cheddar), { id: "usda:328637", name: "Cheese, cheddar", brand: "", per100: { kcal: 403, protein: 24.9, carbs: 1.3, fat: 33.3 }, serving: null });
  assert.deepEqual(fromUsda(bar), {
    id: "usda:99",
    name: "Protein bar, chocolate",
    brand: "Acme foods",
    per100: { kcal: 367, protein: 33.3, carbs: 36.7, fat: 11.7 },
    serving: { grams: 60, label: "1 bar" },
  });
  // Foundation foods list energy under a different ID, and sometimes in kilojoules too.
  const foundation = { fdcId: 5, description: "Chicken breast", foodNutrients: [nutrient(1003, 22.5), nutrient(1008, 502, "kJ"), nutrient(2047, 120, "KCAL")] };
  assert.equal(fromUsda(foundation)!.per100.kcal, 120);
  // No calories listed: work them out from the macros.
  assert.equal(fromUsda({ fdcId: 6, description: "Mystery", foodNutrients: [nutrient(1003, 10), nutrient(1005, 10), nutrient(1004, 10)] })!.per100.kcal, 170);
  assert.equal(fromUsda({ fdcId: 7, description: "Water", foodNutrients: [] }), null);
  assert.equal(fromUsda({ description: "No id" }), null);
});

test("plain foods rank ahead of branded ones, and repeats are dropped", () => {
  const out = rankUsda([bar, { ...bar, fdcId: 100 }, cheddar]);
  assert.deepEqual(out.map((f) => f.id), ["usda:328637", "usda:99"]);
});

test("Open Food Facts products, including ones with only kilojoules", () => {
  const item = fromOff("3017620422003", {
    product_name: "Nutella",
    brands: "Ferrero, Nutella",
    serving_size: "15 g",
    serving_quantity: "15",
    nutriments: { "energy-kcal_100g": 539, proteins_100g: 6.3, carbohydrates_100g: 57.5, fat_100g: 30.9 },
  });
  assert.deepEqual(item, { id: "off:3017620422003", name: "Nutella", brand: "Ferrero", per100: { kcal: 539, protein: 6.3, carbs: 57.5, fat: 30.9 }, serving: { grams: 15, label: "15 g" } });
  assert.equal(fromOff("1", { product_name: "Juice", nutriments: { energy_100g: 188, carbohydrates_100g: 10.5 } })!.per100.kcal, 45);
  assert.equal(fromOff("1", { product_name: "", nutriments: { proteins_100g: 5 } }), null);
  assert.equal(fromOff("1", { product_name: "Empty", nutriments: {} }), null);
});

test("names, queries and barcodes are cleaned up", () => {
  assert.equal(tidyName("GREEK  YOGURT"), "Greek yogurt");
  assert.equal(tidyName("Greek Yogurt"), "Greek Yogurt");
  assert.equal(cleanQuery("  chicken <b>breast</b>; DROP "), "chicken b breast b DROP");
  assert.equal(isBarcode("012345678905"), true);
  assert.equal(isBarcode("12345"), false);
  assert.equal(isBarcode("0123456789ab"), false);
});

function fakeWeb(off: unknown, usdaFoods: unknown[]) {
  const calls: string[] = [];
  const doFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("openfoodfacts")) {
      calls.push(`off ${(init!.headers as Record<string, string>)["User-Agent"]}`);
      return new Response(JSON.stringify(off), { status: 200 });
    }
    calls.push(`usda ${String(init!.body)}`);
    return new Response(JSON.stringify({ foods: usdaFoods }), { status: 200 });
  }) as typeof fetch;
  return { calls, doFetch };
}

test("search asks USDA once, then answers repeats from memory for a day", async () => {
  let t = 0;
  const { calls, doFetch } = fakeWeb({}, [cheddar]);
  const lookup = new PublicFoodLookup("KEY", "RivoxApp/1.0", doFetch, () => t);
  assert.equal((await lookup.search("Cheddar")).length, 1);
  assert.equal((await lookup.search(" cheddar ")).length, 1);
  assert.equal(calls.length, 1);
  assert.match(calls[0]!, /"query":"cheddar"/);
  t += 25 * 3_600_000;
  await lookup.search("cheddar");
  assert.equal(calls.length, 2);
  assert.deepEqual(await lookup.search("c"), []); // too short to bother anyone with
});

test("a barcode tries Open Food Facts first, then USDA by the same code", async () => {
  const hit = fakeWeb({ status: 1, product: { product_name: "Nutella", nutriments: { proteins_100g: 6.3 } } }, []);
  const a = new PublicFoodLookup("KEY", "RivoxApp/1.0 (https://rivoxlabs.com)", hit.doFetch);
  assert.equal((await a.barcode("3017620422003"))!.name, "Nutella");
  assert.deepEqual(hit.calls, ["off RivoxApp/1.0 (https://rivoxlabs.com)"]);

  const miss = fakeWeb({ status: 0 }, [bar]);
  const b = new PublicFoodLookup("KEY", "RivoxApp/1.0", miss.doFetch);
  assert.equal((await b.barcode("012345678905"))!.id, "usda:99"); // leading zeros differ between the two
  assert.equal(miss.calls.length, 2);
  await b.barcode("012345678905");
  assert.equal(miss.calls.length, 2); // remembered

  const none = fakeWeb({ status: 0 }, []);
  assert.equal(await new PublicFoodLookup("KEY", "x", none.doFetch).barcode("999999999999"), null);
  assert.equal(await new PublicFoodLookup("KEY", "x", none.doFetch).barcode("nope"), null);
});
