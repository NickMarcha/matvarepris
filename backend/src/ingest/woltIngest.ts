import { pool } from "../db/pool.js";
import { WOLT_VENUES, type WoltVenue } from "../chains.js";
import type { IngestSummary } from "./ingestChain.js";
import { fetchCategoryPage, fetchCategoryTree, sleep, WOLT_DELAY_MS, type WoltCategory, type WoltItem } from "./woltClient.js";
import { bestBefore, cleanTitle, comparePrice, eanFromGtin, isClearance, isSoldOut, kr } from "./woltParse.js";

// Shelf prices and clearance from the Wolt venues in chains.ts
// (deck-assistant #180). Shelf items become products rows of the venue's
// chain, with price_history like the other sources. Clearance items go to
// clearance_offers only; see migration 0010 for why.
//
// Wolt rows carry title, price, unit price, offer and stock. No nutrition,
// brand or images: those come from the ngdata row or the catalog lookup for
// the same EAN, and nutritionCrawler only crawls source = 'ngdata'.

const CLEARANCE_KEEP_DAYS = 90;

interface ShelfOffer {
  ean: string;
  title: string;
  category: string;
  price: number;
  originalPrice: number | null;
  comparePrice: number | null;
  compareUnit: string | null;
  soldOut: boolean;
}

function leaves(categories: WoltCategory[], top: string | null = null): { slug: string; top: string }[] {
  const out: { slug: string; top: string }[] = [];
  for (const c of categories) {
    const topName = top ?? c.name;
    if (c.subcategories && c.subcategories.length > 0) out.push(...leaves(c.subcategories, topName));
    else out.push({ slug: c.slug, top: topName });
  }
  return out;
}

async function ensureChain(venue: WoltVenue): Promise<void> {
  await pool.query(
    `INSERT INTO chains (key, chain_id, display_name, source, store_chain) VALUES ($1, NULL, $2, 'wolt', $3)
     ON CONFLICT (key) DO UPDATE SET display_name = EXCLUDED.display_name, store_chain = EXCLUDED.store_chain`,
    [venue.key, venue.displayName, venue.storeChain],
  );
}

function numsDiffer(a: string | null, b: number | null): boolean {
  const an = a === null ? null : Number(a);
  if (an === null && b === null) return false;
  if (an === null || b === null) return true;
  return Math.abs(an - b) > 0.001;
}

async function upsertShelf(chainKey: string, o: ShelfOffer): Promise<"inserted" | "changed" | "unchanged"> {
  const isOffer = o.originalPrice !== null && o.originalPrice > o.price;
  const original = isOffer ? o.originalPrice : null;
  const discount = isOffer ? Math.round((o.originalPrice! - o.price) * 100) / 100 : null;

  const existing = await pool.query<{
    current_price: string | null;
    current_compare_price_per_unit: string | null;
    original_price: string | null;
    is_out_of_stock: boolean;
    is_for_sale: boolean;
  }>(
    `SELECT current_price, current_compare_price_per_unit, original_price, is_out_of_stock, is_for_sale
     FROM products WHERE chain_key = $1 AND ean = $2`,
    [chainKey, o.ean],
  );
  const prev = existing.rows[0];

  const result = await pool.query<{ id: number }>(
    `INSERT INTO products (chain_key, ean, title, category_name, compare_unit, current_price, current_compare_price_per_unit,
                           is_offer, original_price, discount_amount, is_out_of_stock, is_for_sale)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, true)
     ON CONFLICT (chain_key, ean) DO UPDATE SET
       title = EXCLUDED.title,
       category_name = EXCLUDED.category_name,
       compare_unit = EXCLUDED.compare_unit,
       current_price = EXCLUDED.current_price,
       current_compare_price_per_unit = EXCLUDED.current_compare_price_per_unit,
       is_offer = EXCLUDED.is_offer,
       original_price = EXCLUDED.original_price,
       discount_amount = EXCLUDED.discount_amount,
       is_out_of_stock = EXCLUDED.is_out_of_stock,
       is_for_sale = true,
       last_seen_at = now(),
       last_checked_at = now()
     RETURNING id`,
    [chainKey, o.ean, o.title, o.category, o.compareUnit, o.price, o.comparePrice, isOffer, original, discount, o.soldOut],
  );
  const productId = result.rows[0].id;

  const changed =
    !prev ||
    numsDiffer(prev.current_price, o.price) ||
    numsDiffer(prev.current_compare_price_per_unit, o.comparePrice) ||
    numsDiffer(prev.original_price, original) ||
    prev.is_out_of_stock !== o.soldOut ||
    !prev.is_for_sale;
  if (changed) {
    await pool.query(
      `INSERT INTO price_history (product_id, price, compare_price_per_unit, is_offer, is_out_of_stock, is_for_sale,
                                  original_price, discount_amount)
       VALUES ($1, $2, $3, $4, $5, true, $6, $7)`,
      [productId, o.price, o.comparePrice, isOffer, o.soldOut, original, discount],
    );
  }
  return !prev ? "inserted" : changed ? "changed" : "unchanged";
}

