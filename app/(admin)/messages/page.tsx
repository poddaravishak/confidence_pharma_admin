"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { FileText, MessageSquare, Send } from "lucide-react";
import { MessageRow, useMarkThreadReadMutation, useMessagesQuery, useSendMessageMutation } from "@/lib/api/adminApi";
import { apiErrorMessage } from "@/lib/api/types";
import { useAppStore } from "@/lib/store/AppStore";
import { cn } from "@/lib/utils";
import { EmptyState, PageHeader, SearchInput } from "@/components/ui";

const QUICK_REPLIES = [
  "Yes, this medicine is in stock.",
  "We can deliver it today.",
  "Prescription received. We are preparing your order.",
  "Sorry, it is out of stock now. We will tell you when it arrives.",
];

interface Thread {
  customerId: string;
  customerName: string;
  customerStatus?: string;
  messages: MessageRow[];
  last: MessageRow;
  unread: number;
}

const timeText = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  return d.toDateString() === today.toDateString()
    ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString([], { day: "numeric", month: "short" });
};

/** Customer messages from the customer app, saved on the server. Replies are sent to the customer. */
export default function MessagesPage() {
  const { can, notify } = useAppStore();
  const q = useMessagesQuery(undefined, { pollingInterval: 30_000, skipPollingIfUnfocused: true });
  const [sendMessage, sendState] = useSendMessageMutation();
  const [markRead] = useMarkThreadReadMutation();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const threads = useMemo<Thread[]>(() => {
    const map = new Map<string, Thread>();
    for (const m of q.data ?? []) {
      const t = map.get(m.customerId);
      if (t) {
        t.messages.push(m);
        t.last = m;
        if (m.senderType === "CUSTOMER" && !m.isRead) t.unread += 1;
      } else {
        map.set(m.customerId, {
          customerId: m.customerId,
          customerName: m.customerName ?? "Customer",
          customerStatus: m.customerStatus,
          messages: [m],
          last: m,
          unread: m.senderType === "CUSTOMER" && !m.isRead ? 1 : 0,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.last.createdAt.localeCompare(a.last.createdAt));
  }, [q.data]);

  const shown = threads.filter((t) => t.customerName.toLowerCase().includes(search.trim().toLowerCase()));
  const active = threads.find((t) => t.customerId === activeId) ?? threads[0] ?? null;

  // Opening a thread marks the customer's messages as read on the server.
  useEffect(() => {
    if (active && active.unread > 0) void markRead(active.customerId).unwrap().catch(() => undefined);
  }, [active?.customerId, active?.unread]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [active?.customerId, active?.messages.length]);

  const send = async (body: string) => {
    const msg = body.trim();
    if (!msg || !active) return;
    setError(null);
    try {
      await sendMessage({ customerId: active.customerId, messageText: msg }).unwrap();
      setText("");
    } catch (e) {
      const reason = apiErrorMessage(e, "Could not send the message.");
      setError(reason);
      notify(`Message not sent: ${reason}`, "warning");
    }
  };

  const canSend = can("messages", "create");

  return (
    <div className="space-y-5">
      <PageHeader title="Customer messages" description="Questions and photos customers send from the app. Your reply goes straight to the customer." />

      {q.error && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{apiErrorMessage(q.error, "Could not load messages.")}</p>
      )}

      {!q.isLoading && threads.length === 0 ? (
        <EmptyState icon={MessageSquare} title="No messages yet" description="When a customer sends a message from the app, it shows up here." />
      ) : (
        <div className="grid min-h-[560px] grid-cols-1 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs lg:grid-cols-3">
          <div className="space-y-2 border-b border-slate-200 bg-slate-50/60 p-4 lg:border-b-0 lg:border-r">
            <SearchInput value={search} onChange={setSearch} placeholder="Search customer" />
            {q.isLoading && <p className="p-2 text-sm text-apptext-secondary">Loading…</p>}
            {shown.map((t) => (
              <button
                key={t.customerId}
                type="button"
                onClick={() => setActiveId(t.customerId)}
                className={cn(
                  "w-full rounded-xl border p-3 text-left transition",
                  active?.customerId === t.customerId ? "border-brand-light bg-brand-light/60" : "border-transparent bg-white hover:bg-surface"
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-semibold text-brand-primary">{t.customerName}</span>
                  <span className="shrink-0 text-xs text-apptext-secondary">{timeText(t.last.createdAt)}</span>
                </div>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <span className="truncate text-xs text-slate-600">{t.last.messageText || (t.last.attachmentImageUrl ? "Photo" : "")}</span>
                  {t.unread > 0 && (
                    <span className="shrink-0 rounded-full bg-brand-primary px-2 py-0.5 text-xs font-semibold text-white">{t.unread}</span>
                  )}
                </div>
              </button>
            ))}
          </div>

          <div className="flex flex-col p-5 lg:col-span-2">
            {active ? (
              <>
                <div className="border-b border-slate-100 pb-3">
                  <h2 className="text-base font-semibold text-brand-primary">{active.customerName}</h2>
                  {active.customerStatus && <p className="text-xs text-apptext-secondary">KYC: {active.customerStatus.toLowerCase()}</p>}
                </div>

                <div className="max-h-[420px] flex-1 space-y-3 overflow-y-auto py-4">
                  {active.messages.map((m) => {
                    const mine = m.senderType === "ADMIN";
                    return (
                      <div key={m.id} className={cn("flex flex-col", mine ? "items-end" : "items-start")}>
                        <div
                          className={cn(
                            "max-w-[80%] rounded-2xl p-3 text-sm",
                            mine ? "rounded-tr-none bg-brand-primary text-white" : "rounded-tl-none border border-slate-200 bg-surface text-apptext-primary"
                          )}
                        >
                          {m.messageText && <p className="whitespace-pre-wrap">{m.messageText}</p>}
                          {m.attachmentImageUrl && (
                            <a href={m.attachmentImageUrl} target="_blank" rel="noreferrer" className="mt-2 flex items-center gap-2 rounded-lg bg-white/30 p-2 text-xs underline">
                              <FileText className="size-4" aria-hidden />
                              Open photo
                            </a>
                          )}
                        </div>
                        <span className="mt-1 px-1 text-xs text-slate-400">{timeText(m.createdAt)}</span>
                      </div>
                    );
                  })}
                  <div ref={endRef} />
                </div>

                {canSend ? (
                  <>
                    <div className="flex flex-wrap gap-1.5 border-t border-slate-100 py-2">
                      {QUICK_REPLIES.map((r) => (
                        <button
                          key={r}
                          type="button"
                          disabled={sendState.isLoading}
                          onClick={() => void send(r)}
                          className="rounded-full border border-brand-blue/30 bg-brand-light/30 px-3 py-1 text-xs font-medium text-brand-primary transition hover:bg-brand-light disabled:opacity-50"
                        >
                          {r}
                        </button>
                      ))}
                    </div>
                    {error && <p className="pb-2 text-sm text-rose-700">Not sent: {error}</p>}
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && void send(text)}
                        placeholder="Write a reply…"
                        className="flex-1 rounded-xl border border-slate-200 p-2.5 text-sm text-apptext-primary focus:border-brand-primary focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={sendState.isLoading || !text.trim()}
                        onClick={() => void send(text)}
                        className="flex items-center gap-1.5 rounded-xl bg-brand-primary px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-hover disabled:opacity-50"
                      >
                        <Send className="size-4" aria-hidden />
                        {sendState.isLoading ? "Sending…" : "Send"}
                      </button>
                    </div>
                  </>
                ) : (
                  <p className="border-t border-slate-100 pt-3 text-sm text-apptext-secondary">You can read messages but not reply.</p>
                )}
              </>
            ) : (
              <p className="text-sm text-apptext-secondary">Choose a customer to see the messages.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
