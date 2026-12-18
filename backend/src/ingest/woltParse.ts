import type { WoltItem } from "./woltClient.js";

// Pure parsing of Wolt items, kept apart from the ingest so
// woltParse.check.ts can run it without a database.

// Wolt gives GTIN-14 with leading zeros ("07038010000065"). ngdata and
// Kassalapp key on EAN-13 or EAN-8, so strip the padding back to that.
export function eanFromGtin(gtin: string | null | undefined): string | null {
  if (!gtin || !/^[0-9]{8,14}$/.test(gtin)) return null;
  const digits = gtin.replace(/^0+/, "");
  if (digits.length === 0) return null;
  return digits.length <= 8 ? digits.padStart(8, "0") : digits.padStart(13, "0");
}

// Clearance at Wolt Market is the "Stopp matsvinn" category, and its item
// names start with "**". Either marks it; the name alone also catches a
// clearance item that shows up in a campaign category too.
export function isClearance(categorySlug: string, item: Pick<WoltItem, "name">): boolean {
  return categorySlug.startsWith("stopp-matsvinn") || item.name.trimStart().startsWith("**");
}

export function cleanTitle(name: string): string {
  return name.replace(/^\s*\*+\s*/, "").trim();
}

const UNITS: Record<string, string> = { kilogram: "kg", litre: "l", piece: "stk" };

// kr per kg/l/stk, in the units ngdata uses, so offers compare directly.
export function comparePrice(item: Pick<WoltItem, "unit_price">): { price: number; unit: string } | null {
  const u = item.unit_price;
  if (!u || !u.price || u.price <= 0) return null;
  const unit = UNITS[u.unit];
  if (!unit) return null;
  const base = u.base > 0 ? u.base : 1;
  return { price: Math.round((u.price / 100 / base) * 100) / 100, unit };
}

export function kr(ore: number | null | undefined): number | null {
  return ore === null || ore === undefined ? null : Math.round(ore) / 100;
}

// Clearance descriptions open with the date:
// "Siste forbruksdag/Best før-dato: 21.12.2026."
export function bestBefore(description: string | null | undefined): string | null {
  if (!description) return null;
  const m = description.match(/(?:best\s*før|siste\s+forbruksdag)[^:\n]*:\s*(\d{1,2})\.(\d{1,2})\.(\d{4})/i);
  if (!m) return null;
  const [, d, mo, y] = m;
  const day = Number(d);
  const month = Number(mo);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function isSoldOut(item: Pick<WoltItem, "disabled_info">): boolean {
  return item.disabled_info !== null && item.disabled_info !== undefined;
}
