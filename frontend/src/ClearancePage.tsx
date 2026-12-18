import { useEffect, useState } from "react";
import { fetchClearance } from "./api";
import type { ClearanceItem } from "./types";

// /matsvinn: clearance items listed right now (Wolt Market's "Stopp
// matsvinn"), next to the cheapest shelf price for the same barcode in any
// chain we read. Delivery fees are not in any of these prices.

function kr(n: number): string {
  return n.toLocaleString("no-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function shortDate(iso: string): string {
  const [, m, d] = iso.split("-");
  return `${Number(d)}.${Number(m)}.`;
}

function Comparison({ item }: { item: ClearanceItem }) {
  const c = item.cheapest;
  if (!c) return <span className="clearance-muted">Ingen å sammenligne med</span>;
  const saving = Math.round((c.price - item.price) * 100) / 100;
  return (
    <>
      <div>
        {kr(c.price)} hos {c.chainName}
        {c.isOffer && " (tilbud)"}
      </div>
      {saving > 0 ? (
        <div className="clearance-good">{kr(saving)} kr billigere her</div>
      ) : (
        <div className="clearance-bad">Ikke billigere enn {c.chainName}</div>
      )}
    </>
  );
}

export default function ClearancePage() {
  const [items, setItems] = useState<ClearanceItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchClearance()
      .then((r) => setItems(r.items))
      .catch((err) => setError(String(err)));
  }, []);

  return (
    <div className="app">
      <header className="app-header">
        <div>
          <h1>Matsvinn</h1>
          <div className="subtitle">Varer med kort holdbarhet på Wolt Market Bergen, oppdatert hver natt. Leveringsgebyr kommer i tillegg.</div>
        </div>
        <a className="back-link" href="/">
          ← Tilbake til produkter
        </a>
      </header>

      {error && <div className="empty-state">Feil: {error}</div>}
      {!items && !error && <div className="loading-state">Laster…</div>}
      {items && items.length === 0 && <div className="empty-state">Ingen matsvinnvarer akkurat nå.</div>}

      {items && items.length > 0 && (
        <div className="stats-section">
          <table className="stats-table clearance-table">
            <thead>
              <tr>
                <th>Vare</th>
                <th>Pris</th>
                <th>Per enhet</th>
                <th>Best før</th>
                <th>Igjen</th>
                <th>Billigste ellers</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it) => (
                <tr key={it.id} className={it.soldOut ? "clearance-soldout" : undefined}>
                  <td>
                    <div>{it.title}</div>
                    <div className="clearance-muted">{it.chainName}</div>
                  </td>
                  <td>
                    <div>{kr(it.price)}</div>
                    {it.originalPrice !== null && (
                      <div className="clearance-muted">
                        før {kr(it.originalPrice)}
                        {it.discountPercent !== null && ` (−${it.discountPercent} %)`}
                      </div>
                    )}
                  </td>
                  <td>{it.comparePricePerUnit !== null ? `${kr(it.comparePricePerUnit)}/${it.compareUnit}` : ""}</td>
                  <td>{it.bestBefore ? shortDate(it.bestBefore) : ""}</td>
                  <td>{it.soldOut ? "Utsolgt" : (it.stock ?? "")}</td>
                  <td>
                    <Comparison item={it} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
