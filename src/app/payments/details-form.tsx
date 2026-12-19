"use client";

import { useState, useTransition } from "react";
import { Feedback, cls } from "@/components/ui";
import { useI18n } from "@/i18n/client";
import { errorText } from "../admin/admin-forms";
import { setPaymentDetails } from "./actions";

/** My Revolut username and MB WAY number (empty = my phone), shown to people who owe me. */
export function PayDetailsForm({ revolut, mbway }: { revolut: string; mbway: string }) {
  const { m } = useI18n();
  const [r, setR] = useState(revolut);
  const [p, setP] = useState(mbway);
  const [msg, setMsg] = useState<{ error?: string; success?: string }>({});
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await setPaymentDetails(r, p);
          setMsg(res.ok ? { success: m.pay.saved } : { error: errorText(res.error, m) });
        });
      }}
    >
      <div className="grid gap-2 sm:grid-cols-2">
        <label className={cls.label}>
          <span>{m.pay.revolutUser}</span>
          <input className={cls.input} value={r} onChange={(e) => setR(e.target.value)} placeholder="@" autoComplete="off" />
        </label>
        <label className={cls.label}>
          <span>{m.pay.mbwayNumber}</span>
          <input className={cls.input} value={p} onChange={(e) => setP(e.target.value)} placeholder={m.pay.mbwayDefault} inputMode="tel" autoComplete="tel" />
        </label>
      </div>
      <button className={cls.button} disabled={pending}>{m.pay.save}</button>
      <Feedback error={msg.error} success={msg.success} />
    </form>
  );
}
