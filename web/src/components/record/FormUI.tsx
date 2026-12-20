"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { ActionResult } from "@/lib/record";
import { Card, StatusBanner } from "@/components/ui";

export function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-bold text-muted">{label}</span>
      {children}
    </label>
  );
}

export const inputClass =
  "w-full rounded-xl border border-line bg-surface-subtle px-3 py-2.5 text-sm font-semibold text-ink outline-none focus:border-brand";

export function ActionForm({
  action,
  children,
  submitLabel,
}: {
  action: (formData: FormData) => Promise<ActionResult>;
  children: React.ReactNode;
  submitLabel: string;
}) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [formKey, setFormKey] = useState(0);

  return (
    <form
      key={formKey}
      className="space-y-3"
      action={(fd) => {
        start(async () => {
          const res = await action(fd);
          setMsg({ ok: res.ok, text: res.message });
          if (res.ok) {
            setFormKey((k) => k + 1);
            router.refresh();
          }
        });
      }}
    >
      {children}
      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-xl bg-brand px-4 py-3 text-sm font-extrabold text-white transition hover:bg-brand-dark press-card disabled:opacity-60"
      >
        {pending ? "저장 중…" : submitLabel}
      </button>
      {msg ? (
        <StatusBanner tone={msg.ok ? "success" : "error"}>
          {msg.text}
        </StatusBanner>
      ) : null}
    </form>
  );
}

export function Panel({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <h2 className="mb-3 text-[15px] font-extrabold tracking-tight text-ink">
        {title}
      </h2>
      {children}
    </Card>
  );
}
