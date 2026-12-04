import { useNavigate } from 'react-router-dom'
import { PermissionBoard } from '@components/permission/PermissionBoard'
import { Panel } from '@/components/card/Panel'

export function SystemUserPermissionsPage() {
  const navigate = useNavigate()

  return (
    <section className="screenStack">
      {/* 등록 버튼은 Panel action 대신 PermissionBoard 탭 줄 오른쪽에 둔다 */}
      <Panel title="사용자 권한관리 목록">
        <PermissionBoard onRegister={() => navigate("/system/auths/create")} />
      </Panel>
    </section>
  )
}
