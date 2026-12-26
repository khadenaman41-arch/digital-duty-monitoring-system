"use client";

import { useCallback, useEffect, useState } from "react";
import { ZiPortalShell } from "@/components/zi/zi-portal-shell";
import { DataTable, Pagination, SearchInput, type TableColumn } from "@/components/ui/data-table";
import { Badge } from "@/components/ui/primitives";
import { listZiGis, type ZiGiItem } from "@/lib/zi-api";

export default function ZiGisPage() {
  const [items, setItems] = useState<ZiGiItem[]>([]);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listZiGis({ search, page, page_size: 10 });
      setItems(res.items);
      setTotal(res.total);
      setTotalPages(res.total_pages);
    } finally {
      setLoading(false);
    }
  }, [page, search]);

  useEffect(() => { void load(); }, [load]);

  const columns: TableColumn<ZiGiItem>[] = [
    { key: "code", header: "GI Code", render: (g) => <Badge tone="navy">{g.gi_code}</Badge> },
    { key: "name", header: "Name", render: (g) => <span className="font-medium text-slate-900">{g.full_name}</span> },
    { key: "pts", header: "Assigned Points", render: (g) => g.assigned_points.join(", ") || "—" },
    { key: "emp", header: "Employees", render: (g) => g.employee_count },
    { key: "perf", header: "Today (P / A / HD)", render: (g) => `${g.present_today} / ${g.absent_today} / ${g.half_day_today}` },
    { key: "contact", header: "Contact", render: (g) => g.contact_number || "—" },
  ];

  return (
    <ZiPortalShell title="Assigned GIs" subtitle="Monitor GIs and daily attendance marking in your zone">
      <div className="space-y-4">
        <SearchInput value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Search GI code or name..." />
        <DataTable columns={columns} rows={items} rowKey={(g) => g.id} loading={loading} emptyMessage="No GIs assigned to your zone." />
        <Pagination page={page} totalPages={totalPages} totalItems={total} onPageChange={setPage} />
      </div>
    </ZiPortalShell>
  );
}
