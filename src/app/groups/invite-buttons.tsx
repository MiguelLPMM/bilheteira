"use client";

import { useState, useTransition } from "react";
import { cls } from "@/components/ui";
import { useI18n } from "@/i18n/client";
import { respondInvite } from "./actions";

export function InviteButtons({ inviteId }: { inviteId: string }) {
  const { m } = useI18n();
  const [pending, start] = useTransition();
  const [error, setError] = useState(false);
  const answer = (accept: boolean) =>
    start(async () => {
      const r = await respondInvite(inviteId, accept);
      setError(!!r && !r.ok);
    });
  return (
    <span className="flex items-center gap-2">
      {error && <span className="text-xs text-red-600 dark:text-red-400">{m.admin.errorGeneric}</span>}
      <button type="button" className={cls.ghost} disabled={pending} onClick={() => answer(false)}>{m.invites.decline}</button>
      <button type="button" className={cls.button} disabled={pending} onClick={() => answer(true)}>{m.invites.accept}</button>
    </span>
  );
}
