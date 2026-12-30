import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import axios from "axios";
import { useTableSorting } from "@/hooks/useTableSorting";
import type { ColumnDef } from "@tanstack/react-table";
import { Badge } from "@components/common/Badge";
import { Panel } from "@components/card/Panel";
import { SearchBand, type SearchField } from "@components/search/SearchBand";
import { CusTable } from "@components/table/CusTable";
import { CusPagination } from "@components/table/CusPagination";
// import { CheckIcon, ClockIcon } from "@heroicons/react/24/solid";
import { LotApi, type LotBoxListParams, type LotBoxResponse } from "@/api/seed/Lot";
import { useSearchParams } from "react-router-dom";
import type { StatusTone } from "@/types";
import Spinner from "@/components/common/Spinner";
import { QrLabelPrintModal, type QrLabelItem } from "@/components/modal/QrLabelPrintModal";

const lotFlowPanel = {
  title: "LOT 흐름",
  items: [
    { label: "원료 투입", value: "완료", tone: "good" as StatusTone },
    { label: "생산", value: "완료", tone: "good" as StatusTone },
    { label: "검사", value: "완료", tone: "good" as StatusTone },
    { label: "출고", value: "대기", tone: "muted" as StatusTone },
  ],
};

type FlowStep = { name: string; desc: string; tone: "done" | "now" | "off" };

const currentFlowIdx = lotFlowPanel.items.findIndex((item) => item.tone !== "good");

const flowSteps: FlowStep[] = lotFlowPanel.items.map((item, index) => ({
  name: item.label,
  desc: item.value,
  tone: item.tone === "good" ? "done" : index === currentFlowIdx ? "now" : "off",
}));

// shipYn: 0 = 미출고, 1 = 출고완료
const SHIP_YN_LABEL: Record<number, string> = {
  0: "미출고",
  1: "출고완료",
};

// 출고여부 셀렉트 옵션
const SHIP_YN_OPTIONS = [
  { label: "전체", value: "" },
  { label: "미출고", value: "0" },
  { label: "출고완료", value: "1" },
];

// 라벨출력상태 셀렉트 옵션 (labelPrintYn: 0 = 미출력, 1 = 출력완료)
const LABEL_PRINT_YN_OPTIONS = [
  { label: "전체", value: "" },
  { label: "미출력", value: "0" },
  { label: "출력완료", value: "1" },
];

/** URL의 "0" / "1" 값을 숫자로 (그 외는 조건 없음) */
const toYn = (value: string) => (value === "0" || value === "1" ? Number(value) : undefined);

/** 박스 순번 표시 (예: 02 / 03) */
const formatBoxSeq = (box: LotBoxResponse) =>
  `${String(box.boxSeq).padStart(2, "0")} / ${String(box.boxCount).padStart(2, "0")}`;

