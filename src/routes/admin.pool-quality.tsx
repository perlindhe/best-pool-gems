import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { installServerFnAuth } from "@/integrations/supabase/server-fn-auth";
import { SiteHeader } from "@/components/SiteHeader";
import { getPoolQuality, type PoolQualityRow } from "@/lib/pool-quality.functions";

installServerFnAuth();

export const Route = createFileRoute("/admin/pool-quality")({
  head: () => ({
    meta: [
      { title: "Pool data quality – Best Pool Hotels" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: PoolQualityPage,
});

type Filter = "all" | "pending" | "preliminary" | "reviews" | "factors" | "hero" | "ready";
const FILTERS: Array<{ key: Filter; label: string }> = [
  { key: "all", label: "All published hotels" },
  { key: "pending", label: "Not yet scored" },
  { key: "preliminary", label: "Early / preliminary scores" },
  { key: "reviews", label: "Needs more pool reviews" },
  { key: "factors", label: "Missing scoring factors" },
  { key: "hero", label: "Missing hero image" },
  { key: "ready", label: "Ready for main ranking" },
];
type Sort = "default" | "name" | "score" | "reviews" | "factors" | "status";
const SORTS: Array<{ key: Sort; label: string }> = [
  { key: "default", label: "Priority" },
  { key: "name", label: "Hotel name" },
  { key: "score", label: "Pool Score" },
  { key: "reviews", label: "Pool reviews" },
  { key: "factors", label: "Factors" },
  { key: "status", label: "Status" },
];
const STATUS_ORDER = { Pending: 0, Early: 1, Preliminary: 2, Medium: 3, High: 4 } as const;
const MEDIUM_REVIEWS = 8;

type Row = PoolQualityRow & { heroOk: boolean | null; next: string };

function useHeroChecks(rows: PoolQualityRow[]) {
  const [ok, setOk] = useState<Record<string, boolean>>({});
  useEffect(() => {
    for (const r of rows) {
      if (!r.heroUrl) { setOk((m) => ({ ...m, [r.id]: false })); continue; }
      const img = new Image();
      img.onload = () => setOk((m) => ({ ...m, [r.id]: img.naturalWidth > 0 }));
      img.onerror = () => setOk((m) => ({ ...m, [r.id]: false }));
      img.src = r.heroUrl;
    }
  }, [rows]);
  return ok;
}

function Tag({ tone, children }: { tone: "green" | "yellow" | "red" | "grey"; children: React.ReactNode }) {
  const cls = {
    green: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
    yellow: "border-amber-500/40 bg-amber-500/10 text-amber-300",
    red: "border-red-500/40 bg-red-500/10 text-red-300",
    grey: "border-border bg-muted/30 text-muted-foreground",
  }[tone];
  return <span className={`inline-block whitespace-nowrap rounded border px-2 py-0.5 text-xs ${cls}`}>{children}</span>;
}

function PoolQualityPage() {
  const [data, setData] = useState<PoolQualityRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("default");

  useEffect(() => {
    getPoolQuality()
      .then((r) => (Array.isArray(r?.rows) ? setData(r.rows) : setError("Unauthorized")))
      .catch((e) => setError((e as Error).message))
      .finally(() => setLoaded(true));
  }, []);
  const heroOk = useHeroChecks(data);

  const rows: Row[] = useMemo(
    () => data.map((r) => {
      const ok = heroOk[r.id] ?? null;
      return { ...r, heroOk: ok, next: ok === false ? "Fix hero image" : r.nextIfHeroOk };
    }),
    [data, heroOk],
  );

  const counts = {
    published: rows.length,
    pending: rows.filter((r) => r.status === "Pending").length,
    preliminary: rows.filter((r) => r.status === "Preliminary" || r.status === "Early").length,
    ready: rows.filter((r) => r.status === "High" || r.status === "Medium").length,
    reviews: rows.filter((r) => r.reviewCount < MEDIUM_REVIEWS).length,
    hero: rows.filter((r) => r.heroOk === false).length,
  };

  const visible = useMemo(() => {
    let list = rows.filter((r) => {
      if (filter === "pending") return r.status === "Pending";
      if (filter === "preliminary") return r.status === "Preliminary" || r.status === "Early";
      if (filter === "reviews") return r.reviewCount < MEDIUM_REVIEWS;
      if (filter === "factors") return r.missing.length > 0;
      if (filter === "hero") return r.heroOk === false;
      if (filter === "ready") return r.status === "High" || r.status === "Medium";
      return true;
    });
    const group = (r: Row) => (r.status === "Pending" ? 0 : r.heroOk === false ? 1 : 2);
    list = [...list].sort((a, b) => {
      switch (sort) {
        case "name": return a.name.localeCompare(b.name);
        case "score": return (b.score ?? -1) - (a.score ?? -1);
        case "reviews": return a.reviewCount - b.reviewCount;
        case "factors": return a.factorsUsed - b.factorsUsed;
        case "status": return STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
        default:
          return group(a) - group(b) || a.reviewCount - b.reviewCount ||
            STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.name.localeCompare(b.name);
      }
    });
    return list;
  }, [rows, filter, sort]);

  return (
    <div className="min-h-screen bg-background">
      <SiteHeader />
      <main className="mx-auto max-w-7xl px-6 py-12">
        <p className="text-xs uppercase tracking-[0.3em] text-primary">Admin · read only</p>
        <h1 className="mt-2 font-display text-5xl tracking-wide">Pool data quality</h1>
        <p className="mt-3 max-w-2xl text-sm text-muted-foreground">
          What each published hotel needs to move from Preliminary to Medium confidence and enter the main ranking.
          Values come from the same functions as the public pages. Nothing can be changed here.
        </p>

        {error && <p role="alert" className="mt-8 rounded border border-red-500/40 p-4 text-sm text-red-300">You need an admin account to view this page. <Link to="/admin/login" className="underline">Sign in</Link></p>}
        {!error && !loaded && <p className="mt-8 text-sm text-muted-foreground">Loading…</p>}

        {!error && loaded && (
          <>
            <dl className="mt-8 grid grid-cols-2 gap-4 md:grid-cols-6">
              {[
                ["Published profiles", counts.published],
                ["Pending scores", counts.pending],
                ["Early / preliminary scores", counts.preliminary],
                ["Ready for main ranking", counts.ready],
                ["Needs more pool reviews", counts.reviews],
                ["Missing hero images", counts.hero],
              ].map(([label, value]) => (
                <div key={label} className="rounded-lg border border-border/60 bg-surface/40 p-4">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="mt-1 font-display text-3xl">{value}</dd>
                </div>
              ))}
            </dl>

            <div className="mt-8 flex flex-wrap items-center gap-2">
              {FILTERS.map((f) => (
                <button key={f.key} type="button" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}
                  className={`rounded-full border px-3 py-1 text-sm ${filter === f.key ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}>
                  {f.label}
                </button>
              ))}
              <label className="ml-auto flex items-center gap-2 text-sm text-muted-foreground">
                Sort by
                <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="rounded border border-border bg-background px-2 py-1 text-foreground">
                  {SORTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                </select>
              </label>
            </div>

            <div className="mt-6 overflow-x-auto rounded-lg border border-border/60">
              <table className="w-full text-left text-sm">
                <thead className="bg-surface/60 text-xs uppercase tracking-wider text-muted-foreground">
                  <tr>{["Hotel", "Destination", "Pool Score", "Status", "Pool reviews", "Factors", "Missing", "Hero image", "Next action", ""].map((h) => <th key={h} className="px-3 py-3 font-medium">{h}</th>)}</tr>
                </thead>
                <tbody>
                  {visible.map((r) => (
                    <tr key={r.id} data-testid="quality-row" className="border-t border-border/50 align-top">
                      <td className="px-3 py-3 font-medium">{r.name}</td>
                      <td className="px-3 py-3 text-muted-foreground">{r.destination || <Tag tone="grey">Unknown</Tag>}</td>
                      <td className="px-3 py-3">{r.score != null ? `${r.score.toFixed(1)}/10` : "Pending"}</td>
                      <td className="px-3 py-3"><Tag tone={r.status === "Pending" ? "red" : r.status === "Preliminary" || r.status === "Early" ? "yellow" : "green"}>{r.status}</Tag></td>
                      <td className="px-3 py-3">{r.reviewCount}</td>
                      <td className="px-3 py-3">{r.factorsUsed}/5</td>
                      <td className="px-3 py-3 text-xs text-muted-foreground">{r.missing.length ? r.missing.join(", ") : "—"}</td>
                      <td className="px-3 py-3">{r.heroOk == null ? <Tag tone="grey">Checking</Tag> : r.heroOk ? <Tag tone="green">OK</Tag> : <Tag tone="red">Missing</Tag>}</td>
                      <td className="px-3 py-3">{r.next}</td>
                      <td className="px-3 py-3"><Link to="/hotels/$slug" params={{ slug: r.slug }} className="whitespace-nowrap text-primary hover:underline">View public profile</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {visible.length === 0 && <p className="p-6 text-sm text-muted-foreground">No hotels match this filter.</p>}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
