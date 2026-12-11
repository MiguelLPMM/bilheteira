"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Opening the app close to a session jumps to my ticket. Once per app launch and session
 * (sessionStorage), so going back to the home page doesn't bounce again.
 */
export function AutoOpen({ sessionId }: { sessionId: string }) {
  const router = useRouter();
  useEffect(() => {
    const key = `auto-open:${sessionId}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
    router.replace(`/sessions/${sessionId}?ticket=1`);
  }, [router, sessionId]);
  return null;
}
