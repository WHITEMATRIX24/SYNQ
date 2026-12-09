import type React from 'react';
import { DoorScreen } from '@/components/setup';

// /login, /intern and /login/client share this frame, so switching doors keeps the card on screen and only the pill and greeting move.
export default function DoorLayout({ children }: { children: React.ReactNode }) {
  return <>{children}<DoorScreen /></>;
}
