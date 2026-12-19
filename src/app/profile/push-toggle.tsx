"use client";

import { useEffect, useState, useTransition } from "react";
import { Switch } from "@/components/switch";
import { cls } from "@/components/ui";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/messages";
import { turnOnPush } from "@/lib/push/browser";
import { PUSH_TOPICS, type PushTopic } from "@/lib/push/topics";
import { removePushSubscription, savePushSubscription, sendTestPush, setPushMuted } from "./push-actions";
import { ReminderForm } from "./reminder-form";

type State = "loading" | "unsupported" | "ios" | "denied" | "off" | "on";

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

/**
 * Notifications: the switch for this device (and a test), then which topics to get (turning
 * the device on starts with all of them) and how long before a session the reminder comes.
 */
export function PushSettings({
  muted: initialMuted,
  reminder,
}: {
  muted: string[];
  reminder: { minutes: number; next: { film: string; startsAt: string; endsAt: string | null } | null };
}) {
  const { m } = useI18n();
  const [state, setState] = useState<State>("loading");
  const [muted, setMuted] = useState(() => new Set(initialMuted));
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

  const saveMuted = (next: Set<string>) => {
    setMuted(next);
    start(async () => {
      const r = await setPushMuted([...next]);
      if (!r.ok) setMessage({ error: m.login.errorGeneric });
    });
  };

  const enable = () =>
    start(async () => {
      setMessage({});
      const r = await turnOnPush();
      if (r === "error") return setMessage({ error: m.login.errorGeneric });
      setState(r);
      if (r === "on") {
        setMuted(new Set());
        await setPushMuted([]);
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
  const topicOn = (t: PushTopic) => !muted.has(t);
  const setTopic = (t: PushTopic, on: boolean) => {
    const next = new Set(muted);
    if (on) next.delete(t);
    else next.add(t);
    saveMuted(next);
  };

  return (
    <div className="space-y-4 text-sm">
      {state === "unsupported" && <p className={cls.muted}>{m.push.unsupported}</p>}
      {state === "ios" && <p className={cls.muted}>{m.push.iosInstall}</p>}
      {state === "denied" && <p className={cls.muted}>{m.push.denied}</p>}
      {(state === "off" || state === "on") && (
        <div className={`${cls.card} space-y-3`}>
          <Switch checked={state === "on"} disabled={pending} onChange={(on) => (on ? enable() : disable())} label={<span className="font-medium">{m.push.switchLabel}</span>} />
          {state === "on" && (
            <button type="button" className={`${cls.ghost} border border-border`} disabled={pending} onClick={test}>{m.push.test}</button>
          )}
        </div>
      )}
      {message.error && <p role="alert" className="text-red-600 dark:text-red-400">{message.error}</p>}
      {message.info && <p className="text-muted">{message.info}</p>}

      {state === "on" && (
        <section className="space-y-2">
          <h3 className="font-medium">{m.push.topicsTitle}</h3>
          <ul className="divide-y divide-border rounded-md border border-border">
            {PUSH_TOPICS.map((t) => (
              <li key={t} className="space-y-3 px-3 py-2.5">
                <Switch checked={topicOn(t)} onChange={(on) => setTopic(t, on)} label={m.push.topics[t]} />
                {t === "reminder" && topicOn("reminder") && <ReminderForm initial={reminder.minutes} next={reminder.next} />}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
