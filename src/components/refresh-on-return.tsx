"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * A phone resumes the app exactly as it was left, maybe hours ago. When the page comes back
 * into view after a while, fetch it again so finished sessions leave and new ones show up.
 */
export function RefreshOnReturn({ afterMs = 60_000 }: { afterMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    let hiddenAt = 0;
    const onChange = () => {
      if (document.visibilityState === "hidden") hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > afterMs) router.refresh();
    };
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, [router, afterMs]);
  return null;
}