async function upsertClearance(chainKey: string, item: WoltItem): Promise<void> {
  const cmp = comparePrice(item);
  await pool.query(
    `INSERT INTO clearance_offers (chain_key, source_item_id, ean, title, description, price, original_price,
                                   compare_price_per_unit, compare_unit, stock, is_sold_out, best_before, image_url)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     ON CONFLICT (chain_key, source_item_id) DO UPDATE SET
       ean = EXCLUDED.ean, title = EXCLUDED.title, description = EXCLUDED.description,
       price = EXCLUDED.price, original_price = EXCLUDED.original_price,
       compare_price_per_unit = EXCLUDED.compare_price_per_unit, compare_unit = EXCLUDED.compare_unit,
       stock = EXCLUDED.stock, is_sold_out = EXCLUDED.is_sold_out, best_before = EXCLUDED.best_before,
       image_url = EXCLUDED.image_url, last_seen_at = now(), gone_at = NULL`,
    [
      chainKey,
      item.id,
      eanFromGtin(item.barcode_gtin),
      cleanTitle(item.name),
      item.description,
      kr(item.price),
      kr(item.original_price),
      cmp?.price ?? null,
      cmp?.unit ?? null,
      item.purchasable_balance,
      isSoldOut(item),
      bestBefore(item.description),
      item.images?.[0]?.url ?? null,
    ],
  );
}

async function ingestVenue(venue: WoltVenue): Promise<IngestSummary> {
  const start = Date.now();
  const summary: IngestSummary = {
    chain: venue.key,
    totalSeen: 0,
    inserted: 0,
    changed: 0,
    unchanged: 0,
    errors: 0,
    durationMs: 0,
  };
  await ensureChain(venue);
  const runStarted = (await pool.query<{ now: Date }>(`SELECT now()`)).rows[0].now;

  const tree = await fetchCategoryTree(venue.slug);
  const cats = leaves(tree);
  console.log(`[wolt] ${venue.slug}: ${cats.length} categories`);

  // An item is listed under every category it's in (campaigns, Jul, the
  // aisle). Collect first, so each is written once. Campaign and season
  // categories come before the aisles in Wolt's tree, so the last category
  // seen is the aisle, and that one names the item's category.
  const shelf = new Map<string, ShelfOffer>();
  const clearance = new Map<string, WoltItem>();
  let noEan = 0;

  for (const cat of cats) {
    let token: string | null = null;
    do {
      await sleep(WOLT_DELAY_MS);
      let page: { items: WoltItem[]; nextPageToken: string | null };
      try {
        page = await fetchCategoryPage(venue.slug, cat.slug, token);
      } catch (err) {
        console.error(`[wolt] ${venue.slug}/${cat.slug} failed:`, err);
        summary.errors++;
        break;
      }
      for (const item of page.items) {
        if (isClearance(cat.slug, item)) {
          clearance.set(item.id, item);
          continue;
        }
        const ean = eanFromGtin(item.barcode_gtin);
        const price = kr(item.price);
        if (!ean || !price || price <= 0) {
          noEan++;
          continue;
        }
        const cmp = comparePrice(item);
        shelf.set(ean, {
          ean,
          title: item.name.trim(),
          category: cat.top,
          price,
          originalPrice: kr(item.original_price),
          comparePrice: cmp?.price ?? null,
          compareUnit: cmp?.unit ?? null,
          soldOut: isSoldOut(item),
        });
      }
      token = page.nextPageToken;
    } while (token);
  }

  for (const offer of shelf.values()) {
    summary.totalSeen++;
    try {
      summary[await upsertShelf(venue.key, offer)]++;
    } catch (err) {
      console.error(`[wolt] failed to upsert ${venue.key} ean=${offer.ean}:`, err);
      summary.errors++;
    }
  }
  for (const item of clearance.values()) {
    try {
      await upsertClearance(venue.key, item);
    } catch (err) {
      console.error(`[wolt] failed to store clearance ${venue.key} item=${item.id}:`, err);
      summary.errors++;
    }
  }

  // Only a complete crawl can say what's gone; after a failed category the
  // items in it would look delisted.
  if (summary.errors === 0) {
    const gone = await pool.query(
      `WITH gone AS (
         UPDATE products SET is_for_sale = false, last_checked_at = now()
         WHERE chain_key = $1 AND last_seen_at < $2 AND is_for_sale
         RETURNING id, current_price, current_compare_price_per_unit
       )
       INSERT INTO price_history (product_id, price, compare_price_per_unit, is_offer, is_out_of_stock, is_for_sale)
       SELECT id, current_price, current_compare_price_per_unit, false, false, false FROM gone`,
      [venue.key, runStarted],
    );
    const clearedOut = await pool.query(
      `UPDATE clearance_offers SET gone_at = now()
       WHERE chain_key = $1 AND last_seen_at < $2 AND gone_at IS NULL`,
      [venue.key, runStarted],
    );
    if (gone.rowCount || clearedOut.rowCount) {
      console.log(`[wolt] ${venue.slug}: ${gone.rowCount ?? 0} items delisted, ${clearedOut.rowCount ?? 0} clearance items gone`);
    }
  }
  await pool.query(
    `DELETE FROM clearance_offers WHERE chain_key = $1 AND gone_at < now() - make_interval(days => $2)`,
    [venue.key, CLEARANCE_KEEP_DAYS],
  );

  console.log(`[wolt] ${venue.slug}: ${clearance.size} clearance, ${noEan} items without a barcode skipped`);
  summary.durationMs = Date.now() - start;
  return summary;
}

export async function ingestWolt(): Promise<IngestSummary[]> {
  const summaries: IngestSummary[] = [];
  for (const venue of WOLT_VENUES) {
    try {
      summaries.push(await ingestVenue(venue));
    } catch (err) {
      console.error(`[wolt] ${venue.slug} failed:`, err);
    }
  }
  return summaries;
}
