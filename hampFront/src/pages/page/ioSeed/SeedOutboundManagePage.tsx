import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import type { ColumnDef } from "@tanstack/react-table";
import axios from "axios";
import { Panel } from "@components/card/Panel";
import { SearchBand, type SearchField } from "@components/search/SearchBand";
import { CusTable } from "@components/table/CusTable";
import { CusPagination } from "@components/table/CusPagination";
import { useTableSorting } from "@/hooks/useTableSorting";
import Spinner from "@/components/common/Spinner";
import { Badge } from "@components/common/Badge";
import {
  ShipmentOrderApi,
  SHIPMENT_STATUS_INVALID,
  type ShipmentOrderListResponse,
} from "@/api/ioSeed/ShipmentOrder";
import "@/pages/page/food/Food.css";
import "./SeedOutbound.css";

/**
 * 출고지시서 상태 정의
 * ※ 백엔드 상태 코드가 다르면 이 배열만 수정하면 검색 select / 뱃지 라벨이 함께 바뀝니다.
 */
const STATUS_OPTIONS = [
  { label: "대기", value: "WAIT", tone: "muted" },
  { label: "진행중", value: "PROGRESS", tone: "info" },
  { label: "승인대기", value: "CONFIRMED", tone: "warn" },
  { label: "완료", value: "DONE", tone: "good" },
  { label: "지연", value: "DELAY", tone: "danger" },
] as const;

/** 목록 페이지 크기 */
const PAGE_SIZE = 10;
/** 출고 승인대기 패널은 한 번에 이만큼만 (승인대기 건은 많지 않음) */
const PENDING_SIZE = 100;

/** 상태 코드 → { 라벨, 뱃지 톤 } 변환 (한글 값이 내려와도 대응) */
const getStatusMeta = (status?: string) => {
  const s = status?.trim();
  const found = STATUS_OPTIONS.find((o) => o.value === s || o.label === s);
  return found ?? { label: s || "-", value: s ?? "", tone: "muted" as const };
};

/** 서버 에러 응답에서 code / message 추출 */
const getErrorInfo = (error: unknown, fallback: string) => {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as { code?: string; message?: string } | undefined;
    return { code: data?.code, message: data?.message || fallback };
  }
  return { code: undefined as string | undefined, message: fallback };
};

/** 2026-12-10T15:27:37 → 2026-12-10 15:27 */
const formatDateTime = (value?: string | null) => (value ? value.replace("T", " ").slice(0, 16) : "-");

const formatQty = (value?: number | null) => (Number(value) || 0).toLocaleString();

