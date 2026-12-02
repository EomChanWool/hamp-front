import { useCallback, useEffect, useState } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { AddressSearchInput } from "@/components/common/AddressSearchInput";
import { formatDateTime } from "@/utils/common";
import { isValidPhone } from "@/utils/common";
import axios from "axios";
import {
  BusinessPartnerApi,
  BP_DIVISION,
  BP_DIVISION_LABEL,
  type BusinessPartnerResponse,
  type BusinessPartnerUpdateRequest,
} from "@/api/sales/BusinessPartner";
import Spinner from "@/components/common/Spinner";
import { DetailLayout, type DetailSection } from "@/pages/layout/DetailLayout";

/** 이 페이지의 거래처 소속 (인피영업관리 = 섬유) */
const DIVISION = BP_DIVISION.FIBER;
/** 이 페이지의 기본 경로 */
const BASE_PATH = "/inpi-sales/business-partner";

/** 응답 → 폼 값 변환 */
const toForm = (data: BusinessPartnerResponse): Record<string, string> => ({
  bpCode: data.bpCode,
  bpNm: data.bpNm || "",
  ceoNm: data.ceoNm || "",
  phone: data.phone || "",
  address: data.address || "",
  managerNm: data.managerNm || "",
  managerPhone: data.managerPhone || "",
  createdAt: formatDateTime(data.createdAt),
});

