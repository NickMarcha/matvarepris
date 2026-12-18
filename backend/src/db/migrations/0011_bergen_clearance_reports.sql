-- deck-assistant #180, second step.
--
-- 1. The Wolt venues move from Oslo to Bergen, where the app's users shop
--    (Wolt Market Bergen, MENY Bergen Storsenter). The keys stay
--    (woltmarket, meny-wolt); the one day of Oslo rows is dropped so the
--    two cities' prices and clearance don't mix. price_history cascades.
DELETE FROM products WHERE chain_key IN ('woltmarket', 'meny-wolt');
DELETE FROM clearance_offers WHERE chain_key IN ('woltmarket', 'meny-wolt');

-- 2. A reported price can be a clearance price (short-dated, marked down).
--    Kept, but it never becomes the chain's offer: refreshOffer skips it.
ALTER TABLE reported_prices ADD COLUMN IF NOT EXISTS clearance boolean NOT NULL DEFAULT false;

-- 3. foodora's own grocery store. Its catalog is behind bot protection, so
--    its prices only come from people's receipts.
INSERT INTO chains (key, chain_id, display_name, source) VALUES ('foodoramarket', NULL, 'foodora market', 'reported')
ON CONFLICT (key) DO NOTHING;
