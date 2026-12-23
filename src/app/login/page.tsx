'use client';

import { useRouter } from 'next/navigation';
import SignInCard from './components/sign-in-card';

export default function LoginPage() {
  const router = useRouter();
  return (
    <main className="ka-login">
      <SignInCard onEntered={() => router.push('/')} />
    </main>
  );
}