export function InpiSalesBusinessPartnerDetailPage() {
  const { bpCode } = useParams<{ bpCode: string }>();
  const navigate = useNavigate();
  const location = useLocation();

  const [partner, setPartner] = useState<BusinessPartnerResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [form, setForm] = useState<Record<string, string>>({});

  const isBusy = isUpdating || isDeleting;

  const goList = useCallback(() => {
    navigate({ pathname: BASE_PATH, search: location.search });
  }, [navigate, location.search]);

  // 필드 정의: 헤더/섹션 구조에 맞게 그룹핑
  const sections: DetailSection<BusinessPartnerResponse>[] = [
    {
      title: "기본 정보",
      fields: [
        { label: "거래처명", key: "bpNm", editable: true, maxLength: 100 },
        { label: "대표자명", key: "ceoNm", editable: true, maxLength: 100 },
        { label: "전화번호", key: "phone", editable: true, maxLength: 30 },
      ],
    },
    {
      title: "주소 정보",
      fields: [
        {
          label: "주소",
          key: "address",
          editable: true,
          renderEditor: (value, onChange, disabled) => (
            <AddressSearchInput value={value} onChange={onChange} disabled={disabled} />
          ),
        },
      ],
    },
    {
      title: "담당자 정보",
      fields: [
        { label: "담당자명", key: "managerNm", editable: true, maxLength: 100 },
        { label: "담당자 연락처", key: "managerPhone", editable: true, maxLength: 30 },
      ],
    },
  ];

  // 상세 데이터 조회
  const fetchPartnerDetail = useCallback(async () => {
    if (!bpCode) return;
    setIsLoading(true);

    try {
      const response = await BusinessPartnerApi.getDetail(bpCode);
      const data = response.data;

      if (!data) return;

      // 다른 소속 거래처를 URL로 직접 접근한 경우 차단
      if (data.bpDivision && data.bpDivision !== DIVISION) {
        alert(`${BP_DIVISION_LABEL[DIVISION]} 거래처가 아닙니다.`);
        goList();
        return;
      }

      setPartner(data);
      setForm(toForm(data));
    } catch (error) {
      console.error("거래처 상세 조회 실패:", error);
      alert("상세 정보를 불러오는 중 오류가 발생했습니다.");
      goList();
    } finally {
      setIsLoading(false);
    }
  }, [bpCode, goList]);

  useEffect(() => {
    fetchPartnerDetail();
  }, [fetchPartnerDetail]);

  // 수정 모드 취소 시 롤백
  useEffect(() => {
    if (partner && !isEditing) {
      setForm(toForm(partner));
    }
  }, [isEditing, partner]);

  // 수정 폼 유효성 검사
  const validateForm = (): boolean => {
    // 전화번호: 선택 입력, 값이 있으면 형식 검사
    if (!isValidPhone(form.phone)) {
      alert("전화번호 형식이 올바르지 않습니다.\n예: 02-1234-5678, 010-1234-5678");
      return false;
    }

    // 담당자 연락처: 선택 입력, 값이 있으면 형식 검사
    if (!isValidPhone(form.managerPhone)) {
      alert("담당자 연락처 형식이 올바르지 않습니다.\n예: 010-1234-5678");
      return false;
    }

    return true;
  };

  // 저장 처리 (소속은 변경 불가하므로 전송하지 않음)
  const handleSave = async () => {
    if (!partner || isUpdating) return;

    // 저장 전 유효성 검사 (실패 시 API 호출하지 않음)
    if (!validateForm()) return;

    setIsUpdating(true);
    try {
      // 빈 문자열은 null로 변환하여 전송
      const updatePayload: BusinessPartnerUpdateRequest = {
        bpNm: form.bpNm?.trim() || null,
        ceoNm: form.ceoNm?.trim() || null,
        phone: form.phone?.trim() || null,
        address: form.address?.trim() || null,
        managerNm: form.managerNm?.trim() || null,
        managerPhone: form.managerPhone?.trim() || null,
      };

      await BusinessPartnerApi.update(partner.bpCode, updatePayload);
      alert("수정되었습니다.");
      await fetchPartnerDetail();
      setIsEditing(false);
    } catch (err) {
      console.error("거래처 수정 실패:", err);
      const errorMessage = axios.isAxiosError(err) ? err.response?.data?.message : null;
      alert(errorMessage || "수정에 실패했습니다.");
    } finally {
      setIsUpdating(false);
    }
  };

  // 삭제 처리
  const handleDelete = async () => {
    if (!partner || isDeleting) return;

    const confirmed = window.confirm(`${partner.bpNm || partner.bpCode} 거래처를 삭제하시겠습니까?`);
    if (!confirmed) return;

    setIsDeleting(true);
    try {
      await BusinessPartnerApi.delete(partner.bpCode);
      alert("거래처가 삭제되었습니다.");
      goList();
    } catch (error) {
      console.error("거래처 삭제 실패:", error);
      const message = axios.isAxiosError(error) ? error.response?.data?.message : null;
      alert(message || "거래처 삭제에 실패했습니다.");
    } finally {
      setIsDeleting(false);
    }
  };

  if (isLoading && !partner) {
    return (
      <section className="screenStack">
        <div className="detailCard">
          <div className="flex justify-center p-10">
            <Spinner />
          </div>
        </div>
      </section>
    );
  }

  if (!partner) return null;

  return (
    <section className="screenStack">
      <DetailLayout
        title={partner.bpNm || partner.bpCode}
        subtitle={form.bpCode}
        meta={`${BP_DIVISION_LABEL[DIVISION]} · 등록일자 ${form.createdAt}`}
        sections={sections}
        form={form}
        isEditing={isEditing}
        isBusy={isBusy}
        onChangeField={(key, val) => setForm((prev) => ({ ...prev, [key]: val }))}
        onSubmit={(e) => {
          e.preventDefault();
          handleSave();
        }}
        footerLeft={
          isEditing && (
            <button
              type="button"
              className="btnDanger"
              onClick={handleDelete}
              disabled={isBusy}
            >
              {isDeleting ? "삭제 처리 중..." : "거래처 삭제"}
            </button>
          )
        }
        footerRight={
          isEditing ? (
            <>
              <button
                type="button"
                className="ghostButton"
                onClick={() => setIsEditing(false)}
                disabled={isBusy}
              >
                취소
              </button>
              <button
                type="button"
                className="primaryButton"
                onClick={handleSave}
                disabled={isBusy}
              >
                {isUpdating ? "저장 중..." : "저장"}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="ghostButton"
                onClick={goList}
                disabled={isBusy}
              >
                목록
              </button>
              <button
                type="button"
                className="primaryButton"
                onClick={() => setIsEditing(true)}
                disabled={isBusy}
              >
                수정
              </button>
            </>
          )
        }
      />
    </section>
  );
}
