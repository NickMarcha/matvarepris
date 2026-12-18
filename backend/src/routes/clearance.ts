import { Router } from "express";
import { pool } from "../db/pool.js";

const router = Router();

const num = (v: string | null): number | null => (v === null ? null : Number(v));

// GET /api/clearance[?chain=woltmarket] — clearance items listed right now
// (deck-assistant #180), soonest best-before first. Each carries the
// cheapest current price of the same barcode in any chain we read, so
// "is this actually cheap" is one look. That price can itself be an offer
// (isOffer); a mystery bag has no barcode match and gets null.
router.get("/clearance", async (req, res) => {
  const chain = typeof req.query.chain === "string" && req.query.chain !== "" ? req.query.chain : null;
  const result = await pool.query(
    `SELECT co.*, co.best_before::text AS best_before_text, c.display_name AS chain_name,
            here.current_price AS shelf_price_here,
            best.chain_key AS best_chain, best.display_name AS best_chain_name, best.current_price AS best_price,
            best.current_compare_price_per_unit AS best_compare, best.compare_unit AS best_unit, best.is_offer AS best_is_offer
     FROM clearance_offers co
     JOIN chains c ON c.key = co.chain_key
     LEFT JOIN products here ON here.chain_key = co.chain_key AND here.ean = co.ean
     LEFT JOIN LATERAL (
       SELECT p.chain_key, ch.display_name, p.current_price, p.current_compare_price_per_unit, p.compare_unit, p.is_offer
       FROM products p JOIN chains ch ON ch.key = p.chain_key
       WHERE p.ean = co.ean AND p.is_for_sale AND NOT p.is_out_of_stock AND p.current_price > 0
       ORDER BY p.current_price ASC
       LIMIT 1
     ) best ON true
     WHERE co.gone_at IS NULL AND ($1::text IS NULL OR co.chain_key = $1)
     ORDER BY co.is_sold_out, co.best_before NULLS LAST, co.title`,
    [chain],
  );

  res.json({
    items: result.rows.map((r) => {
      const price = Number(r.price);
      const original = num(r.original_price);
      const bestPrice = num(r.best_price);
      return {
        id: Number(r.id),
        chain: r.chain_key,
        chainName: r.chain_name,
        ean: r.ean,
        title: r.title,
        description: r.description,
        price,
        originalPrice: original,
        discountPercent: original && original > price ? Math.round((1 - price / original) * 100) : null,
        comparePricePerUnit: num(r.compare_price_per_unit),
        compareUnit: r.compare_unit,
        stock: r.stock,
        soldOut: r.is_sold_out,
        bestBefore: r.best_before_text,
        imageUrl: r.image_url,
        firstSeenAt: r.first_seen_at,
        shelfPriceHere: num(r.shelf_price_here),
        cheapest:
          bestPrice === null
            ? null
            : {
                chain: r.best_chain,
                chainName: r.best_chain_name,
                price: bestPrice,
                comparePricePerUnit: num(r.best_compare),
                compareUnit: r.best_unit,
                isOffer: r.best_is_offer,
              },
      };
    }),
  });
});

export default router;
