// Wolt's consumer assortment API, the one wolt.com's own venue pages load.
// No login. Probed in deck-assistant #180:
//   GET .../venues/slug/{venue}/assortment?language=nb
//     the category tree (no items); `language=no` is rejected, use nb
//   GET .../venues/slug/{venue}/assortment/categories/slug/{category}?language=nb[&page_token=]
//     a leaf category's items; parent categories come back empty, so only
//     leaves are fetched. metadata.next_page_token chains the pages.
// Prices are in øre. Sold-out items carry disabled_info.

const BASE = "https://consumer-api.wolt.com/consumer-api/consumer-assortment/v1/venues/slug";
const USER_AGENT = "MatvarePris/1.0";
// One request at a time with a pause between, the same courtesy as the
// ngdata ingest: a venue is ~250 requests, a few minutes once a day.
export const WOLT_DELAY_MS = 1000;
const RETRIES = 3;

export interface WoltCategory {
  slug: string;
  name: string;
  subcategories?: WoltCategory[];
}

export interface WoltItem {
  id: string;
  name: string;
  description: string | null;
  barcode_gtin: string | null;
  price: number;
  original_price: number | null;
  unit_price: { base: number; price: number; unit: string } | null;
  purchasable_balance: number | null;
  disabled_info: unknown | null;
  images: { url: string }[] | null;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function getJson<T>(url: string): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= RETRIES; attempt++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" } });
      if (res.ok) return (await res.json()) as T;
      lastErr = new Error(`${res.status} ${res.statusText} for ${url}`);
      // 4xx other than rate limiting won't get better by asking again.
      if (res.status < 500 && res.status !== 429) break;
    } catch (err) {
      lastErr = err;
    }
    await sleep(attempt * 5000);
  }
  throw lastErr;
}

export async function fetchCategoryTree(venue: string): Promise<WoltCategory[]> {
  const data = await getJson<{ categories: WoltCategory[] }>(`${BASE}/${venue}/assortment?language=nb`);
  return data.categories ?? [];
}

export async function fetchCategoryPage(
  venue: string,
  category: string,
  pageToken: string | null,
): Promise<{ items: WoltItem[]; nextPageToken: string | null }> {
  const token = pageToken ? `&page_token=${encodeURIComponent(pageToken)}` : "";
  const data = await getJson<{ items: WoltItem[]; metadata?: { next_page_token?: string | null } }>(
    `${BASE}/${venue}/assortment/categories/slug/${category}?language=nb${token}`,
  );
  return { items: data.items ?? [], nextPageToken: data.metadata?.next_page_token ?? null };
}
