import { FoodFinishEntryPanel } from './FoodFinishEntryPanel'

export function FoodProductionResultsPage() {
  return (
    <section className="screenStack foodResultsPage">
      {/* 최종공정 산출 입력 (포장구역 PC) - WorkPerformance API 연동 */}
      <FoodFinishEntryPanel onRegistered={() => undefined} />
    </section>
  )
}
