-- Wolt venues as a price source (deck-assistant #180). Each venue is its own
-- chain row (source 'wolt'), inserted by the ingest. A venue that is a
-- physical store's shop on Wolt (MENY Bjørvika) points at that chain in
-- store_chain, so its prices can be compared with the store's own. Wolt's
-- own dark store (Wolt Market) has no store_chain.
ALTER TABLE chains ADD COLUMN IF NOT EXISTS store_chain text REFERENCES chains(key);

-- Clearance items ("Stopp matsvinn" at Wolt Market). Kept apart from
-- products on purpose: a clearance item has the same barcode as the shelf
-- item in the same venue, so it can't share products' (chain_key, ean) row,
-- and a half-price short-dated pack says nothing about next week's price, so
-- it must never become the item's current price or enter price_history.
--
-- One row per venue item id. A row that drops out of the listing gets
-- gone_at; the same item id coming back clears it. Rows gone for 90 days are
-- deleted by the ingest.
CREATE TABLE IF NOT EXISTS clearance_offers (
  id bigserial PRIMARY KEY,
  chain_key text NOT NULL REFERENCES chains(key),
  source_item_id text NOT NULL,
  ean text,
  title text NOT NULL,
  description text,
  price numeric NOT NULL,
  original_price numeric,
  compare_price_per_unit numeric,
  compare_unit text,
  stock int,
  is_sold_out boolean NOT NULL DEFAULT false,
  best_before date,
  image_url text,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  gone_at timestamptz,
  UNIQUE (chain_key, source_item_id)
);

CREATE INDEX IF NOT EXISTS idx_clearance_active ON clearance_offers (chain_key) WHERE gone_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_clearance_ean ON clearance_offers (ean);
