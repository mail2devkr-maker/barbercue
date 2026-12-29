import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { SALON_INFO_PATH, type SalonInfoDto } from "@barbercue/shared";
import { Breadcrumbs, breadcrumbJsonLd } from "../../../../components/discovery/Breadcrumbs";
import { JsonLd } from "../../../../components/discovery/JsonLd";
import guide from "../../../../components/discovery/seo-guides.module.css";
import { RemoveSalon } from "../../../../components/salon-requests/RemoveSalon";
import s from "../../../../components/salon-info/salon-info.module.css";
import { salonInfoEnabled } from "../../../../lib/dashboard-flags";
import { fetchDiscoveryOrNull } from "../../../../lib/discovery-api";
import { clock, closedDayNames, directionsUrl, rupees } from "../../../../lib/salon-requests";
import { absoluteUrl, DISCOVERY_REVALIDATE_SECONDS, SITE_URL } from "../../../../lib/seo";

type Params = { params: Promise<{ slug: string }> };
const path = (slug: string) => `/${SALON_INFO_PATH}/${slug}`;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
const place = (x: SalonInfoDto) => x.area ?? x.city;

async function load(slug: string): Promise<SalonInfoDto> {
  if (!salonInfoEnabled() || !/^[a-z0-9-]*[0-9a-f]{8}$/.test(slug)) notFound();
  const x = await fetchDiscoveryOrNull<SalonInfoDto>(`${SALON_INFO_PATH}/${slug}`, DISCOVERY_REVALIDATE_SECONDS);
  if (!x) notFound();
  if (x.slug !== slug) permanentRedirect(path(x.slug));
  return x;
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const x = await load((await params).slug);
  const title = `${x.name}${place(x) ? `, ${place(x)}` : ""}: price list and address`;
  const description = `Price list of ${x.name}${place(x) ? `, ${place(x)}` : ""}: ${x.services} services from ${rupees(x.minPrice)}, address and directions. It does not take bookings on FastQue yet; see salons nearby that do.`;
  const url = absoluteUrl(path(x.slug));
  return { title, description, alternates: { canonical: url }, openGraph: { title, description, url, type: "article" } };
}

/** For people who look for a salon on Google that has not joined FastQue: it says so, and offers salons that have. */
export default async function SalonInfoPage({ params }: Params) {
  const x = await load((await params).slug);
  const closed = closedDayNames(x.hours);
  const groups = [...new Set(x.menu.map((m) => m.group))];
  const crumbs = [
    { label: "Home", href: "/" },
    { label: x.name, href: path(x.slug) },
  ];
  return (
    <main className={guide.page}>
      <JsonLd data={breadcrumbJsonLd(crumbs, SITE_URL)} />
      <Breadcrumbs items={crumbs} />
      <header>
        <h1 translate="no">{x.name}</h1>
        <p className={s.address} translate="no">{x.addressLine}</p>
        <p className={s.notice}>This salon is not on FastQue yet, so it cannot be booked here.</p>
        <nav className={guide.links} aria-label="Salon">
          <a href={directionsUrl({ name: x.name, addressLine: x.addressLine, city: x.city, lat: null, lng: null })} target="_blank" rel="noopener noreferrer">Get Directions</a>
          <a href="#book">Salons nearby you can book</a>
        </nav>
      </header>

      <section className={guide.section} id="book">
        <h2>Book a salon nearby</h2>
        {x.partners.length > 0 ? (
          <ul className={s.cards}>
            {x.partners.map((p) => (
              <li key={`${p.citySlug}/${p.slug}`}>
                <Link href={`/${p.countryCode.toLowerCase()}/${p.citySlug}/${p.slug}`}>
                  <strong translate="no">{p.name}</strong>
                  {p.area && <span translate="no">{p.area}</span>}
                  {p.distanceKm !== null && <span translate="no">{p.distanceKm.toFixed(1)} km</span>}
                  <em>Book now</em>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p><Link href="/search">Search salons</Link></p>
        )}
      </section>

      <section className={guide.section}>
        <h2>Price list</h2>
        <p>
          <span>Taken from the salon&apos;s own price list on</span> <span translate="no">{day(x.checkedAt)}</span>.{" "}
          <span>Prices can change; please check with the salon.</span>
        </p>
        {groups.map((g) => (
          <table key={g ?? ""} className={s.menu}>
            {g && <caption translate="no">{g}</caption>}
            <tbody>
              {x.menu.filter((m) => m.group === g).map((m) => (
                <tr key={m.id}><td translate="no">{m.name}</td><td translate="no">{rupees(m.price, m.from)}</td></tr>
              ))}
            </tbody>
          </table>
        ))}
        {(x.hours.openMinute !== null || closed.length > 0) && (
          <p>
            {x.hours.openMinute !== null && x.hours.closeMinute !== null && <><span>Open</span> <span translate="no">{clock(x.hours.openMinute)} – {clock(x.hours.closeMinute)}</span> </>}
            {closed.length > 0 && <><span>Closed on</span> {closed.map((d) => <span key={d}>{d} </span>)}</>}
          </p>
        )}
      </section>

      <section className={guide.section}>
        <h2>Is this your salon?</h2>
        <p>Joining is free. Customers can then book you online and see your live queue.</p>
        <nav className={guide.links} aria-label="Join FastQue"><Link className={guide.joinButton} href="/list-your-salon">Add your salon to FastQue</Link></nav>
        <details className={s.remove}>
          <summary>Do not want this page?</summary>
          <RemoveSalon path={`${SALON_INFO_PATH}/${x.slug}/remove`} />
        </details>
      </section>

      {x.others.length > 0 && (
        <section className={guide.section}>
          <h2>More price lists nearby</h2>
          <ul className={guide.steps}>
            {x.others.map((o) => <li key={o.id}><Link href={path(o.slug)} translate="no">{o.name}{o.area ? `, ${o.area}` : ""}</Link></li>)}
          </ul>
        </section>
      )}
      <p><small translate="no">Map data © OpenStreetMap contributors</small></p>
    </main>
  );
}
