"use client";

import { useCallback, useEffect, useState } from "react";
import { OfficerDetailModal, OfficerNameButton, type OfficerDetailData } from "@/components/officers/officer-detail-modal";
import { ZiPortalShell } from "@/components/zi/zi-portal-shell";
import { DataTable, Pagination, SearchInput, type TableColumn } from "@/components/ui/data-table";
import { Badge } from "@/components/ui/primitives";
import { listZiGis, listZiPoints, type ZiGiItem, type ZiPointItem } from "@/lib/zi-api";

export default function ZiPointsPage() {
  const [items, setItems] = useState<ZiPointItem[]>([]);
  const [gis, setGis] = useState<ZiGiItem[]>([]);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [selectedOfficer, setSelectedOfficer] = useState<OfficerDetailData | null>(null);

  useEffect(() => {
    listZiGis({ page: 1, page_size: 100 })
      .then((res) => setGis(res.items))
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listZiPoints({ search, page, page_size: 15 });
      setItems(res.items);
      setTotal(res.total);
      setTotalPages(res.total_pages);
    } finally {
      setLoading(false);
    }
  }, [page, search]);

  useEffect(() => { void load(); }, [load]);

  const columns: TableColumn<ZiPointItem>[] = [
    { key: "code", header: "Point ID", render: (p) => <Badge tone="navy">{p.point_code}</Badge> },
    { key: "name", header: "Point Name", render: (p) => <span className="font-medium text-slate-900">{p.point_name}</span> },
    {
      key: "gi",
      header: "Assigned GI",
      render: (p) => {
        if (!p.gi_name) return "Unassigned";
        const matchGi = gis.find((g) => g.full_name === p.gi_name);
        if (!matchGi) return p.gi_name;
        return (
          <OfficerNameButton
            name={p.gi_name}
            onClick={() =>
              setSelectedOfficer({
                role: "gi",
                code: matchGi.gi_code,
                fullName: matchGi.full_name,
                loginId: matchGi.login_id ?? null,
                contactNumber: matchGi.contact_number,
                isActive: matchGi.is_active,
                assignedPoints: matchGi.assigned_points,
                employeeCount: matchGi.employee_count,
                presentToday: matchGi.present_today,
                absentToday: matchGi.absent_today,
                halfDayToday: matchGi.half_day_today,
              })
            }
          />
        );
      },
    },
    { key: "addr", header: "Address", render: (p) => p.address || "—" },
    { key: "emp", header: "Employees", render: (p) => p.employee_count },
  ];

  return (
    <ZiPortalShell title="Assigned Points" subtitle="Traffic points assigned strictly within your zone">
      <div className="space-y-4">
        <SearchInput value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Search point ID or name..." />
        <DataTable columns={columns} rows={items} rowKey={(p) => p.id} loading={loading} emptyMessage="No points assigned to your zone." />
        <Pagination page={page} totalPages={totalPages} totalItems={total} onPageChange={setPage} />
      </div>

      <OfficerDetailModal officer={selectedOfficer} onClose={() => setSelectedOfficer(null)} />
    </ZiPortalShell>
  );
}
