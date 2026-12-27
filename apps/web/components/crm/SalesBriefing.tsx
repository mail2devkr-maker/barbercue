import type { SalesBrief } from "@barbercue/shared";
import s from "./crm.module.css";

const LANGUAGE = { en: "English", hinglish: "Hinglish", hi: "Hindi" } as const;

/** What the employee should know before the visit; also shown to admins. No admin styles here: the app shows this page too. */
export function SalesBriefing({ b }: { b: SalesBrief }) {
  const part = (title: string, x: string | string[]) => (x.length ? <div><dt>{title}</dt><dd>{Array.isArray(x) ? <ul style={{ margin: 0, paddingInlineStart: 18 }}>{x.map((v, i) => <li key={i}>{v}</li>)}</ul> : x}</dd></div> : null);
  return (
    <dl className={s.briefing}>
      {part("Why they are interested", b.why)}
      {part("What they expect", b.expects)}
      {part("Worries", b.concerns)}
      {part("Already told", b.communicated)}
      {part("Show", b.show)}
      {part("May ask", b.mayAsk)}
      {part("Offers allowed", b.offers)}
      {part("How to start", b.approach)}
      {part("Goal", b.target)}
      {part("Uses today", b.competitor ?? "")}
      {part("Language", LANGUAGE[b.language] ?? b.language)}
    </dl>
  );
}
