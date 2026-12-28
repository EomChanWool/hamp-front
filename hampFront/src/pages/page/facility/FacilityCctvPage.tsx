import { mesScreens } from '@/data/mesScreens'
import { CctvGrid } from '@components/cctv/CctvGrid'
import { useTableData } from '@/hooks/useTableData'

const DEF = mesScreens.facilityCctv

export function FacilityCctvPage() {
  const { filteredRows } =
    useTableData(DEF.rows)

  return (
    <section className="screenStack">
      <CctvGrid rows={filteredRows} />
    </section>
  )
}
