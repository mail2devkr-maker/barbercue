"use client";

import { useState, type FormEvent } from "react";
import { LEAD_NEEDS, MKT_LANGUAGE_NAMES, MKT_PILLARS, MKT_PLATFORMS, MKT_PLATFORM_KEYS, mktBrandSchema, type MktBrand, type MktCharacter } from "@barbercue/shared";
import { apiFetch } from "../../../lib/api";
import ui from "../../owner/owner.module.css";
import c from "../commerce/admin-commerce.module.css";
import s from "../lead-intel/lead-intel.module.css";
import { Card, Loading, Problem, Table, btn, btnMain, day, num, useAction, words } from "../lead-intel/lead-ui";
import { Field, MKT_API, Pick, fileUrl, lang, nameIn, send, useMkt, type MktMe } from "./marketing-ui";
import m from "./marketing.module.css";

interface Series { key: string; name: string; premise: string; pillar: string; language: string; characters: string[]; active: boolean; episodes: number }
interface Asset { key: string; kind: string; title: string; licence: string; source: string; attribution: string | null; people: string; expiresAt: string | null; active: boolean; problem: string | null; url: string | null }
interface Kit { brand: MktBrand; characters: MktCharacter[]; series: Series[]; assets: Asset[]; prices: number[] }
const LICENCES = { OWNED: "Made by FastQue", AI_OWN: "Made with AI by FastQue", STOCK: "Bought stock licence", CC0: "CC0, free to use", CC_BY: "CC BY, needs a credit", PERMISSION: "Written permission" };
const PEOPLE = { NONE: "Nobody can be recognised", AI: "Only people made by AI", CONSENT: "Real people who agreed in writing" };
const lines = (v: FormDataEntryValue | null) => String(v ?? "").split("\n").map((x) => x.trim()).filter(Boolean);

export function BrandKit({ me }: { me: MktMe }) {
  const { data: d, error, load } = useMkt<Kit>("brand");
  if (!d) return error ? <Problem text={error} /> : <Loading />;
  return (
    <>
      <Brand key={JSON.stringify(d.brand)} b={d.brand} prices={d.prices} can={me.can.configure} onSaved={() => void load()} />
      <Characters d={d} me={me} onSaved={() => void load()} />
      <Assets rows={d.assets} me={me} onSaved={() => void load()} />
    </>
  );
}

