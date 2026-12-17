import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import axios from "axios";
import type { ColumnDef } from "@tanstack/react-table";
import { Panel } from "@components/card/Panel";
import { CusTable } from "@components/table/CusTable";
import Spinner from "@/components/common/Spinner";
import { Badge } from "@/components/common/Badge";
import type { StatusTone } from "@/types";
import { HullReportApi, type HullReportResponse, type HullReportStatus } from "@/api/seed/HullReport";
import "@pages/page/seed/Seed.css";
import "@/App.css";
import { KpiGrid, type KpiItem } from "@/components/kpi/KpiGrid";

type StatusFilter = "ALL" | HullReportStatus;

const LIST_PATH = "/seed/report-return-manage";
const VALID_STATUSES: readonly HullReportStatus[] = ["PENDING", "APPROVED", "REJECTED"];

function parseStatusFilter(value: string | null): StatusFilter {
  if (value && (VALID_STATUSES as readonly string[]).includes(value)) {
    return value as HullReportStatus;
  }
  return "ALL";
}

function calcKpiCounts(list: HullReportResponse[]): KpiCounts {
  return {
    total: list.length,
    pending: list.filter((item) => item.status === "PENDING").length,
    approved: list.filter((item) => item.status === "APPROVED").length,
    rejected: list.filter((item) => item.status === "REJECTED").length,
  };
}

const STATUS_LABEL: Record<HullReportStatus, string> = {
  PENDING: "대기",
  APPROVED: "승인",
  REJECTED: "반려",
};

const STATUS_TONE: Record<HullReportStatus, StatusTone> = {
  PENDING: "warn",
  APPROVED: "good",
  REJECTED: "danger",
};

const FILTER_OPTIONS: { key: StatusFilter; label: string }[] = [
  { key: "ALL", label: "전체" },
  { key: "PENDING", label: "대기" },
  { key: "APPROVED", label: "승인" },
  { key: "REJECTED", label: "반려" },
];

type KpiCounts = {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
};

const FILTER_COUNT_KEY: Record<StatusFilter, keyof KpiCounts> = {
  ALL: "total",
  PENDING: "pending",
  APPROVED: "approved",
  REJECTED: "rejected",
};

function getServerErrorMessage(error: unknown, fallback: string): string {
  if (axios.isAxiosError(error)) {
    const message = error.response?.data?.message;
    if (typeof message === "string" && message.trim()) {
      return message;
    }
  }
  return fallback;
}