export function FoodLotManagePage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const [boxes, setBoxes] = useState<LotBoxResponse[]>([]);
  const [totalElements, setTotalElements] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [isLoading, setIsLoading] = useState(false);

  // 새로고침 초기화가 끝난 뒤에 목록 조회를 시작하기 위한 상태
  const [isReady, setIsReady] = useState(false);

  // 체크박스 선택된 박스 코드 (현재 페이지 기준)
  const [selectedBoxCodes, setSelectedBoxCodes] = useState<string[]>([]);
  // 라벨 인쇄 모달 오픈 여부 / 출력완료 처리(PUT) 진행 여부
  const [isLabelModalOpen, setIsLabelModalOpen] = useState(false);
  const [isPrintSubmitting, setIsPrintSubmitting] = useState(false);

  // 언마운트 이후 상태 변경/알림 방지용
  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const { sorting, sortParams, handleSortingChange } = useTableSorting();

  // [정확한 새로고침 감지]
  // 브라우저가 닫히거나 새로고침(F5)될 때만 플래그 설정
  useEffect(() => {
    const handleBeforeUnload = () => {
      sessionStorage.setItem("is_browser_reload", "true");
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, []);

  // 진입 시 실제 브라우저 새로고침 여부 확인 후 검색 조건 초기화
  useEffect(() => {
    const isReload = sessionStorage.getItem("is_browser_reload") === "true";

    if (isReload) {
      sessionStorage.removeItem("is_browser_reload");
      if (searchParams.toString()) {
        setSearchParams({}, { replace: true });
        return;
      }
    }

    setIsReady(true);
  }, []);

  // 새로고침 때문에 setSearchParams가 실행된 경우 조회 가능 상태로 변경
  useEffect(() => {
    const isReload = sessionStorage.getItem("is_browser_reload") === "true";
    if (!isReload && !isReady) {
      setIsReady(true);
    }
  }, [searchParams, isReady]);

  // URL에서 현재 검색조건 추출 (shipYn은 URL에 "0" / "1" 로 저장)
  const currentPage = Number(searchParams.get("page") || "0");
  const queryKeyword = searchParams.get("keyword") || "";
  const queryShipYn = searchParams.get("shipYn") || "";
  const queryLabelPrintYn = searchParams.get("labelPrintYn") || "";
  const queryDateFrom = searchParams.get("productionDateFrom") || "";
  const queryDateTo = searchParams.get("productionDateTo") || "";

  // 검색 input / select refs
  const producedStartRef = useRef<HTMLInputElement>(null);
  const producedEndRef = useRef<HTMLInputElement>(null);
  const keywordRef = useRef<HTMLInputElement>(null);
  const shippedRef = useRef<HTMLSelectElement>(null);
  const labelPrintedRef = useRef<HTMLSelectElement>(null);

  // 검색 필드
  const searchFields: SearchField[] = [
    {
      type: "date",
      label: "생산일자",
      startRef: producedStartRef,
      endRef: producedEndRef,
      startValue: queryDateFrom,
      endValue: queryDateTo,
    },
    {
      type: "input",
      label: "박스/LOT번호",
      ref: keywordRef,
      name: "keyword",
      value: queryKeyword,
    },
    {
      type: "select",
      label: "출고여부",
      ref: shippedRef,
      name: "shipYn",
      options: SHIP_YN_OPTIONS,
      value: queryShipYn,
    },
    {
      type: "select",
      label: "라벨출력상태",
      ref: labelPrintedRef,
      name: "labelPrintYn",
      options: LABEL_PRINT_YN_OPTIONS,
      value: queryLabelPrintYn,
    },
  ];

  // LOT 박스 목록 조회
  const loadBoxes = useCallback(async () => {
    if (!isReady) return;

    setIsLoading(true);

    try {
      const params: LotBoxListParams = {
        page: currentPage,
        size: 10,
      };

      if (queryKeyword) params.keyword = queryKeyword;

      // shipYn / labelPrintYn: 0 도 유효한 값이므로 "0" / "1" 일 때만 조건에 넣는다
      const shipYn = toYn(queryShipYn);
      if (shipYn !== undefined) params.shipYn = shipYn;
      const labelPrintYn = toYn(queryLabelPrintYn);
      if (labelPrintYn !== undefined) params.labelPrintYn = labelPrintYn;

      if (queryDateFrom) params.productionDateFrom = queryDateFrom;
      if (queryDateTo) params.productionDateTo = queryDateTo;

      if (sortParams.length > 0) {
        params.sort = sortParams;
      }

      const response = await LotApi.getBoxList(params);
      const pageData = response.data;

      setBoxes(pageData?.content ?? []);
      setTotalElements(pageData?.totalElements ?? 0);
      setTotalPages(pageData?.totalPages ?? 0);
    } catch (error) {
      console.error("LOT 박스 목록 조회 실패:", error);
      window.alert("LOT 박스 목록을 불러오는 중 오류가 발생했습니다.");
    } finally {
      setIsLoading(false);
    }
  }, [isReady, currentPage, queryKeyword, queryShipYn, queryLabelPrintYn, queryDateFrom, queryDateTo, sortParams]);

  useEffect(() => {
    void loadBoxes();
  }, [loadBoxes]);

  // 검색
  const handleSearch = () => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("page", "0");

    const values: Record<string, string> = {
      keyword: keywordRef.current?.value.trim() || "",
      // 셀렉트 값: "" = 전체, "0" = 미출고/미출력, "1" = 출고완료/출력완료
      shipYn: shippedRef.current?.value ?? "",
      labelPrintYn: labelPrintedRef.current?.value ?? "",
      productionDateFrom: producedStartRef.current?.value || "",
      productionDateTo: producedEndRef.current?.value || "",
    };

    Object.entries(values).forEach(([key, value]) => {
      if (value) {
        nextParams.set(key, value);
      } else {
        nextParams.delete(key);
      }
    });

    setSelectedBoxCodes([]);
    setSearchParams(nextParams);
  };

  // 검색 초기화
  const handleReset = () => {
    [producedStartRef, producedEndRef, keywordRef, shippedRef, labelPrintedRef].forEach((ref) => {
      if (ref.current) ref.current.value = "";
    });

    setSelectedBoxCodes([]);
    setSearchParams({ page: "0" }, { replace: true });
  };

  // 페이지 이동 (선택 목록은 현재 페이지 기준이라 함께 초기화)
  const handlePageChange = (newPage: number) => {
    const nextParams = new URLSearchParams(searchParams);

    nextParams.set("page", String(newPage));

    setSelectedBoxCodes([]);
    setSearchParams(nextParams);
  };

  // 정렬 변경 (목록이 바뀌므로 선택 목록도 함께 초기화)
  const handleBoxSortingChange: typeof handleSortingChange = (updater) => {
    setSelectedBoxCodes([]);
    handleSortingChange(updater);
  };

  // ── 라벨 인쇄 (QR) ────────────────────────────────────────────────────────

  // 모달에 넘길 QR 라벨 목록 (선택된 박스만, 박스마다 라벨 1장)
  //  - 첫 줄(굵게): LOT번호만 (한 줄에 다 넣으면 말줄임(…)으로 잘려서 분리)
  //  - 둘째 줄    : 품목명 · 박스 순번 · 생산일자 (왼쪽) / 수량+단위 (오른쪽)
  //  - QR 값      : 박스코드 (스캔 시 박스 식별)
  // 품목코드는 LOT번호에 이미 들어 있어(LOT-HEMP_POWDER-...) 라벨에서는 생략한다
  const labelItems: QrLabelItem[] = useMemo(
    () =>
      boxes
        .filter((b) => selectedBoxCodes.includes(b.boxCode))
        .map((b) => {
          const subParts = [b.itemNm || b.itemCode || "-", `박스 ${formatBoxSeq(b)}`];
          if (b.productionDate) subParts.push(b.productionDate);
          return {
            id: b.boxCode,
            qrValue: b.boxCode,
            title: b.lotCode || "-",
            name: subParts.join(" · "),
            qty: b.qty ?? undefined, // undefined 이면 수량 숨김
            unit: b.unit,
          };
        }),
    [boxes, selectedBoxCodes],
  );

  const handleOpenLabelModal = () => {
    if (selectedBoxCodes.length === 0) {
      window.alert("인쇄할 항목을 최소 1개 이상 선택해주세요.");
      return;
    }
    setIsLabelModalOpen(true);
  };

  const handleCloseLabelModal = () => {
    if (isPrintSubmitting) return;
    setIsLabelModalOpen(false);
  };

  // 인쇄창이 닫힌 뒤 → 정상 출력 여부를 재확인하고, 확인한 경우에만 출력완료 상태로 변경(PUT)
  const handleLabelPrinted = useCallback(async () => {
    // 재확인 창이 떠 있는 동안 선택이 바뀌어도 처음 대상이 유지되도록 먼저 복사해 둔다
    const boxCodes = labelItems.map((item) => item.id);
    if (boxCodes.length === 0) return;

    const confirmed = window.confirm(
      `라벨이 정상 출력됐나요?\n[확인]을 누르면 선택한 ${boxCodes.length}건이 출력완료로 바뀝니다.`,
    );
    if (!confirmed) return;

    setIsPrintSubmitting(true);
    try {
      await LotApi.putBoxLabelPrint({ boxCodes });
      // 응답을 기다리는 사이 화면을 벗어났다면 이후 알림/상태 변경 생략
      if (!mountedRef.current) return;

      window.alert(`${boxCodes.length}건이 라벨 출력완료로 처리되었습니다.`);
      setIsLabelModalOpen(false);
      setSelectedBoxCodes([]);
      await loadBoxes();
    } catch (error) {
      if (!mountedRef.current) return;
      console.error("라벨 출력 상태 변경 실패:", error);
      const message = axios.isAxiosError(error) ? error.response?.data?.message : null;
      window.alert(
        `${message || "출력 상태 변경에 실패했습니다."}\n라벨 인쇄는 진행되었을 수 있으니 확인 후 다시 시도해주세요.`,
      );
    } finally {
      if (mountedRef.current) setIsPrintSubmitting(false);
    }
  }, [labelItems, loadBoxes]);

  // ── 테이블 ────────────────────────────────────────────────────────────────

  const columns: ColumnDef<LotBoxResponse>[] = useMemo(
    () => [
      {
        id: "select",
        header: () => (
          <input
            type="checkbox"
            className="checkbox"
            onChange={(e) => {
              setSelectedBoxCodes(e.target.checked ? boxes.map((b) => b.boxCode) : []);
            }}
            checked={selectedBoxCodes.length === boxes.length && boxes.length > 0}
            style={{ cursor: "pointer", width: "16px", height: "16px" }}
          />
        ),
        cell: ({ row }) => (
          <input
            type="checkbox"
            className="checkbox"
            checked={selectedBoxCodes.includes(row.original.boxCode)}
            onChange={() => {
              setSelectedBoxCodes((prev) =>
                prev.includes(row.original.boxCode)
                  ? prev.filter((code) => code !== row.original.boxCode)
                  : [...prev, row.original.boxCode],
              );
            }}
            style={{ cursor: "pointer", width: "16px", height: "16px" }}
          />
        ),
        meta: { width: "50px" },
      },
      {
        accessorKey: "boxCode",
        header: "박스코드",
      },
      {
        accessorKey: "lotCode",
        header: "LOT번호",
      },
      {
        // 서버 정렬은 boxSeq 기준 (boxCount 는 정렬 불가)
        accessorKey: "boxSeq",
        header: "박스",
        cell: ({ row }) => formatBoxSeq(row.original),
      },
      // 품목 / 생산일자 / 출고여부는 박스 목록 API 가 정렬을 지원하지 않는다 (요청 시 500)
      {
        accessorKey: "itemNm",
        header: "품목",
        enableSorting: false,
        cell: ({ row }) => row.original.itemNm || row.original.itemCode,
      },
      {
        // 박스 목록 API 의 정렬 가능 항목에 qty 는 없다
        accessorKey: "qty",
        header: "수량",
        enableSorting: false,
        cell: ({ row }) => {
          const { qty, unit } = row.original;
          return qty == null ? "-" : `${qty.toLocaleString()} ${unit ?? ""}`.trim();
        },
      },
      {
        accessorKey: "productionDate",
        header: "생산일자",
        enableSorting: false,
      },
      {
        // shipYn: 0 = 미출고, 1 = 출고완료
        accessorKey: "shipYn",
        header: "출고여부",
        enableSorting: false,
        cell: ({ getValue }) => {
          const val = getValue<number>();
          return <Badge tone={val === 1 ? "good" : "muted"}>{SHIP_YN_LABEL[val] ?? SHIP_YN_LABEL[0]}</Badge>;
        },
      },
      {
        // API 응답 필드명: labelPrintYn (1 = 출력완료)
        accessorKey: "labelPrintYn",
        header: "라벨출력상태",
        cell: ({ getValue }) => {
          const val = getValue<number>();
          return <Badge tone={val === 1 ? "good" : "muted"}>{val === 1 ? "출력완료" : "미출력"}</Badge>;
        },
      },
    ],
    [boxes, selectedBoxCodes],
  );

  return (
    <section className="screenStack">
      <Panel title={lotFlowPanel.title} className="lotFlowPanel">
        <ol
          className="fshStepper"
          aria-label="LOT 흐름"
          style={{ "--steps": flowSteps.length, margin: 0 } as CSSProperties}
        >
          {flowSteps.map((step, i) => (
            <li
              key={step.name}
              className={`fshStep is-${step.tone}`}
              aria-current={step.tone === "now" ? "step" : undefined}
            >
              <span className="fshStep__dot" aria-hidden="true">
                {step.tone === "done" ? (
                  <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                    <path
                      d="M3 7.5l2.5 2.5L11 4.5"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                ) : (
                  i + 1
                )}
              </span>
              <div className="fshStep__body">
                <b>{step.name}</b>
                <span>{step.desc}</span>
              </div>
            </li>
          ))}
        </ol>
      </Panel>

      <Panel
        title="식품 LOT관리 목록"
        action={
          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
            <button type="button" className="ghostButton" onClick={handleOpenLabelModal}>
              선택 라벨 인쇄 ({selectedBoxCodes.length}건)
            </button>
          </div>
        }
        toolbar={<SearchBand fields={searchFields} onSearch={handleSearch} onReset={handleReset} />}
      >
        <div className="relative min-h-[300px]">
          {isLoading ? (
            <div className="absolute inset-0 flex items-center justify-center">
              <Spinner />
            </div>
          ) : (
            <>
              <CusTable
                data={boxes}
                columns={columns}
                sorting={sorting}
                onSortingChange={handleBoxSortingChange}
                noDataMessage="조회된 LOT 박스가 없습니다."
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

      <QrLabelPrintModal
        isOpen={isLabelModalOpen}
        onClose={handleCloseLabelModal}
        items={labelItems}
        modalTitle={`LOT 박스 라벨 인쇄 미리보기 (${labelItems.length}건)`}
        onPrinted={handleLabelPrinted}
        isBusy={isPrintSubmitting}
      />
    </section>
  );
}
