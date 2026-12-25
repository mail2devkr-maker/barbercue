"use client";

import { useEffect, useState } from "react";
import { MY_PACKAGES_PATH, PACKAGE_VALID_MONTHS, type OwnerPackagesDto } from "@barbercue/shared";
import { apiFetch } from "../../lib/api";
import { formatMoney } from "../owner/format";
import styles from "./packages.module.css";

/** On the shop's page: the packages it sells at the counter. Nothing is shown when it has none. */
export function ShopPackages({ salonId, cardClass, headingClass, eyebrowClass }: {
  salonId: string;
  cardClass: string;
  headingClass: string;
  eyebrowClass: string;
}) {
  const [data, setData] = useState<OwnerPackagesDto | null>(null);
  useEffect(() => {
    let left = false;
    apiFetch<OwnerPackagesDto>(`${MY_PACKAGES_PATH}/shop/${salonId}`)
      .then((d) => { if (!left) setData(d); })
      .catch(() => undefined);
    return () => { left = true; };
  }, [salonId]);

  if (!data || data.packages.length === 0) return null;
  return (
    <section className={cardClass}>
      <div className={headingClass}>
        <p className={eyebrowClass}>Pay once, visit many times</p>
        <h2>Packages</h2>
      </div>
      <div className={styles.grid}>
        {data.packages.map((p) => (
          <article key={p.id} className={styles.offer}>
            <h3>{p.name}</h3>
            <p className={styles.price}>
              <strong>{formatMoney(p.price, data.currency)}</strong>
              {p.fullPrice > p.price && <s>{formatMoney(p.fullPrice, data.currency)}</s>}
            </p>
            <ul className={styles.items}>
              {p.items.map((i) => <li key={i.serviceId}>{`${i.times} × ${i.name}`}</li>)}
            </ul>
          </article>
        ))}
      </div>
      <p>{`Buy and pay at the shop. Valid for ${PACKAGE_VALID_MONTHS} months.`}</p>
      <p>If you leave early, the shop pays back what you paid minus the services you used at their full price.</p>
    </section>
  );
}
