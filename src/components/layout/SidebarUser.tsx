'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import RowMenu from '@/components/RowMenu';
import ActionResultDialog from '@/components/ActionResultDialog';
import ChangePasswordModal from '@/components/layout/ChangePasswordModal';
import SecondFactorModal from '@/components/layout/SecondFactorModal';

/** The employee card at the foot of the sidebar; it opens the password, second-step and sign-out commands. */
export default function SidebarUser() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const [passwordOpen, setPasswordOpen] = React.useState(false);
  const [secondFactorOpen, setSecondFactorOpen] = React.useState(false);
  const [result, setResult] = React.useState<string | null>(null);
  const name = user?.employee_username || 'User';

  const leave = () => {
    logout();
    router.push('/login');
  };

  return (
    <div className="ka-sidebar__me">
      <RowMenu
        label={`บัญชี ${name}`}
        triggerClassName="ka-me"
        trigger={
          <>
            <span className="ka-me__avatar" aria-hidden="true">{name.charAt(0).toUpperCase()}</span>
            <span className="ka-me__text">
              <strong>{name}</strong>
              <span>Admin</span>
            </span>
          </>
        }
        items={[
          { label: 'เปลี่ยนรหัสผ่าน', icon: 'key', onSelect: () => setPasswordOpen(true) },
          { label: 'ยืนยันตัวตนสองขั้น', icon: 'lock', onSelect: () => setSecondFactorOpen(true) },
          { label: 'ออกจากระบบ', icon: 'logout', onSelect: leave },
        ]}
      />
      <ChangePasswordModal
        isOpen={passwordOpen}
        onClose={() => setPasswordOpen(false)}
        onChanged={() => {
          setPasswordOpen(false);
          setResult('เปลี่ยนรหัสผ่านแล้ว เครื่องอื่นที่เข้าสู่ระบบค้างไว้ต้องเข้าสู่ระบบใหม่ด้วยรหัสผ่านใหม่');
        }}
      />
      {secondFactorOpen && (
        <SecondFactorModal
          // Another tab may have signed in as someone else: nothing of the first account stays open.
          key={user?.employee_id}
          onClose={() => setSecondFactorOpen(false)}
          onChanged={() => {
            setSecondFactorOpen(false);
            setResult('เปลี่ยนเครื่องแล้ว เครื่องอื่นต้องเข้าสู่ระบบใหม่');
          }}
          onCleared={leave}
        />
      )}
      <ActionResultDialog
        isOpen={result !== null}
        status="success"
        action="update"
        message={result ?? undefined}
        onClose={() => setResult(null)}
      />
    </div>
  );
}
