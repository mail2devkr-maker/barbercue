"use client";

import type { ConciergeAvailabilityDto, ConciergeChatDto, ConciergeSendInput } from "@barbercue/shared";
import { ApiError, apiFetch } from "./api";
import { conciergeEnabled } from "./dashboard-flags";
import { recognizerCtor } from "./voice-conversation";

export { conciergeEnabled };

/** FastQue AI Concierge client. The server decides every fact, price, permission and booking. */
export function cgApi<T>(path: string, method: "GET" | "POST" | "PATCH" | "DELETE" = "GET", body?: unknown, headers?: Record<string, string>): Promise<T> {
  return apiFetch<T>(`concierge/${path}`, { method, headers, body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body) });
}
export function cgError(err: unknown): string {
  if (err instanceof ApiError) {
    const issues = (err.details as { issues?: { message: string }[] } | undefined)?.issues;
    return issues?.length ? issues.map((i) => i.message).join(" · ") : err.message;
  }
  return "Something went wrong. Please try again.";
}
export const cgId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export interface ChatKey {
  id: string;
  token: string;
}
/** This tab only: closing it forgets the chat key. It must outlive the trip to the sign-in page. */
const slot = (salonId?: string) => `fq_concierge_${salonId ?? "fastque"}`;
export function loadChat(salonId?: string): (ChatKey & { open: boolean }) | null {
  try {
    return JSON.parse(sessionStorage.getItem(slot(salonId)) ?? "null") as ChatKey & { open: boolean };
  } catch {
    return null;
  }
}
export function saveChat(salonId: string | undefined, v: (ChatKey & { open: boolean }) | null): void {
  try {
    if (v) sessionStorage.setItem(slot(salonId), JSON.stringify(v));
    else sessionStorage.removeItem(slot(salonId));
  } catch {
    /* private mode: the chat lives as long as the page */
  }
}

const key = (k: ChatKey) => ({ "x-concierge-token": k.token });
export const chatAvailable = (salonId?: string) => cgApi<ConciergeAvailabilityDto>(`chat/available${salonId ? `?salonId=${salonId}` : ""}`);
export const chatStart = (salonId?: string) => cgApi<ConciergeChatDto>("chat", "POST", salonId ? { salonId } : {});
export const chatRead = (k: ChatKey, after: number) => cgApi<ConciergeChatDto>(`chat/${k.id}?after=${after}`, "GET", undefined, key(k));
export const chatSend = (k: ChatKey, after: number, body: ConciergeSendInput) => cgApi<ConciergeChatDto>(`chat/${k.id}/messages?after=${after}`, "POST", body, key(k));
export function chatPhoto(k: ChatKey, after: number, file: File) {
  const f = new FormData();
  f.append("photo", file);
  return cgApi<ConciergeChatDto>(`chat/${k.id}/photo?after=${after}`, "POST", f, key(k));
}

/** One spoken sentence, turned into text by the browser. The visitor reads it before sending. */
export function listenOnce(lang: string, onText: (t: string) => void, onEnd: () => void): (() => void) | null {
  const Ctor = recognizerCtor();
  if (!Ctor) return null;
  const r = new Ctor();
  r.lang = lang;
  r.interimResults = false;
  r.continuous = false;
  r.maxAlternatives = 1;
  r.onresult = (e) => onText(Array.from(e.results, (x) => x[0].transcript).join(" "));
  r.onerror = null;
  r.onend = onEnd;
  try {
    r.start();
  } catch {
    return null;
  }
  return () => r.abort();
}
