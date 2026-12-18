"use client";

import { useEffect, useRef } from "react";

type Watcher = { onclose: (() => void) | null; destroy(): void };

/**
 * While `open`, the phone's back gesture (and Esc) calls `close` instead of leaving the page or
 * closing the app. Uses the browser's CloseWatcher (Android Chrome); elsewhere it does nothing.
 */
export function useCloseOnBack(open: boolean, close: () => void) {
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  });
  useEffect(() => {
    const CW = (window as unknown as { CloseWatcher?: new () => Watcher }).CloseWatcher;
    if (!open || !CW) return;
    const w = new CW();
    w.onclose = () => closeRef.current();
    return () => w.destroy();
  }, [open]);
}