function Brand({ b, prices, can, onSaved }: { b: MktBrand; prices: number[]; can: boolean; onSaved: () => void }) {
  const act = useAction();
  const [facts, setFacts] = useState(JSON.stringify(b.facts, null, 2));
  const [offers, setOffers] = useState(JSON.stringify(b.offers, null, 2));
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void act.run(async () => {
      let f2: unknown, o2: unknown;
      try {
        [f2, o2] = [JSON.parse(facts), JSON.parse(offers)];
      } catch {
        return "Not saved: the facts or offers are not complete. Check the brackets and commas.";
      }
      const r = mktBrandSchema.safeParse({
        tagline: String(f.get("tagline")), site: String(f.get("site")).trim(), whatsapp: String(f.get("whatsapp")).replace(/\D/g, "") || null, facts: f2, offers: o2,
        accounts: Object.fromEntries(MKT_PLATFORM_KEYS.map((k) => [k, String(f.get(`account.${k}`) ?? "").trim()]).filter(([, v]) => v)),
        voice: lines(f.get("voice")), competitors: lines(f.get("competitors")), publicPeople: lines(f.get("publicPeople")),
        pronunciations: lines(f.get("pronunciations")).map((x) => ({ word: x.split("=")[0].trim(), say: x.split("=").slice(1).join("=").trim() })),
      });
      if (!r.success) return `Not saved. ${r.error.issues[0].path.join(" › ")}: ${r.error.issues[0].message}`;
      await send("brand", r.data, "PUT");
      onSaved();
      return "Saved. New videos use it. Approved ones are checked again before they go out.";
    });
  };
  const area = (name: string, label: string, v: string[], hint: string) => <Field label={label} hint={hint}><textarea name={name} rows={6} defaultValue={v.join("\n")} readOnly={!can} /></Field>;
  return (
    <form onSubmit={save}>
      <Card title="Brand and approved facts" action={can ? <button className={btnMain} disabled={act.busy}>Save</button> : undefined}>
        {act.view}
        <p className={ui.hint}>The agent may only say about FastQue what stands here. Logo, colours and fonts come from the FastQue website. Prices come from the live price list{prices.length ? ` (now: ${prices.map((p) => `₹${num(p)}`).join(", ")})` : ""}.</p>
        <div className={c.form}>
          <Field label="Line under the logo"><input name="tagline" defaultValue={b.tagline} readOnly={!can} maxLength={80} required /></Field>
          <Field label="Website"><input name="site" type="url" defaultValue={b.site} readOnly={!can} required /></Field>
          <Field label="WhatsApp number for owners" hint="With 91 in front. Empty: links go to the enquiry form."><input name="whatsapp" inputMode="numeric" defaultValue={b.whatsapp ?? ""} readOnly={!can} placeholder="91XXXXXXXXXX" /></Field>
          {MKT_PLATFORM_KEYS.filter((k) => !["WHATSAPP", "WEBSITE"].includes(k)).map((k) => <Field key={k} label={`${MKT_PLATFORMS[k].label} page`}><input name={`account.${k}`} type="url" defaultValue={b.accounts[k] ?? ""} readOnly={!can} placeholder="https://" /></Field>)}
          {area("voice", "How FastQue speaks", b.voice, "One rule per line")}
          {area("pronunciations", "How words are spoken", b.pronunciations.map((p) => `${p.word} = ${p.say}`), "One per line: word = how to say it")}
          {area("competitors", "Competitors never to be named", b.competitors, "One per line")}
          {area("publicPeople", "Well-known people never to be used", b.publicPeople, "One per line")}
        </div>
        <Table empty="No approved facts: the agent can say nothing about FastQue." head={["Fact", "Need", "English", "Hinglish", "Hindi"]} rows={b.facts.map((f) => [f.key, f.need ? LEAD_NEEDS[f.need].problem : "—", f.en, <span key="h" lang="hi-Latn">{f.hinglish}</span>, <span key="d" lang="hi">{f.hi}</span>])} />
        {can && (
          <details>
            <summary>Change facts and offers</summary>
            <Field label="Facts"><textarea rows={12} spellCheck={false} style={{ fontFamily: "monospace" }} value={facts} onChange={(e) => setFacts(e.target.value)} /></Field>
            <Field label="Offers" hint={'Each needs an end: { "key": "DIWALI", "text": "…", "validUntil": "2027-11-05T18:30:00Z" }'}><textarea rows={5} spellCheck={false} style={{ fontFamily: "monospace" }} value={offers} onChange={(e) => setOffers(e.target.value)} /></Field>
          </details>
        )}
      </Card>
    </form>
  );
}

function Characters({ d, me, onSaved }: { d: Kit; me: MktMe; onSaved: () => void }) {
  const act = useAction();
  const [f, setF] = useState({ key: "", name: "", premise: "", pillar: "OWNER_STORY", language: "hinglish", characters: [] as string[] });
  const name = (k: string) => d.characters.find((x) => x.key === k)?.name ?? k;
  return (
    <Card title="Characters and series">
      {act.view}
      <p className={ui.hint}>All characters are made up. They keep their face, clothes and voice in every episode.</p>
      <div className={m.cards}>
        {d.characters.map((k) => (
          <article key={k.key} className={m.idea}>
            <h3>{k.name}</h3><span className={s.sub}>{k.role} · voice {words(k.voice)}</span><p>{k.description}</p>
            {me.can.manage && <label className={c.check}><input type="checkbox" checked={k.active} disabled={act.busy} onChange={(e) => { const active = e.target.checked; void act.run(async () => { await send("characters", { ...k, active }, "PUT"); onSaved(); }); }} /> Used in new stories</label>}
          </article>
        ))}
      </div>
      <Table empty="No series yet." head={["Series", "Theme", "Language", "Characters", "Episodes", ""]} rows={d.series.map((x) => [<span key="n"><strong>{x.name}</strong><span className={s.sub}>{x.premise}</span></span>, nameIn(MKT_PILLARS, x.pillar), lang(x.language), x.characters.map(name).join(", ") || "—", num(x.episodes), me.can.manage ? <button key="b" type="button" className={btn} disabled={act.busy} onClick={() => void act.run(async () => { await send("series", { key: x.key, name: x.name, premise: x.premise, pillar: x.pillar, language: x.language, characters: x.characters, active: !x.active }, "PUT"); onSaved(); })}>{x.active ? "Switch off" : "Switch on"}</button> : words(x.active ? "ON" : "OFF")])} />
      {me.can.manage && (
        <details>
          <summary>New series</summary>
          <div className={c.form}>
            <Field label="Name"><input value={f.name} maxLength={80} onChange={(e) => setF({ ...f, name: e.target.value, key: e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^[^a-z]+|-+$/g, "").slice(0, 40) })} /></Field>
            <Field label="Idea of the series"><input value={f.premise} maxLength={500} onChange={(e) => setF({ ...f, premise: e.target.value })} /></Field>
            <Pick label="Theme" value={f.pillar} onChange={(v) => setF({ ...f, pillar: v })} options={MKT_PILLARS} />
            <Pick label="Language" value={f.language} onChange={(v) => setF({ ...f, language: v })} options={MKT_LANGUAGE_NAMES} />
            <div className={ui.rowWrap}>{d.characters.map((k) => <label key={k.key} className={c.check}><input type="checkbox" checked={f.characters.includes(k.key)} onChange={(e) => setF({ ...f, characters: e.target.checked ? [...f.characters, k.key] : f.characters.filter((x) => x !== k.key) })} /> {k.name}</label>)}</div>
          </div>
          <button type="button" className={btn} disabled={act.busy || f.key.length < 2 || !f.premise.trim()} onClick={() => void act.run(async () => { await send("series", { ...f, active: true }, "PUT"); onSaved(); return "Added."; })}>Add series</button>
        </details>
      )}
    </Card>
  );
}

