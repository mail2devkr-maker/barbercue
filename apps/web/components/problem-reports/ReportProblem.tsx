"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  PROBLEM_REPORT_IMAGE_MAX_BYTES,
  PROBLEM_REPORT_MAX_IMAGES,
  PROBLEM_REPORT_PATHS as P,
  PROBLEM_REPORT_STATUS_LABEL,
  type ProblemReportDto,
} from "@barbercue/shared";
import { apiFetch, apiFetchBlob, ApiError } from "../../lib/api";
import { newIdempotencyKey } from "../../lib/idempotency";
import { useAuth } from "../../lib/auth-context";
import s from "./problem-reports.module.css";

const ACCEPT = "image/jpeg,image/png,image/webp";

export function errorText(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  return "Something went wrong. Please try again.";
}

/** Loads a private screenshot with the signed-in session and shows it. */
export function ReportImage({ path, alt }: { path: string; alt: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let revoke: string | null = null;
    let live = true;
    apiFetchBlob(path)
      .then(({ blob }) => {
        if (!live) return;
        revoke = URL.createObjectURL(blob);
        setUrl(revoke);
      })
      .catch(() => undefined);
    return () => {
      live = false;
      if (revoke) URL.revokeObjectURL(revoke);
    };
  }, [path]);
  if (!url) return <span className={s.thumbPlaceholder} aria-label="Loading screenshot" />;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className={s.thumbLink}>
      {/* eslint-disable-next-line @next/next/no-img-element -- private blob URL, not optimisable */}
      <img src={url} alt={alt} className={s.thumb} />
    </a>
  );
}

export function StatusPill({ status }: { status: ProblemReportDto["status"] }) {
  return <span className={`${s.pill} ${s[`pill_${status}`] ?? ""}`}>{PROBLEM_REPORT_STATUS_LABEL[status]}</span>;
}

