import { formatPaise } from "@barbercue/shared";
import s from "./concierge.module.css";

export interface ConciergeNumbers {
  days: number; conversations: number; byChannel: Record<string, number>; handedOver: number; waitingNow: number; bookings: number; queueJoins: number; conversionPercent: number | null;
  bookedValuePaise: number; completedValuePaise: number; upsellCompletedPaise: number; receivedPaise: number; cancelled: number; missed: { offeredNotBooked: number; waitingForATime: number };
  popularServices: { name: string; count: number }[]; rating: number | null; ratings: number; safety: { repliesBlocked: number; failedChanges: { reason: string; count: number }[]; failedSends: number };
}
export const money = (p: number) => formatPaise(Math.round(p));

export function Stats({ rows }: { rows: [string, string | number, string?][] }) {
  return (
    <div className={s.stats}>
      {rows.map(([label, value, hint]) => <div key={label} className={s.stat}><span className={s.muted}>{label}</span><b>{value}</b>{hint && <span className={s.muted}>{hint}</span>}</div>)}
    </div>
  );
}

export function Numbers({ n }: { n: ConciergeNumbers }) {
  const percent = (v: number) => (n.conversations ? `${Math.round((v / n.conversations) * 100)}%` : "No data yet");
  return (
    <>
      <Stats rows={[
        ["Customers who wrote", n.conversations, `Website ${n.byChannel.WEB ?? 0} · WhatsApp ${n.byChannel.WHATSAPP ?? 0}`],
        ["Bookings by the assistant", n.bookings, n.cancelled ? `${n.cancelled} cancelled later` : undefined],
        ["Live queue joins", n.queueJoins],
        ["Chats that ended in a visit", n.conversionPercent === null ? "No data yet" : `${n.conversionPercent}%`],
        ["Booked value", money(n.bookedValuePaise), "Confirmed and completed bookings"],
        ["Completed value", money(n.completedValuePaise), "Visits that happened"],
        ["Money recorded", money(n.receivedPaise), "From bills or online payment"],
        ["From suggested extras", money(n.upsellCompletedPaise), "Completed visits only"],
        ["Handed to a person", percent(n.handedOver), `${n.waitingNow} waiting now`],
        ["Offered but not booked", n.missed.offeredNotBooked, `${n.missed.waitingForATime} asked to wait for a time`],
        ["Customer rating", n.rating ?? "No data yet", `${n.ratings} answers`],
        ["Unsafe answers stopped", n.safety.repliesBlocked, "Replaced before the customer saw them"],
      ]} />
      <div className={s.grid}>
        <section className={s.box}><h2>Services booked most by chat</h2>{n.popularServices.length ? n.popularServices.map((p) => <div key={p.name} className={s.between}><span>{p.name}</span><b>{p.count}</b></div>) : <p className={s.muted}>No data yet</p>}</section>
        <section className={s.box}><h2>What went wrong</h2>{n.safety.failedChanges.map((f) => <div key={f.reason} className={s.between}><span>{f.reason}</span><b>{f.count}</b></div>)}<div className={s.between}><span>WhatsApp messages not delivered</span><b>{n.safety.failedSends}</b></div></section>
      </div>
    </>
  );
}
