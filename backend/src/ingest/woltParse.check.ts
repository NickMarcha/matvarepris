// Run with: npx tsx src/ingest/woltParse.check.ts
// Cases are from real Wolt Market items seen 2026-12-18 (deck-assistant #180).
import assert from "node:assert/strict";
import { bestBefore, cleanTitle, comparePrice, eanFromGtin, isClearance } from "./woltParse.js";

assert.equal(eanFromGtin("07038010000065"), "7038010000065");
assert.equal(eanFromGtin("02386031000003"), "2386031000003");
assert.equal(eanFromGtin("00000070123456"), "70123456");
assert.equal(eanFromGtin("7038010000065"), "7038010000065");
assert.equal(eanFromGtin(""), null);
assert.equal(eanFromGtin("abc"), null);
assert.equal(eanFromGtin("00000000000000"), null);

assert.equal(isClearance("stopp-matsvinn-10", { name: "** Prior Kyllingfilet Strimler, 400 g" }), true);
assert.equal(isClearance("kampanjer-3", { name: "** Prior Kyllingfilet Strimler, 400 g" }), true);
assert.equal(isClearance("kylling-99", { name: "Prior Kyllingfilet Strimler, 400 g" }), false);
assert.equal(cleanTitle("** Prior Kyllingfilet Strimler, 400 g"), "Prior Kyllingfilet Strimler, 400 g");

assert.deepEqual(comparePrice({ unit_price: { base: 1, price: 12488, unit: "kilogram" } }), { price: 124.88, unit: "kg" });
assert.deepEqual(comparePrice({ unit_price: { base: 1, price: 2109, unit: "litre" } }), { price: 21.09, unit: "l" });
assert.deepEqual(comparePrice({ unit_price: { base: 1, price: 3990, unit: "piece" } }), { price: 39.9, unit: "stk" });
assert.equal(comparePrice({ unit_price: null }), null);
assert.equal(comparePrice({ unit_price: { base: 1, price: 100, unit: "furlong" } }), null);

assert.equal(bestBefore("Siste forbruksdag/Best før-dato: 21.12.2026.\n\nMortadell med tørkede tomater og kapers"), "2026-12-21");
assert.equal(bestBefore("Best før: 3.1.2027"), "2027-01-03");
assert.equal(bestBefore("Frukten og grønnsakene i posen er av ok kvalitet"), null);
assert.equal(bestBefore(null), null);

console.log("woltParse: ok");
