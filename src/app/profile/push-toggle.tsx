"use client";

import { useEffect, useState, useTransition } from "react";
import { cls } from "@/components/ui";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/messages";
import { removePushSubscription, savePushSubscription, sendTestPush } from "./push-actions";

type State = "loading" | "unsupported" | "ios" | "denied" | "off" | "on";

function keyBytes(base64: string) {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

async function currentState(): Promise<{ state: State; sub: PushSubscription | null }> {
  const standalone = matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone;
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return { state: /iPhone|iPad|iPod/.test(navigator.userAgent) && !standalone ? "ios" : "unsupported", sub: null };
  }
  if (Notification.permission === "denied") return { state: "denied", sub: null };
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  return { state: sub && Notification.permission === "granted" ? "on" : "off", sub };
}

/** Turn notifications on or off for this device, and send a test. */
export function PushToggle() {
  const { m } = useI18n();
  const [state, setState] = useState<State>("loading");
  const [message, setMessage] = useState<{ error?: string; info?: string }>({});
  const [pending, start] = useTransition();

  useEffect(() => {
    let alive = true;
    currentState().then(async ({ state: s, sub }) => {
      if (!alive) return;
      setState(s);
      // Keep the server in step (e.g. the subscription was renewed by the browser).
      if (s === "on" && sub) {
        const j = sub.toJSON();
        await savePushSubscription({ endpoint: sub.endpoint, p256dh: j.keys?.p256dh ?? "", auth: j.keys?.auth ?? "" });
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  const enable = () =>
    start(async () => {
      setMessage({});
      const permission = await Notification.requestPermission();
      if (permission !== "granted") return setState(permission === "denied" ? "denied" : "off");
      try {
        const reg = await navigator.serviceWorker.ready;
        const sub =
          (await reg.pushManager.getSubscription()) ??
          (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "") }));
        const j = sub.toJSON();
        const r = await savePushSubscription({ endpoint: sub.endpoint, p256dh: j.keys?.p256dh ?? "", auth: j.keys?.auth ?? "" });
        if (!r.ok) return setMessage({ error: m.login.errorGeneric });
        setState("on");
      } catch {
        setMessage({ error: m.login.errorGeneric });
      }
    });

  const disable = () =>
    start(async () => {
      setMessage({});
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await removePushSubscription(sub.endpoint);
        await sub.unsubscribe().catch(() => {});
      }
      setState("off");
    });

  const test = () =>
    start(async () => {
      setMessage({});
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (!sub) return setState("off");
      const j = sub.toJSON();
      const r = await sendTestPush({ endpoint: sub.endpoint, p256dh: j.keys?.p256dh ?? "", auth: j.keys?.auth ?? "" });
      setMessage(
        r.ok
          ? { info: fmt(m.push.testSent, { n: r.sent }) }
          : { error: r.error === "push" ? m.push.testFailed : r.error === "config" ? m.push.testConfig : m.login.errorGeneric },
      );
    });

  if (state === "loading") return null;
  return (
    <div className="space-y-2 text-sm">
      {state === "unsupported" && <p className={cls.muted}>{m.push.unsupported}</p>}
      {state === "ios" && <p className={cls.muted}>{m.push.iosInstall}</p>}
      {state === "denied" && <p className={cls.muted}>{m.push.denied}</p>}
      {state === "off" && (
        <button type="button" className={cls.button} disabled={pending} onClick={enable}>{m.push.enable}</button>
      )}
      {state === "on" && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-green-700 dark:text-green-400">{m.push.on}</span>
          <button type="button" className={`${cls.ghost} border border-border`} disabled={pending} onClick={test}>{m.push.test}</button>
          <button type="button" className={cls.ghost} disabled={pending} onClick={disable}>{m.push.disable}</button>
        </div>
      )}
      {message.error && <p role="alert" className="text-red-600 dark:text-red-400">{message.error}</p>}
      {message.info && <p className="text-muted">{message.info}</p>}
    </div>
  );
}
