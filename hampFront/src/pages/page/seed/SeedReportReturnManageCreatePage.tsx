import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import { ChevronLeftIcon } from "@heroicons/react/24/outline";
import Spinner from "@/components/common/Spinner";
import {
  HullReportApi,
  type HullReportCandidateResponse,
} from "@/api/seed/HullReport";
import { formatDateTime } from "@/utils/common";
import "@pages/page/seed/Seed.css";

const NOTE_MAX_LENGTH = 255;
const LIST_PATH = "/seed/report-return-manage";

function getServerErrorMessage(error: unknown, fallback: string): string {
  if (axios.isAxiosError(error)) {
    const message = error.response?.data?.message;
    if (typeof message === "string" && message.trim()) {
      return message;
    }
  }
  return fallback;
}

export function SeedReportReturnManageCreatePage() {
  const navigate = useNavigate();

  const [candidates, setCandidates] = useState<HullReportCandidateResponse[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedWorkIds, setSelectedWorkIds] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;

    HullReportApi.getUnreportedBatches()
      .then((response) => {
        if (!active) return;
        setCandidates(response.data ?? []);
      })
      .catch((error) => {
        console.error("미신고 전처리 배치 목록 조회 실패:", error);
        if (active) {
          window.alert(getServerErrorMessage(error, "신고 대상 목록을 불러오는 중 오류가 발생했습니다."));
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
  }, []);

  const selectedWorkIdSet = useMemo(() => new Set(selectedWorkIds), [selectedWorkIds]);

  const selectedCount = selectedWorkIds.length;

  const isAllSelected =
    candidates.length > 0 && candidates.every((item) => selectedWorkIdSet.has(item.workId));

  const isSomeSelected =
    !isAllSelected && candidates.some((item) => selectedWorkIdSet.has(item.workId));

  const selectedTotalQty = useMemo(() => {
    const sum = candidates
      .filter((item) => selectedWorkIdSet.has(item.workId))
      .reduce((acc, item) => acc + (item.hullQty ?? 0), 0);
    return Math.round(sum * 100) / 100;
  }, [candidates, selectedWorkIdSet]);

  const handleToggleRow = (workId: string) => {
    setSelectedWorkIds((prev) =>
      prev.includes(workId) ? prev.filter((id) => id !== workId) : [...prev, workId],
    );
  };

  const handleToggleAll = (checked: boolean) => {
    setSelectedWorkIds(checked ? candidates.map((item) => item.workId) : []);
  };

  const handleClearSelection = () => {
    setSelectedWorkIds([]);
  };

  const handleGoList = () => {
    navigate(LIST_PATH);
  };

  const handleSubmit = async () => {
    if (selectedWorkIds.length === 0 || submittingRef.current) return;

    const confirmed = window.confirm(
      `선택한 ${selectedWorkIds.length}건(합계 ${selectedTotalQty.toLocaleString()} kg)으로 껍질 신고를 등록하시겠습니까?`,
    );
    if (!confirmed) return;

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const trimmedNote = note.trim();
      await HullReportApi.create({
        workIds: selectedWorkIds,
        ...(trimmedNote ? { note: trimmedNote } : {}),
      });

      if (!isMountedRef.current) return;
      window.alert("껍질 신고가 등록되었습니다.");
      navigate(LIST_PATH);
    } catch (error) {
      console.error("껍질 신고 등록 실패:", error);
      if (isMountedRef.current) {
        window.alert(getServerErrorMessage(error, "껍질 신고 등록에 실패했습니다."));
      }
    } finally {
      submittingRef.current = false;
      if (isMountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  return (
    <section className="screenStack hullCreate">
      <div>
        <button
          type="button"
          className="hullBackLink"
          onClick={handleGoList}
          disabled={isSubmitting}
        >
          <ChevronLeftIcon className="hullBackLink__icon" aria-hidden="true" />
          <span>목록으로</span>
        </button>
      </div>

      <div className="hullDetailBody">
        {/* 신고 대상 */}
        <div className="hullDetailCard hullPick">
          <div className="hullDetailCard__head">
            <h3 className="hullDetailCard__title">미신고 배치</h3>
            <span className="hullDetailCard__count">{candidates.length}</span>
            {selectedCount > 0 && (
              <button
                type="button"
                className="hullPick__clear"
                onClick={handleClearSelection}
                disabled={isSubmitting}
              >
                선택 해제
              </button>
            )}
          </div>

          <div className="relative min-h-[220px]">
            {isLoading ? (
              <div className="seedLoading">
                <Spinner />
              </div>
            ) : candidates.length === 0 ? (
              <div className="seedEmptyState">신고 대상 배치가 없습니다.</div>
            ) : (
              <div className="hullPick__scroll">
                <table className="hullPickTable">
                  <thead>
                    <tr>
                      <th>
                        <input
                          type="checkbox"
                          className="checkbox"
                          aria-label="신고 대상 전체 선택"
                          checked={isAllSelected}
                          ref={(el) => {
                            if (el) el.indeterminate = isSomeSelected;
                          }}
                          onChange={(e) => handleToggleAll(e.target.checked)}
                        />
                      </th>
                      <th>작업지시</th>
                      <th>거래처</th>
                      <th className="is-num">껍질수량</th>
                      <th>완료일시</th>
                    </tr>
                  </thead>
                  <tbody>
                    {candidates.map((item) => {
                      const checked = selectedWorkIdSet.has(item.workId);
                      return (
                        <tr
                          key={item.workId}
                          className={checked ? "is-selected" : undefined}
                          onClick={() => handleToggleRow(item.workId)}
                        >
                          <td onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              className="checkbox"
                              aria-label={`배치 ${item.workId} 선택`}
                              checked={checked}
                              onChange={() => handleToggleRow(item.workId)}
                            />
                          </td>
                          <td className="hullPick__code">{item.workId}</td>
                          <td>{item.bpNm || item.bpCode || "-"}</td>
                          <td className="is-num">
                            {(item.hullQty ?? 0).toLocaleString()} kg
                          </td>
                          <td className="is-muted">
                            {item.completedAt ? formatDateTime(item.completedAt) : "-"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* 신고 요약 + 비고 + 등록 */}
        <aside className="hullDetailCard hullCreateSide">
          <h3 className="hullDetailCard__title">신고 요약</h3>

          <dl className="hullCreateSummary">
            <div className="hullCreateSummary__key">
              <dt>껍질 합계</dt>
              <dd>
                {selectedTotalQty.toLocaleString()}
                <span className="hullDetailStat__unit">kg</span>
              </dd>
            </div>
            <div className="hullCreateSummary__row">
              <dt>선택 배치</dt>
              <dd>
                {selectedCount} / {candidates.length}
                <span className="hullDetailStat__unit">건</span>
              </dd>
            </div>
          </dl>

          <div className="hullDecision__field">
            <div className="hullCreateSide__labelRow">
              <label htmlFor="hull-create-note" className="hullKvLabel">
                비고 (선택)
              </label>
              <span className="hullCreateSide__counter">
                {note.length}/{NOTE_MAX_LENGTH}
              </span>
            </div>
            <textarea
              id="hull-create-note"
              className="hullTextarea"
              rows={4}
              maxLength={NOTE_MAX_LENGTH}
              placeholder="비고를 입력하세요"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              disabled={isSubmitting}
            />
          </div>

          <button
            type="button"
            className="hullPrimaryBtn hullBtnBlock"
            onClick={handleSubmit}
            disabled={selectedCount === 0 || isSubmitting}
          >
            {isSubmitting ? "등록 중..." : "신고 등록"}
          </button>

          {selectedCount === 0 && (
            <p className="hullDecision__hint">신고할 배치를 선택하세요.</p>
          )}
        </aside>
      </div>
    </section>
  );
}