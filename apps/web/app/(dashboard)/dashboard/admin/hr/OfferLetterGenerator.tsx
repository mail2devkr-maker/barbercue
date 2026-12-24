"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";
import styles from "../admin.module.css";
import { buildOfferLetterPdf, extractResumeHints, loadFastQueLogoForPdf, type SalaryBasis } from "./offer-letter";

/** HR/Co-Founder/Platform Admin-only offer letter generator. The resume and the PDF stay in this browser. */
export default function OfferLetterGenerator() {
  const [offerResume, setOfferResume] = useState<File | null>(null);
  const [offerName, setOfferName] = useState("");
  const [offerRole, setOfferRole] = useState("Field Sales Executive");
  const [offerEmployeeCode, setOfferEmployeeCode] = useState("");
  const [offerAddress, setOfferAddress] = useState("");
  const [offerEmail, setOfferEmail] = useState("");
  const [offerPhone, setOfferPhone] = useState("");
  const [offerSalary, setOfferSalary] = useState("");
  const [offerSalaryBasis, setOfferSalaryBasis] = useState<SalaryBasis>("monthly");
  const [offerSalesTarget, setOfferSalesTarget] = useState("");
  const [offerBeyondTargetIncentive, setOfferBeyondTargetIncentive] = useState("");
  const [offerJoiningDate, setOfferJoiningDate] = useState("");
  const [offerStatus, setOfferStatus] = useState<string | null>(null);
  const [offerWorking, setOfferWorking] = useState(false);

  const onOfferResumeChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    setOfferStatus(null);
    setOfferResume(file);
    if (!file) return;

    const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
    if (!["pdf", "docx", "txt"].includes(extension)) {
      setOfferStatus("Use a PDF, DOCX, or TXT resume.");
      setOfferResume(null);
      event.target.value = "";
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setOfferStatus("Resume must be 8 MB or smaller.");
      setOfferResume(null);
      event.target.value = "";
      return;
    }

    setOfferWorking(true);
    try {
      const hints = await extractResumeHints(file);
      if (hints.candidateName) setOfferName(hints.candidateName);
      if (hints.email) setOfferEmail(hints.email);
      if (hints.phone) setOfferPhone(hints.phone);
      if (hints.address) setOfferAddress(hints.address);
      setOfferStatus("Resume read locally. Verify the candidate details below.");
    } catch {
      setOfferStatus("Resume selected. Enter or verify the candidate details below.");
    } finally {
      setOfferWorking(false);
    }
  };

  const generateOfferLetter = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setOfferStatus(null);
    if (!offerResume) {
      setOfferStatus("Upload the candidate resume first.");
      return;
    }
    const salary = Number(offerSalary.replace(/,/g, ""));
    if (!Number.isFinite(salary) || salary <= 0) {
      setOfferStatus("Enter a valid base salary greater than zero.");
      return;
    }
    if (!offerName.trim()) {
      setOfferStatus("Candidate name is required.");
      return;
    }

    const targetRaw = offerSalesTarget.trim();
    const incentiveRaw = offerBeyondTargetIncentive.trim();
    if (Boolean(targetRaw) !== Boolean(incentiveRaw)) {
      setOfferStatus("Enter both Sales Target and Incentives Beyond Target, or leave both blank to use the existing standard policy.");
      return;
    }
    const target = targetRaw ? Number(targetRaw.replace(/,/g, "")) : undefined;
    const beyondTarget = incentiveRaw ? Number(incentiveRaw.replace(/,/g, "")) : undefined;
    if (target !== undefined && (!Number.isSafeInteger(target) || target < 1)) {
      setOfferStatus("Sales Target must be a positive whole number of shops.");
      return;
    }
    if (beyondTarget !== undefined &&
      (!Number.isSafeInteger(beyondTarget) || beyondTarget < 1 || beyondTarget > 1000000)
    ) {
      setOfferStatus("Incentives Beyond Target must be a positive whole rupee amount per additional shop.");
      return;
    }

    setOfferWorking(true);
    try {
      const brandImage = await loadFastQueLogoForPdf();
      const bytes = buildOfferLetterPdf({
        candidateName: offerName.trim(),
        email: offerEmail.trim(),
        phone: offerPhone.trim(),
        role: offerRole.trim() || "Field Sales Executive",
        employeeCode: offerEmployeeCode.trim(),
        address: offerAddress.trim(),
        baseSalary: salary,
        salaryBasis: offerSalaryBasis,
        salesTarget: target,
        incentiveBeyondTarget: beyondTarget,
        joiningDate: offerJoiningDate,
      }, brandImage);
      const pdfBuffer = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(pdfBuffer).set(bytes);
      const blob = new Blob([pdfBuffer], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `FastQue-Offer-Letter-${offerName.trim().replace(/[^A-Za-z0-9]+/g, "-") || "Candidate"}.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setOfferStatus("Branded 3-page offer letter PDF generated. Check your Downloads folder.");
    } catch {
      setOfferStatus("Could not generate the offer letter PDF. Please verify the details and try again.");
    } finally {
      setOfferWorking(false);
    }
  };

  return (
    <section id="offer-letter" className={`${styles.section} ${styles.offerLetterPanel}`} aria-labelledby="offer-letter-title">
      <div className={styles.sectionHeader}>
        <div>
          <p className={styles.eyebrow}>HR automation</p>
          <h2 id="offer-letter-title">Offer letter generator</h2>
        </div>
        <span>Resume + base salary → PDF</span>
      </div>
      <form className={styles.offerLetterForm} onSubmit={generateOfferLetter}>
        <label className={styles.offerUpload}>
          <span>Employee / candidate resume</span>
          <input type="file" accept=".pdf,.docx,.txt" onChange={onOfferResumeChange} required />
          <small>{offerResume ? `${offerResume.name} · ${(offerResume.size / 1024).toFixed(0)} KB` : "PDF, DOCX or TXT · max 8 MB"}</small>
        </label>
        <div className={styles.offerLetterGrid}>
          <label><span>Base salary (INR)</span><input value={offerSalary} onChange={(e) => setOfferSalary(e.target.value)} inputMode="decimal" placeholder="50000" required /></label>
          <label><span>Salary basis</span><select value={offerSalaryBasis} onChange={(e) => setOfferSalaryBasis(e.target.value as SalaryBasis)}><option value="monthly">Per month</option><option value="annual">Per annum</option></select></label>
          <label>
            <span>Sales Target <small>(shops per performance period)</small></span>
            <input
              type="number"
              min="1"
              step="1"
              inputMode="numeric"
              value={offerSalesTarget}
              onChange={(e) => setOfferSalesTarget(e.target.value)}
              placeholder="e.g. 85"
              aria-describedby="offer-target-help"
            />
          </label>
          <label>
            <span>Incentives Beyond Target <small>(INR per additional shop)</small></span>
            <input
              type="number"
              min="1"
              max="1000000"
              step="1"
              inputMode="numeric"
              value={offerBeyondTargetIncentive}
              onChange={(e) => setOfferBeyondTargetIncentive(e.target.value)}
              placeholder="e.g. 100"
              aria-describedby="offer-target-help"
            />
          </label>
          <label><span>Candidate name</span><input value={offerName} onChange={(e) => setOfferName(e.target.value)} placeholder="Auto-filled when possible" required /></label>
          <label><span>Offered role</span><input value={offerRole} onChange={(e) => setOfferRole(e.target.value)} placeholder="Field Sales Executive" /></label>
          <label><span>Employee number <small>(optional)</small></span><input value={offerEmployeeCode} onChange={(e) => setOfferEmployeeCode(e.target.value)} placeholder="Generated later if blank" /></label>
          <label><span>Address <small>(optional)</small></span><input value={offerAddress} onChange={(e) => setOfferAddress(e.target.value)} placeholder="Candidate postal address" /></label>
          <label><span>Email <small>(optional)</small></span><input type="email" value={offerEmail} onChange={(e) => setOfferEmail(e.target.value)} /></label>
          <label><span>Phone <small>(optional)</small></span><input value={offerPhone} onChange={(e) => setOfferPhone(e.target.value)} /></label>
          <label><span>Proposed joining date <small>(optional)</small></span><input type="date" value={offerJoiningDate} onChange={(e) => setOfferJoiningDate(e.target.value)} /></label>
        </div>
        <p id="offer-target-help" className={styles.offerPrivacy}>
          Enter both fields to set offer-specific target and per-shop incentive terms in the PDF.
          Leave both blank to keep the existing 85-shop target and 86–100 / 101+ incentive slabs.
          The beyond-target incentive is variable, not guaranteed fixed salary.
        </p>
        <div className={styles.offerLetterActions}>
          <button className={styles.offerLetterButton} type="submit" disabled={offerWorking}>{offerWorking ? "Reading resume…" : "Generate offer letter PDF"}</button>
          <p className={styles.offerPrivacy}>Resume processing and PDF generation happen in your browser. The PDF uses the original FastQue logo, landing-page gradient, detailed employment terms, acceptance section and salary annexure. The resume is not uploaded or stored.</p>
        </div>
        {offerStatus && <p className={styles.offerStatus} role="status">{offerStatus}</p>}
      </form>
    </section>
  );
}