export function SeedReportReturnManagePage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const statusFilter = parseStatusFilter(searchParams.get("status"));

  const [reports, setReports] = useState<HullReportResponse[]>([]);
  const [kpiCounts, setKpiCounts] = useState<KpiCounts>({
    total: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
  });
  const [isLoading, setIsLoading] = useState(true);
  const kpiLoadedRef = useRef(false);

  useEffect(() => {
    let active = true;

    const params = statusFilter === "ALL" ? undefined : { status: statusFilter };
    const needsKpiFetch = statusFilter !== "ALL" && !kpiLoadedRef.current;

    const request = needsKpiFetch
      ? Promise.all([HullReportApi.getList(params), HullReportApi.getList(undefined)]).then(
          ([filteredRes, allRes]) => ({
            list: filteredRes.data ?? [],
            allList: allRes.data ?? [],
          }),
        )
      : HullReportApi.getList(params).then((response) => ({
          list: response.data ?? [],
          allList: statusFilter === "ALL" ? (response.data ?? []) : null,
        }));

    request
      .then(({ list, allList }) => {
        if (!active) return;
        setReports(list);

        if (allList) {
          setKpiCounts(calcKpiCounts(allList));
          kpiLoadedRef.current = true;
        }
      })
      .catch((error) => {
        console.error("껍질 신고 목록 조회 실패:", error);
        if (active) {
          window.alert(getServerErrorMessage(error, "데이터를 불러오는 중 오류가 발생했습니다."));
        }
      })
      .finally(() => {
        if (active) {
          setIsLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [statusFilter]);

  const handleSelectFilter = (next: StatusFilter) => {
    if (next === statusFilter) return;
    setIsLoading(true);
    const nextParams = new URLSearchParams(searchParams);
    if (next === "ALL") {
      nextParams.delete("status");
    } else {
      nextParams.set("status", next);
    }
    setSearchParams(nextParams, { replace: true });
  };

  const handleClickCreate = () => {
    navigate(`${LIST_PATH}/create`);
  };

  const handleRowClick = (row: HullReportResponse) => {
    const qs = searchParams.toString();
    navigate(`${LIST_PATH}/${row.reportId}${qs ? `?${qs}` : ""}`);
  };


  // 공통 KpiGrid에 전달할 kpis 데이터 구성 (클래스 적용)
  const kpis: KpiItem[] = useMemo(
    () => [
      {
        label: "전체",
        value: (
          <div className="food-kpi-value-container">
            {kpiCounts.total.toLocaleString()}
            <span className="food-kpi-unit">건</span>
          </div>
        ),
        tone: "neutral" as StatusTone,
      },
      {
        label: "대기",
        value: (
          <div className="food-kpi-value-container">
            {kpiCounts.pending.toLocaleString()}
            <span className="food-kpi-unit">건</span>
          </div>
        ),
        tone: "muted" as StatusTone,
      },
      {
        label: "승인",
        value: (
          <div className="food-kpi-value-container">
            {kpiCounts.approved.toLocaleString()}
            <span className="food-kpi-unit">건</span>
          </div>
        ),
        tone: "good" as StatusTone,
      },
      {
        label: "반려",
        value: (
          <div className="food-kpi-value-container">
            {kpiCounts.rejected.toLocaleString()}
            <span className="food-kpi-unit">건</span>
          </div>
        ),
        tone: "danger" as StatusTone,
      },
    ],
    [kpiCounts]
  );

  const columns: ColumnDef<HullReportResponse>[] = useMemo(
    () => [
      {
        accessorKey: "reportId",
        header: "신고ID",
        enableSorting: false,
        meta: { width: "16%" },
        cell: ({ row }) => <span className="hullCodeCell">#{row.original.reportId}</span>,
      },
      {
        accessorKey: "reportDate",
        header: "신고일자",
        enableSorting: false,
        meta: { width: "22%" },
        cell: ({ row }) => row.original.reportDate || "-",
      },
      {
        accessorKey: "status",
        header: "상태",
        enableSorting: false,
        meta: { width: "16%" },
        cell: ({ row }) => {
          const status = row.original.status;
          return <Badge tone={STATUS_TONE[status] ?? "muted"}>{STATUS_LABEL[status] ?? status}</Badge>;
        },
      },
      {
        accessorKey: "totalQty",
        header: "수량합계",
        enableSorting: false,
        meta: { width: "23%" },
        cell: ({ row }) => `${(row.original.totalQty ?? 0).toLocaleString()} kg`,
      },
      {
        id: "lineCount",
        header: "배치건수",
        enableSorting: false,
        meta: { width: "23%" },
        cell: ({ row }) => `${row.original.lines?.length ?? 0}건`,
      },
    ],
    [],
  );

  return (
    <section className="screenStack">
      {/* KPI 요약 카드 */}
      <KpiGrid kpis={kpis} />

      

      {/* 신고 목록 */}
      <Panel
        title={`신고 목록 · ${reports.length}건`}
        toolbar={
          <div className="panelToolbarRow">
          {/* 상태 탭 (건수 포함) */}
          <div className="toggleGroup" role="group" aria-label="상태 필터">
            {FILTER_OPTIONS.map((opt) => {
              const count = kpiCounts[FILTER_COUNT_KEY[opt.key]];
              const isActive = statusFilter === opt.key;

              return (
                <button
                  key={opt.key}
                  type="button"
                  className={`toggleButton${isActive ? " isActive" : ""}`}
                  aria-pressed={isActive}
                  aria-label={`${opt.label} ${count}건`}
                  onClick={() => handleSelectFilter(opt.key)}
                >
                  {opt.label}
                  <b className={`toggleCount${opt.key === "PENDING" && count > 0 ? " warn" : ""}`}>
                    {count.toLocaleString()}
                  </b>
                </button>
              );
            })}
          </div>
          <button type="button" className="ghostButton" onClick={handleClickCreate}>
            + 신고 등록
          </button>
      </div>
      
        }>
        <div className="relative min-h-[260px]">
          {isLoading ? (
            <div className="seedLoading">
              <Spinner />
            </div>
          ) : (
            <CusTable
              data={reports}
              columns={columns}
              onRowClick={handleRowClick}
              noDataMessage="조회된 껍질 신고가 없습니다."
            />
          )}
        </div>
      </Panel>
    </section>
  );
}
