'use client';

import { useLayoutEffect, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import SignInCard from '@/app/login/components/sign-in-card';
import { useAuth } from '@/contexts/AuthContext';

/**
 * Covers the page when its session runs out (TASK-0467). The page stays mounted underneath, so what
 * was typed is still there; it is opaque, because an unattended screen is why sessions run out.
 */
export default function SessionExpiredDialog() {
  const { user, isExpired } = useAuth();
  const pathname = usePathname();
  return user && isExpired && pathname !== '/login' ? <Cover key={user.employee_id} /> : null;
}

function Cover() {
  const { user, logout } = useAuth();
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();

  // Before the page paints, and closed before it is taken out of the page.
  useLayoutEffect(() => {
    const cover = dialog.current;
    if (!cover) return;
    const open = () => {
      // Remembers the focused field, so nothing in the card may take the focus before this.
      cover.showModal();
      cover.querySelector<HTMLInputElement>('input[type="password"]')?.focus();
    };
    open();
    // Dialogs and menus left open underneath listen on the document: Escape or a press here would
    // close them and lose the form, Tab would pull the focus into them.
    const keep = (event: Event) => {
      if (event instanceof KeyboardEvent) {
        if (event.key !== 'Escape' && event.key !== 'Tab') return;
        if (event.key === 'Escape') event.preventDefault();
      }
      event.stopPropagation();
    };
    // The browser may close it anyway after repeated Escapes.
    const reopen = () => cover.isConnected && !cover.open && open();
    window.addEventListener('keydown', keep, true);
    window.addEventListener('mousedown', keep, true);
    cover.addEventListener('close', reopen);
    return () => {
      window.removeEventListener('keydown', keep, true);
      window.removeEventListener('mousedown', keep, true);
      cover.removeEventListener('close', reopen);
      // Gives the focus back to the field it was in.
      cover.close();
    };
  }, []);

  const leave = async () => {
    await logout();
    router.push('/login');
  };

  return (
    <dialog ref={dialog} aria-labelledby="login-title" aria-describedby="login-lead" onCancel={(event) => event.preventDefault()} className="ka-login ka-login--cover">
      <SignInCard returning={user ?? undefined} onLeave={leave} />
    </dialog>
  );
}
