import { savePushSubscription } from "@/app/profile/push-actions";

/** The VAPID public key (base64url) as the bytes PushManager.subscribe wants. */
export function keyBytes(base64: string) {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

export const pushSupported = () =>
  typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** Could notifications be turned on here (supported, not refused, not on yet)? */
export async function canOfferPush(): Promise<boolean> {
  if (!pushSupported() || !process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY) return false;
  if (Notification.permission === "denied") return false;
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  return !(sub && Notification.permission === "granted");
}

/** Ask for permission, subscribe this device and save it for me. */
export async function turnOnPush(): Promise<"on" | "off" | "denied" | "error"> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "off";
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "") }));
    const j = sub.toJSON();
    const r = await savePushSubscription({ endpoint: sub.endpoint, p256dh: j.keys?.p256dh ?? "", auth: j.keys?.auth ?? "" });
    return r.ok ? "on" : "error";
  } catch {
    return "error";
  }
}