function Assets({ rows, me, onSaved }: { rows: Asset[]; me: MktMe; onSaved: () => void }) {
  const act = useAction();
  const [licence, setLicence] = useState("OWNED");
  const [people, setPeople] = useState("NONE");
  const upload = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const v = (k: string) => String(f.get(k) ?? "").trim() || null;
    void act.run(async () => {
      const body = new FormData();
      body.set("file", f.get("file") as File);
      body.set("meta", JSON.stringify({ key: v("key"), kind: v("kind"), title: v("title"), licence, source: v("source"), attribution: v("attribution"), people, consentNote: v("consentNote"), expiresOn: v("expiresOn") }));
      await apiFetch(`${MKT_API}/assets`, { method: "POST", body });
      form.reset();
      onSaved();
      return "Added.";
    });
  };
  return (
    <Card title="Pictures and sounds">
      {act.view}
      <Table empty="Nothing uploaded. Scenes are drawn and music is made by the program itself." head={["", "Name", "Licence", "People", "Until", ""]} rows={rows.map((a) => [
        // eslint-disable-next-line @next/next/no-img-element -- signed, expiring link
        a.url && ["PHOTO", "SCREEN"].includes(a.kind) ? <img key="i" className={c.photo} src={fileUrl(a.url)} alt="" loading="lazy" /> : words(a.kind),
        <span key="n"><strong>{a.title}</strong><span className={s.sub}>{a.key} · {a.source}</span>{a.problem && <span className={s.sub}>{a.problem}</span>}</span>, nameIn(LICENCES, a.licence), nameIn(PEOPLE, a.people), a.expiresAt ? day(a.expiresAt) : "No end",
        me.can.manage ? <button key="b" type="button" className={btn} disabled={act.busy} onClick={() => void act.run(async () => { await send(`assets/${a.key}`, { active: !a.active }); onSaved(); })}>{a.active ? "Switch off" : "Switch on"}</button> : "",
      ])} />
      {me.can.manage && (
        <details>
          <summary>Add a file</summary>
          <form onSubmit={upload}>
            <div className={c.form}>
              <Field label="File" hint="JPG, PNG, WebP, MP4, MP3 or WAV up to 12 MB"><input type="file" name="file" required /></Field>
              <Field label="Kind"><select name="kind"><option value="PHOTO">Photo</option><option value="SCREEN">Screen of FastQue</option><option value="CLIP">Video clip</option><option value="MUSIC">Music</option><option value="SOUND">Sound</option></select></Field>
              <Field label="Short key" hint="Small letters and dashes"><input name="key" required pattern="[a-z][a-z0-9\-]{1,39}" placeholder="noida-shop-front" /></Field>
              <Field label="Title"><input name="title" required maxLength={160} /></Field>
              <Pick label="Licence" value={licence} onChange={setLicence} options={LICENCES} />
              <Field label="Where it is from"><input name="source" required maxLength={300} /></Field>
              {licence === "CC_BY" && <Field label="Credit line"><input name="attribution" required maxLength={300} /></Field>}
              <Pick label="People" value={people} onChange={setPeople} options={PEOPLE} />
              {people === "CONSENT" && <Field label="Where the written permission is kept"><input name="consentNote" required maxLength={300} /></Field>}
              <Field label="Licence ends (optional)"><input type="date" name="expiresOn" /></Field>
            </div>
            <button className={btn} disabled={act.busy}>Add</button>
          </form>
        </details>
      )}
    </Card>
  );
}
