import { Router } from "express";
import { pool } from "../db/pool.js";

const router = Router();

router.get("/chains", async (_req, res) => {
  const result = await pool.query(`
    SELECT c.key, c.display_name, c.source, c.store_chain, COUNT(p.id) AS product_count, MAX(p.last_checked_at) AS last_checked_at
    FROM chains c
    LEFT JOIN products p ON p.chain_key = c.key
    GROUP BY c.key, c.display_name, c.source, c.store_chain
    ORDER BY c.display_name ASC
  `);

  res.json(
    result.rows.map((r) => ({
      key: r.key,
      displayName: r.display_name,
      source: r.source,
      storeChain: r.store_chain,
      productCount: Number(r.product_count),
      lastCheckedAt: r.last_checked_at,
    })),
  );
});

export default router;