export function SeedOutboundManagePage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  // ------------------------------------------
  // 목록 상태
  // ------------------------------------------
  const [shipments, setShipments] = useState<ShipmentOrderListResponse[]>([]);
  const [totalElements, setTotalElements] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  // 새로고침 초기화가 끝난 뒤에 목록 조회를 시작하기 위한 상태
  const [isReady, setIsReady] = useState(false);

  // ------------------------------------------
  // 출고 승인대기 (담당자가 태블릿에서 전량 스캔 확정한 건, status=CONFIRMED)
  // ------------------------------------------
  const [pending, setPending] = useState<ShipmentOrderListResponse[]>([]);
  const [pendingTotal, setPendingTotal] = useState(0);
  const [isPendingLoading, setIsPendingLoading] = useState(false);
  const [pendingError, setPendingError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  /** 승인 처리 중 (한 번에 하나의 승인 작업만) */
  const [isBusy, setIsBusy] = useState(false);
  /** 지금 승인 요청을 보내고 있는 출고지시서들 (다건 승인은 한 번에 여러 건) */
  const [approvingIds, setApprovingIds] = useState<Set<string>>(new Set());

  // 늦게 도착한 이전 응답이 최신 목록을 덮어쓰지 않도록
  const pendingRequestRef = useRef(0);

  // 테이블 정렬 (공통 훅)
  const { sorting, sortParams, handleSortingChange } = useTableSorting();

  // ------------------------------------------
  // 브라우저 새로고침 감지 → 검색조건 초기화
  // ------------------------------------------
  useEffect(() => {
    const handleBeforeUnload = () => {
      sessionStorage.setItem("is_browser_reload", "true");
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, []);

  // URL 초기화가 끝나기를 기다리는 중인지 표시 (이전 검색조건으로 불필요한 조회가 나가는 것 방지)
  const resetPendingRef = useRef(false);

  // 진입 시 실제 새로고침이었다면 URL 검색조건을 비우고, 아니면 바로 조회 준비 완료
  useEffect(() => {
    const isReload = sessionStorage.getItem("is_browser_reload") === "true";

    if (isReload) {
      sessionStorage.removeItem("is_browser_reload");
      if (searchParams.toString()) {
        // URL 을 비운 뒤(아래 효과에서) 조회를 시작한다
        resetPendingRef.current = true;
        setSearchParams({}, { replace: true });
        return;
      }
    }

    setIsReady(true);
  }, []);

  // URL 이 비워지면 그때 조회 준비 완료 처리
  useEffect(() => {
    if (resetPendingRef.current && searchParams.toString() === "") {
      resetPendingRef.current = false;
      setIsReady(true);
    }
  }, [searchParams]);

  // ------------------------------------------
  // URL 에서 현재 검색조건 추출
  // ------------------------------------------
  const currentPage = Number(searchParams.get("page") || "0");
  const queryOrderCode = searchParams.get("orderCode") || "";
  const queryStatus = searchParams.get("status") || "";
  const queryManagerId = searchParams.get("managerId") || "";
  const queryShipDateFrom = searchParams.get("shipDateFrom") || "";
  const queryShipDateTo = searchParams.get("shipDateTo") || "";

  // 검색 input / select refs
  const orderCodeRef = useRef<HTMLInputElement>(null);
  const statusRef = useRef<HTMLSelectElement>(null);
  const managerIdRef = useRef<HTMLInputElement>(null);
  const shipDateFromRef = useRef<HTMLInputElement>(null);
  const shipDateToRef = useRef<HTMLInputElement>(null);

  // 검색 필드 정의
  const searchFields: SearchField[] = [
    {
      type: "date",
      label: "출고일자",
      startRef: shipDateFromRef,
      endRef: shipDateToRef,
      startValue: queryShipDateFrom,
      endValue: queryShipDateTo,
    },
    {
      type: "input",
      label: "수주번호",
      ref: orderCodeRef,
      name: "orderCode",
      value: queryOrderCode,
    },
    {
      type: "select",
      label: "상태",
      ref: statusRef,
      value: queryStatus,
      options: [
        { label: "전체", value: "" },
        ...STATUS_OPTIONS.map((o) => ({ label: o.label, value: o.value })),
      ],
    },
    {
      type: "input",
      label: "담당자",
      ref: managerIdRef,
      name: "managerId",
      value: queryManagerId,
    },
  ];

  // ------------------------------------------
  // 출고지시서 목록 조회
  // ------------------------------------------
  const loadShipments = useCallback(async () => {
    if (!isReady) return;

    setIsLoading(true);

    try {
      // 값이 있는 조건만 파라미터에 담는다
      const params: Record<string, any> = {
        page: currentPage,
        size: PAGE_SIZE,
      };
      if (queryOrderCode) params.orderCode = queryOrderCode;
      if (queryStatus) params.status = queryStatus;
      if (queryManagerId) params.managerId = queryManagerId;
      if (queryShipDateFrom) params.shipDateFrom = queryShipDateFrom;
      if (queryShipDateTo) params.shipDateTo = queryShipDateTo;
      if (sortParams.length > 0) params.sort = sortParams;

      const response = await ShipmentOrderApi.getList(params);
      const pageData = response.data;

      setShipments(pageData.content ?? []);
      setTotalElements(pageData.totalElements ?? 0);
      setTotalPages(pageData.totalPages ?? 0);
    } catch (error) {
      console.error("출고지시서 목록 조회 실패:", error);
      window.alert("출고지시서 목록을 불러오는 중 오류가 발생했습니다.");
    } finally {
      setIsLoading(false);
    }
  }, [
    isReady,
    currentPage,
    queryOrderCode,
    queryStatus,
    queryManagerId,
    queryShipDateFrom,
    queryShipDateTo,
    sortParams,
  ]);

  useEffect(() => {
    loadShipments();
  }, [loadShipments, refreshKey]);

  // ------------------------------------------
  // 출고 승인대기 조회 (검색 조건과 무관하게 CONFIRMED 전체, 먼저 올라온 순)
  // ------------------------------------------
  const loadPending = useCallback(async (silent = false) => {
    const requestId = ++pendingRequestRef.current;
    if (!silent) setIsPendingLoading(true);

    try {
      const res = await ShipmentOrderApi.getConfirmPendingList({
        page: 0,
        size: PENDING_SIZE,
        sort: "updatedAt,asc",
      });
      if (requestId !== pendingRequestRef.current) return;

      const list = res.data?.content ?? [];
      setPending(list);
      setPendingTotal(res.data?.totalElements ?? list.length);
      setPendingError(null);
      // 승인돼서 빠진 건은 선택에서 뺀다
      setSelected((prev) => {
        const ids = new Set(list.map((s) => s.shipId));
        const next = new Set([...prev].filter((id) => ids.has(id)));
        return next.size === prev.size ? prev : next;
      });
    } catch (error) {
      if (requestId !== pendingRequestRef.current) return;
      console.error("출고 승인대기 목록 조회 실패:", error);
      setPendingError(getErrorInfo(error, "출고 승인대기 목록을 불러오지 못했습니다.").message);
    } finally {
      if (requestId === pendingRequestRef.current) setIsPendingLoading(false);
    }
  }, []);

  // 1. 마운트 시 1회 조회 (GET /shipment-orders?status=CONFIRMED)
  // 2. SSE 구독 (GET /shipment-orders/confirm-pending/stream, 토큰 불필요)
  // 3. 변경 신호(전량 스캔 완료 / 승인) 오면 1번 다시 조회
  useEffect(() => {
    loadPending();
    return ShipmentOrderApi.subscribeConfirmPending(() => loadPending(true));
  }, [loadPending]);

  // ------------------------------------------
  // 이벤트 핸들러
  // ------------------------------------------

  /** 검색 실행: 입력값을 URL 쿼리스트링에 반영 (조회는 URL 변경으로 트리거) */
  const handleSearch = () => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("page", "0");

    const fields: [string, string][] = [
      ["orderCode", orderCodeRef.current?.value.trim() || ""],
      ["status", statusRef.current?.value.trim() || ""],
      ["managerId", managerIdRef.current?.value.trim() || ""],
      ["shipDateFrom", shipDateFromRef.current?.value.trim() || ""],
      ["shipDateTo", shipDateToRef.current?.value.trim() || ""],
    ];

    fields.forEach(([key, value]) => {
      if (value) nextParams.set(key, value);
      else nextParams.delete(key);
    });

    setSearchParams(nextParams);
  };

  /** 검색 초기화 */
  const handleReset = () => {
    [orderCodeRef, statusRef, managerIdRef, shipDateFromRef, shipDateToRef].forEach(
      (ref) => {
        if (ref.current) ref.current.value = "";
      }
    );
    setSearchParams({ page: "0" }, { replace: true });
  };

  /** 페이지 이동 */
  const handlePageChange = (newPage: number) => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("page", String(newPage));
    setSearchParams(nextParams);
  };

  /** 상세 페이지 이동 (현재 검색조건을 쿼리스트링으로 넘겨 목록 복귀 시 유지) */
  const goDetail = (shipId: string) => {
    const queryString = searchParams.toString();
    navigate(
      `/io-seed/outbound-manage/${encodeURIComponent(shipId)}${queryString ? `?${queryString}` : ""
      }`
    );
  };

  const handleRowClick = (row: ShipmentOrderListResponse) => goDetail(row.shipId);

  /** 등록 페이지 이동 */
  const handleCreate = () => {
    const queryString = searchParams.toString();
    navigate(
      `/io-seed/outbound-manage/create${queryString ? `?${queryString}` : ""
      }`
    );
  };

  // ------------------------------------------
  // 출고 승인대기 선택 / 승인
  // ------------------------------------------
  const allSelected = pending.length > 0 && selected.size === pending.length;
  const selectedQty = pending
    .filter((s) => selected.has(s.shipId))
    .reduce((sum, s) => sum + (Number(s.totalInstructQty) || 0), 0);

  const toggleOne = (shipId: string, checked: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(shipId);
      else next.delete(shipId);
      return next;
    });

  const toggleAll = (checked: boolean) =>
    setSelected(checked ? new Set(pending.map((s) => s.shipId)) : new Set());

  /**
   * 승인 (CONFIRMED → DONE)
   * - 1건: POST /shipment-orders/{shipId}/approve
   * - 2건 이상: POST /shipment-orders/approve { shipIds } (다건 승인 API 한 번 호출)
   * - 승인 성공 시 승인대기 목록을 바로 다시 조회한다 (SSE 신호로도 재조회됨)
   * - CONFIRMED 가 아니면 400 (SHIPMENT_STATUS_INVALID)
   */
  const approve = async (targets: ShipmentOrderListResponse[]) => {
    if (targets.length === 0 || isBusy) return;

    const ids = targets.map((s) => s.shipId);
    const totalQty = targets.reduce((sum, s) => sum + (Number(s.totalInstructQty) || 0), 0);
    const ok = window.confirm(
      `${ids.join(", ")}\n(${ids.length}건 · 지시수량 ${totalQty.toLocaleString()})를 승인할까요?\n\n` +
        "승인하면 출고지시서가 완료로 종료됩니다. 재고 차감은 납품 확정 단계에서 처리됩니다."
    );
    if (!ok) return;

    setIsBusy(true);
    setApprovingIds(new Set(ids));

    try {
      if (ids.length === 1) {
        await ShipmentOrderApi.approve(ids[0]);
      } else {
        await ShipmentOrderApi.approveBulk(ids);
      }
      setSelected(new Set());
      // 승인 응답은 서버 커밋 이후에 오므로, 여기서 바로 승인대기 목록을 다시 조회한다
      // (SSE 신호에만 의존하면 신호 누락 / 커밋 전 발송 시 목록이 그대로 남음)
      loadPending(true);
      // 아래 전체 목록의 상태(승인대기 → 완료)도 갱신
      setRefreshKey((key) => key + 1);
    } catch (error) {
      console.error("출고지시서 승인 실패:", ids, error);
      const { code, message } = getErrorInfo(error, "승인에 실패했습니다.");
      window.alert(
        code === SHIPMENT_STATUS_INVALID
          ? "승인대기 상태가 아닌 출고지시서가 있어 승인하지 못했습니다. (이미 승인됐을 수 있음)"
          : message
      );
    } finally {
      setApprovingIds(new Set());
      setIsBusy(false);
    }
  };

  const handleApproveSelected = () => approve(pending.filter((s) => selected.has(s.shipId)));

  // ------------------------------------------
  // 테이블 컬럼 정의
  // ------------------------------------------
  const columns: ColumnDef<ShipmentOrderListResponse>[] = useMemo(
    () => [
      {
        accessorKey: "shipId",
        header: "출고지시ID",
        cell: ({ getValue }) => (
          <span className="food-table-code-cell">{getValue<string>() || "-"}</span>
        ),
      },
      {
        accessorKey: "orderCode",
        header: "수주번호",
        cell: ({ getValue }) => getValue<string>() || "-",
      },
      {
        accessorKey: "bpNm",
        header: "거래처",
        enableSorting: false,
        cell: ({ getValue }) => getValue<string>() || "-",
      },
      {
        accessorKey: "shipDate",
        header: "출고일자",
        cell: ({ getValue }) => getValue<string>() || "-",
      },
      {
        accessorKey: "status",
        header: "상태",
        cell: ({ getValue }) => {
          const meta = getStatusMeta(getValue<string>());
          return <Badge tone={meta.tone}>{meta.label}</Badge>;
        },
      },
      {
        accessorKey: "managerNm",
        header: "담당자",
        enableSorting: false,
        cell: ({ row }) => {
          const { managerNm, managerId } = row.original;
          return managerNm ? `${managerNm} (${managerId})` : managerId || "-";
        },
      },
      {
        accessorKey: "lineCount",
        header: "라인 수",
        enableSorting: false,
        cell: ({ getValue }) => `${getValue<number>() ?? 0}건`,
      },
      {
        accessorKey: "totalInstructQty",
        header: "지시수량 합계",
        enableSorting: false,
        cell: ({ getValue }) => {
          const qty = getValue<number>();
          return qty !== undefined && qty !== null ? qty.toLocaleString() : "0";
        },
      },
    ],
    []
  );

  return (
    <section className="screenStack">
      {/* 출고 승인대기 */}
      <Panel title={`출고 승인대기 (${pendingTotal.toLocaleString()}건)`}>
        {pendingError && (
          <div className="sodPendError" role="alert">
            <span>{pendingError}</span>
            <button type="button" className="sodLinkBtn" onClick={() => loadPending()}>
              다시 불러오기
            </button>
          </div>
        )}

        <div className="sodPendWrap">
          <table className="sodPendTable">
            <thead>
              <tr>
                <th style={{ width: 44 }}>
                  <input
                    type="checkbox"
                    className="checkbox"
                    aria-label="전체 선택"
                    checked={allSelected}
                    disabled={pending.length === 0 || isBusy}
                    onChange={(e) => toggleAll(e.target.checked)}
                  />
                </th>
                <th>출고지시ID</th>
                <th>거래처 · 수주</th>
                <th className="is-num">라인 수</th>
                <th className="is-num">지시수량 합계</th>
                <th>담당자</th>
                <th>스캔 완료</th>
                <th>출고일자</th>
                <th className="sodPendActions">관리</th>
              </tr>
            </thead>
            <tbody>
              {isPendingLoading && pending.length === 0 ? (
                <tr>
                  <td colSpan={9} className="sodPendEmpty">불러오는 중...</td>
                </tr>
              ) : pending.length === 0 ? (
                <tr>
                  <td colSpan={9} className="sodPendEmpty">
                    승인할 건이 없습니다. 담당자가 태블릿에서 전량 스캔을 확정하면 여기에 올라옵니다.
                  </td>
                </tr>
              ) : (
                pending.map((s) => {
                  const on = selected.has(s.shipId);
                  const isApproving = approvingIds.has(s.shipId);
                  return (
                    <tr key={s.shipId} className={on ? "is-on" : undefined}>
                      <td>
                        <input
                          type="checkbox"
                          className="checkbox"
                          aria-label={`${s.shipId} 선택`}
                          checked={on}
                          disabled={isBusy}
                          onChange={(e) => toggleOne(s.shipId, e.target.checked)}
                        />
                      </td>
                      <td>
                        <span className="sodPendCode">{s.shipId}</span>
                      </td>
                      <td>
                        {s.bpNm || "-"}
                        <span className="sodPendSub">{s.orderCode || "-"}</span>
                      </td>
                      <td className="is-num">{s.lineCount ?? 0}건</td>
                      <td className="is-num">{formatQty(s.totalInstructQty)}</td>
                      <td>{s.managerNm ? `${s.managerNm} (${s.managerId})` : s.managerId || "-"}</td>
                      {/* 목록 응답에 스캔 확정 일시가 따로 없어 updatedAt(CONFIRMED 전환 시각)으로 표시 */}
                      <td className="sodPendTime">{formatDateTime(s.updatedAt)}</td>
                      <td>{s.shipDate || "-"}</td>
                      <td className="sodPendActions">
                        <div className="sodRowActions">
                          <button type="button" className="sodRowBtn" onClick={() => goDetail(s.shipId)}>
                            상세
                          </button>
                          <button
                            type="button"
                            className="sodRowBtn is-primary"
                            disabled={isBusy}
                            onClick={() => approve([s])}
                          >
                            {isApproving ? "승인 중..." : "승인"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {pendingTotal > pending.length && (
          <p className="sodPendHint">
            승인대기 {pendingTotal.toLocaleString()}건 중 먼저 올라온 {pending.length.toLocaleString()}건만 표시합니다.
          </p>
        )}

        <div className="sodConfirmBar">
          <span>
            {selected.size > 0
              ? `${selected.size}건 선택 · 지시수량 ${selectedQty.toLocaleString()}`
              : "승인할 출고지시서를 체크하거나 행의 승인 버튼을 누르세요."}
          </span>
          <button
            type="button"
            className="primaryButton"
            disabled={selected.size === 0 || isBusy}
            onClick={handleApproveSelected}
          >
            {isBusy
              ? "처리 중..."
              : selected.size > 0
                ? `선택 승인 (${selected.size}건)`
                : "선택 승인"}
          </button>
        </div>
      </Panel>

      <Panel
        title="씨드 출고지시서 목록"
        toolbar={
          <SearchBand fields={searchFields} onSearch={handleSearch} onReset={handleReset} onRegister={handleCreate} />
        }
      >
        <div className="relative min-h-[300px]">
          {isLoading ? (
            <div className="absolute inset-0 flex items-center justify-center">
              <Spinner />
            </div>
          ) : (
            <>
              <CusTable
                data={shipments}
                columns={columns}
                sorting={sorting}
                onSortingChange={handleSortingChange}
                onRowClick={handleRowClick}
                noDataMessage="조회된 데이터가 없습니다."
              />

              <CusPagination
                page={currentPage}
                totalPages={totalPages}
                totalCount={totalElements}
                onPageChange={handlePageChange}
              />
            </>
          )}
        </div>
      </Panel>
    </section>
  );
}
