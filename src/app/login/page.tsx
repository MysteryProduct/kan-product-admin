'use client';

import { useRouter } from 'next/navigation';
import { session } from '@/lib/auth-storage';
import SignInCard from './components/sign-in-card';

export default function LoginPage() {
  const router = useRouter();
  return (
    <main className="ka-login">
      {/* A page that belonged to someone else is on its way out by itself. */}
      <SignInCard onEntered={() => session.leaving || router.push('/')} />
    </main>
  );
}
