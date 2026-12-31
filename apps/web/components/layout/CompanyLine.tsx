import { COMPANY_DETAILS as C } from "@barbercue/shared";

/** The company law wants the address and the CIN on the front page of a company's website. */
export function CompanyLine() {
  const parts = [C.address && `Registered address: ${C.address}`, C.office && `Current office: ${C.office}`, C.cin && `CIN: ${C.cin}`, C.gstin && `GSTIN: ${C.gstin}`, C.email, C.phone && `Customer care: ${C.phone}`];
  return <span translate="no" style={{ display: "block", flexBasis: "100%", marginTop: 8, lineHeight: 1.6 }}>{parts.filter(Boolean).join(" · ")}</span>;
}