function Thread({ report, onChange }: { report: ProblemReportDto; onChange: (r: ProblemReportDto) => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function send() {
    if (!text.trim()) return;
    setBusy(true);
    setError(null);
    try {
      onChange(
        await apiFetch<ProblemReportDto>(`${P.root}/${P.mine}/${report.id}/${P.messages}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ body: text.trim() }),
        }),
      );
      setText("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={s.thread}>
      {report.messages.length === 0 && <p className={s.muted}>No replies yet. The FastQue team will reply here.</p>}
      {report.messages.map((m) => (
        <div key={m.id} className={`${s.msg} ${m.from === "FASTQUE" ? s.msgTeam : s.msgMe}`}>
          <span className={s.msgWho}>{m.from === "FASTQUE" ? "FastQue team" : "You"}</span>
          <p>{m.body}</p>
          <time className={s.muted}>{new Date(m.createdAt).toLocaleString("en-IN")}</time>
        </div>
      ))}
      <div className={s.replyRow}>
        <textarea
          className={s.input}
          rows={2}
          maxLength={2000}
          placeholder="Add more details or reply…"
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label="Reply"
        />
        <button type="button" className={s.btn} disabled={busy || !text.trim()} onClick={() => void send()}>
          {busy ? "Sending…" : "Send"}
        </button>
      </div>
      {error && <p role="alert" className={s.error}>{error}</p>}
    </div>
  );
}

export function ReportProblem() {
  const { status } = useAuth();
  const [description, setDescription] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [mine, setMine] = useState<ProblemReportDto[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // One key per draft: a retried or double-clicked "Drop issue" never creates the issue twice.
  const draftKey = useRef(newIdempotencyKey());

  const load = useCallback(async () => {
    try {
      setMine(await apiFetch<ProblemReportDto[]>(`${P.root}/${P.mine}`));
    } catch {
      setMine([]);
    }
  }, []);

  useEffect(() => {
    if (status === "authenticated") void load();
  }, [status, load]);

  useEffect(() => {
    const urls = files.map((f) => URL.createObjectURL(f));
    setPreviews(urls);
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, [files]);

  function pick(list: FileList | null) {
    if (!list) return;
    setError(null);
    const next = [...files, ...Array.from(list)].slice(0, PROBLEM_REPORT_MAX_IMAGES);
    const tooBig = next.find((f) => f.size > PROBLEM_REPORT_IMAGE_MAX_BYTES);
    if (tooBig) {
      setError(`"${tooBig.name}" is bigger than 5 MB.`);
      return;
    }
    setFiles(next);
    if (fileInput.current) fileInput.current.value = "";
  }

  async function submit() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const body = new FormData();
      body.set("description", description.trim());
      // Where the person came from (same site only), so the team knows which page has the problem.
      const ref = typeof window !== "undefined" ? document.referrer : "";
      body.set("pageUrl", ref && ref.startsWith(window.location.origin) ? new URL(ref).pathname.slice(0, 500) : "");
      body.set("platform", "web");
      files.forEach((f) => body.append("images", f));
      const created = await apiFetch<ProblemReportDto>(P.root, {
        method: "POST",
        body,
        headers: { "Idempotency-Key": draftKey.current },
      });
      draftKey.current = newIdempotencyKey();
      setNotice(`Thank you. Issue #${created.number} was dropped in the FastQue Issue DropBox. You can follow it below.`);
      setDescription("");
      setFiles([]);
      setOpen(created.id);
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  if (status === "loading") return <main className={s.page}><p className={s.muted}>Loading…</p></main>;
  if (status === "unauthenticated") {
    return (
      <main className={s.page}>
        <h1 className={s.title}>FastQue Issue DropBox</h1>
        <p className={s.lead}>Please sign in first so we can reply to you about your report.</p>
        <Link className={s.btn} href="/login?next=%2Fissue-dropbox">Sign in</Link>
      </main>
    );
  }

  return (
    <main className={s.page}>
      <h1 className={s.title}>FastQue Issue DropBox</h1>
      <p className={s.lead}>
        Drop any problem you find in FastQue here. Add screenshots if you can. The team checks every report and replies here.
      </p>

      <section className={s.card} aria-label="New issue">
        <label className={s.label} htmlFor="problem-text">What happened?</label>
        <textarea
          id="problem-text"
          className={s.input}
          rows={5}
          maxLength={3000}
          placeholder="For example: On the booking page, the Confirm button does nothing after I choose a time."
          value={description}
          onChange={(e) => {
            setDescription(e.target.value);
            draftKey.current = newIdempotencyKey();
          }}
        />
        <div className={s.row}>
          <button type="button" className={s.btnGhost} onClick={() => fileInput.current?.click()} disabled={files.length >= PROBLEM_REPORT_MAX_IMAGES}>
            Add screenshot ({files.length}/{PROBLEM_REPORT_MAX_IMAGES})
          </button>
          <input ref={fileInput} type="file" accept={ACCEPT} multiple hidden onChange={(e) => pick(e.target.files)} aria-label="Screenshots" />
        </div>
        {previews.length > 0 && (
          <div className={s.thumbs}>
            {previews.map((u, i) => (
              <div key={u} className={s.thumbWrap}>
                {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
                <img src={u} alt={`Screenshot ${i + 1}`} className={s.thumb} />
                <button type="button" className={s.remove} aria-label={`Remove screenshot ${i + 1}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}>×</button>
              </div>
            ))}
          </div>
        )}
        <button type="button" className={s.btn} disabled={busy || description.trim().length < 10} onClick={() => void submit()}>
          {busy ? "Sending…" : "Drop issue"}
        </button>
        {description.trim().length > 0 && description.trim().length < 10 && <p className={s.muted}>Please write at least 10 characters.</p>}
        {error && <p role="alert" className={s.error}>{error}</p>}
        {notice && <p role="status" className={s.ok}>{notice}</p>}
      </section>

      <h2 className={s.subtitle}>My issues</h2>
      {mine === null && <p className={s.muted}>Loading…</p>}
      {mine?.length === 0 && <p className={s.muted}>You have not dropped any issue yet.</p>}
      <ul className={s.list}>
        {mine?.map((r) => (
          <li key={r.id} className={s.card}>
            <button type="button" className={s.itemHead} onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id}>
              <strong>#{r.number}</strong>
              <span className={open === r.id ? s.itemTextOpen : s.itemText}>{r.description}</span>
              <StatusPill status={r.status} />
            </button>
            {open === r.id && (
              <>
                {r.images.length > 0 && (
                  <div className={s.thumbs}>
                    {r.images.map((img, i) => (
                      <ReportImage key={img.id} path={`${P.root}/${P.images}/${img.id}`} alt={`Screenshot ${i + 1} of report ${r.number}`} />
                    ))}
                  </div>
                )}
                <Thread report={r} onChange={(u) => setMine((cur) => cur?.map((x) => (x.id === u.id ? u : x)) ?? null)} />
              </>
            )}
          </li>
        ))}
      </ul>
    </main>
  );
}
