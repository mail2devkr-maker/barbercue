import type { Metadata } from "next";
import Link from "next/link";
import { DISCOVERY_PATHS, HAIRSTYLE_CATALOG } from "@barbercue/shared";
import type { CityDto, LiveStatsDto, PaginatedResult, SalonListItemDto } from "@barbercue/shared";
import { fetchDiscoveryOrNull } from "../../lib/discovery-api";
import { absoluteUrl, DISCOVERY_REVALIDATE_SECONDS, SITE_URL } from "../../lib/seo";
import { SERVICE_CATEGORIES, SERVICE_SHOWCASE } from "../../lib/editorial/manifest";
import { JsonLd } from "../../components/discovery/JsonLd";
import { SalonCard } from "../../components/discovery/SalonCard";
import { HeroVisual } from "../../components/landing/HeroVisual";
import { HeroBookingCard } from "../../components/landing/HeroBookingCard";
import { HeroFeatureRow } from "../../components/landing/HeroFeatureRow";
import { HeroSearchField } from "../../components/landing/HeroSearchField";
import { PlayStoreQr } from "../../components/layout/PlayStoreQr";
import { SearchIcon, PlayIcon } from "../../components/landing/icons";
import { EditorialImage } from "../../components/editorial/EditorialImage";
import { homeServicesLinksEnabled, marketplacePublicLinksEnabled, workMarketplaceLinksEnabled } from "../../lib/dashboard-flags";
import styles from "../../components/landing/landing.module.css";

const TITLE = "Find a barbershop, salon or spa near you";
const DESCRIPTION =
  "Discover barbers, hair salons, nail bars, spas and more. Book ahead or join a live queue and follow your position in real time.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: absoluteUrl("/") },
  openGraph: { title: TITLE, description: DESCRIPTION, url: absoluteUrl("/"), type: "website" },
};

function organizationJsonLd() {
  // One site-level graph: the company (Organization) and the website it runs (WebSite). Only
  // verifiable facts: brand, legal name, canonical URL and the published logo.
  const orgId = `${SITE_URL}/#organization`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": orgId,
        name: "FastQue",
        legalName: "FastQue Digital Technology Private Limited",
        url: SITE_URL,
        logo: `${SITE_URL}/brand/fastque-premium-3d-mark.png`,
        description:
          "FastQue is an Indian platform to discover salons, barbershops, beauty parlours and spas, book appointments or join a live queue, and for shops to manage their queue, bookings, staff and services.",
        areaServed: { "@type": "Country", name: "India" },
      },
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        name: "FastQue",
        url: SITE_URL,
        inLanguage: "en-IN",
        publisher: { "@id": orgId },
      },
    ],
  };
}

const BOOK_STEPS = ["Choose a service", "Choose your barber", "Pick a date and time", "Confirm your chair"];
const QUEUE_STEPS = ["Join the live queue", "See your position", "Follow the line as it moves", "Arrive closer to your turn"];

const OWNER_POINTS = [
  "Run the live queue from one floor dashboard",
  "Manage services, barbers, chairs and hours",
  "Get a permanent, shareable FastQue Shop ID",
];

const HOME_FAQS = [
  {
    question: "What is FastQue?",
    answer:
      "FastQue helps customers discover grooming and beauty businesses, book ahead or join a live queue, while participating shops manage services, staff, appointments and queue operations.",
  },
  {
    question: "What is the difference between booking and joining a live queue?",
    answer:
      "Booking reserves an available date and time. A live queue lets you join a shop's current line and follow your position as the queue moves.",
  },
  {
    question: "Can I see my position in a live queue?",
    answer:
      "Yes, when a participating shop runs a FastQue live queue, the queue experience is designed to show your current position and update it as the line moves.",
  },
  {
    question: "Who sets prices and service availability?",
    answer:
      "Each listed shop controls its own services, prices, staff availability and opening hours. FastQue displays the information configured by that business.",
  },
  {
    question: "How can a shop join FastQue?",
    answer:
      "Use List Your Shop or Register your shop, complete the business information and follow the onboarding steps. Support is available at support@fastque.com.",
  },
  {
    question: "Does FastQue guarantee customers or waiting time?",
    answer:
      "No. FastQue provides discovery, booking and queue tools, but customer volume, real-world waiting time and service outcomes depend on the participating business and current conditions.",
  },
  {
    question: "How do I get support?",
    answer:
      "Email support@fastque.com for account, booking, shop onboarding or general help. Never send your password or OTP.",
  },
  {
    question: "Where can candidates and employees read employment policies?",
    answer:
      "Current hiring information is on Careers, and the public HR Policy explains baseline employment standards, probation, conduct, performance and resignation terms.",
  },
];

export default async function HomePage() {
  const workLinks = workMarketplaceLinksEnabled();
  const shopLinks = marketplacePublicLinksEnabled();
  const homeLinks = homeServicesLinksEnabled();
  const [cities, featured, liveStats] = await Promise.all([
    fetchDiscoveryOrNull<CityDto[]>(DISCOVERY_PATHS.cities, DISCOVERY_REVALIDATE_SECONDS).catch(() => null),
    fetchDiscoveryOrNull<PaginatedResult<SalonListItemDto>>(
      `${DISCOVERY_PATHS.salons}?limit=3`,
      DISCOVERY_REVALIDATE_SECONDS,
    ).catch(() => null),
    fetchDiscoveryOrNull<LiveStatsDto>(
      `${DISCOVERY_PATHS.salons}/${DISCOVERY_PATHS.liveStats}`,
      DISCOVERY_REVALIDATE_SECONDS,
    ).catch(() => null),
  ]);

  return (
    <div className={styles.page}>
      <JsonLd data={organizationJsonLd()} />

      <main>
      <section className={styles.hero} data-keep-colors>
        <HeroVisual />
        <div className={styles.heroInner}>
          <div className={styles.heroCopy}>
            <p className={styles.heroEyebrow}>Book ahead · Walk in smarter</p>
            <h1 className={styles.heroHeadline}>
              Your barber.
              <br />
              <em>Your time.</em>
            </h1>
            <p className={styles.heroSub}>
              Discover barbers, hair salons, nail bars, spas and more — built around your day.
              Reserve a chair for later, or join a live queue now and follow your place before
              you leave.
            </p>

            {homeLinks && (
              <nav className={styles.placeSwitch} aria-label="Where do you want the service?">
                <Link href="/search" aria-current="page">At Salon</Link>
                <Link href="/home-services">At Home <span className={styles.glowShopNew}>New</span></Link>
              </nav>
            )}

            {/* Reference A's CTA pair — shown at the wide tier alongside the booking card. */}
            <div className={styles.heroCtaRow}>
              <Link href="/search" className={styles.primaryLink}>
                <SearchIcon className={styles.ctaIcon} /> Find a Barber
              </Link>
              <Link href="#book-or-queue" className={styles.outlineLink}>
                <PlayIcon className={styles.ctaIcon} /> How It Works
              </Link>
            </div>

            {/* Reference B's search bar — shown at the standard/mobile tiers instead of the CTA
                pair above. Suggests real cities and real shops as you type; picking one submits
                the canonical params those results actually need (see HeroSearchField's own
                comment), free text still searches shop/service via the real "q" param. */}
            <HeroSearchField cities={cities} />

            <HeroFeatureRow />

            {liveStats && liveStats.liveWaitingCount > 0 && (
              <p className={styles.liveStats} role="status">
                <span>
                  {liveStats.liveWaitingCount} {liveStats.liveWaitingCount === 1 ? "person" : "people"}{" "}
                  in live queues right now
                </span>
              </p>
            )}
            {(shopLinks || workLinks) && (
            <div className={styles.glowLinkRow}>
              {shopLinks && (
                <Link href="/shop" className={styles.glowShopLink}>
                  <span aria-hidden="true">✨</span> Marketplace <span className={styles.glowShopNew}>New</span>
                  <span className={styles.glowShopSub}>Beauty from salons near you · no login needed</span>
                </Link>
              )}
              {workLinks && (
                <Link href="/work" className={`${styles.glowShopLink} ${styles.glowWorkLink}`}>
                  <span aria-hidden="true">🎓</span> Earn with FastQue <span className={styles.glowShopNew}>Students</span>
                  <span className={styles.glowShopSub}>Paid gigs between classes · pay funded upfront</span>
                </Link>
              )}
            </div>
            )}
            <p className={styles.ownerPrompt}>
              Run a barbershop? <Link href="/owner/register">Register your shop</Link>
            </p>
          </div>

          <HeroBookingCard />
        </div>
      </section>

      {workLinks && (
        <section className={styles.workBand} aria-labelledby="earn-with-fastque" data-keep-colors>
          <div className={styles.workBandInner}>
            <div className={styles.workBandCopy}>
              <p className={styles.workBandEyebrow}>🎓 Earn with FastQue</p>
              <h2 id="earn-with-fastque" className={styles.workBandTitle}>
                Students: earn <span>between classes.</span>
              </h2>
              <p className={styles.workBandText}>
                Short paid gigs from verified local businesses — event crew, promotions, telecalling, surveys and more. Pay is shown upfront and funded before you
                accept. Free to join, 18+.
              </p>
            </div>
            <div className={styles.workBandActions}>
              <Link href="/work" className={styles.workBandPrimary}>
                Find student gigs →
              </Link>
              <Link href="/work/business" className={styles.workBandSecondary}>
                Hire students
              </Link>
            </div>
          </div>
        </section>
      )}

      <section
        aria-label="FastQue Android app on Google Play"
        style={{
          background: "#130b12",
          color: "#fff",
          padding: "30px 24px",
          borderTop: "1px solid rgba(255,105,104,.24)",
          borderBottom: "1px solid rgba(255,105,104,.24)",
        }}
      >
        <div style={{ maxWidth: 1150, margin: "0 auto", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 24, flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 24, flexWrap: "wrap" }}>
            <div style={{ padding: 8, borderRadius: 13, background: "#fff", boxShadow: "0 0 0 2px #f20a83, 0 0 0 4px rgba(255,122,34,.42)" }}>
              <PlayStoreQr size={148} />
            </div>
            <div style={{ maxWidth: 560 }}>
              <p style={{ color: "#ffb073", letterSpacing: ".1em", fontWeight: 700, fontSize: 12, margin: "0 0 8px" }}>FASTQUE FOR ANDROID</p>
              <h2 style={{ fontSize: "clamp(24px, 4vw, 34px)", margin: "0 0 9px", lineHeight: 1.18 }}>Scan to find FastQue on Google Play.</h2>
              <p style={{ color: "#e6dae2", fontSize: 14, lineHeight: 1.6, margin: 0 }}>
                Scan this QR on your Android phone to open FastQue on Google Play, then tap Install.
              </p>
            </div>
          </div>
          <Link
            href="/app"
            style={{
              display: "inline-flex",
              padding: "13px 20px",
              color: "#fff",
              fontWeight: 700,
              textDecoration: "none",
              background: "linear-gradient(100deg,#f20a83,#ff7a22)",
              borderRadius: 999,
            }}
          >
            Android app &amp; QR →
          </Link>
        </div>
      </section>

      <section id="book-or-queue" className={styles.choiceSection}>
        <div className={styles.inner}>
          <div className={styles.sectionIntro}>
            <p className={styles.eyebrow}>Two ways to the chair</p>
            <h2 className={styles.sectionTitle}>Plan the cut—or skip the waiting room.</h2>
            <p className={styles.sectionLead}>
              FastQue is designed around how barbershops actually work: scheduled appointments
              when you want certainty, and a live queue when today works better.
            </p>
          </div>

          <div className={styles.choiceGrid}>
            <article className={styles.choiceCard}>
              <div className={styles.choiceHead}>
                <span className={styles.choiceIcon} aria-hidden="true">01</span>
                <span className={styles.choiceKicker}>Book ahead</span>
              </div>
              <h3>Keep a time that is yours.</h3>
              <p>Choose the service, barber and slot before you go.</p>
              <ol className={styles.flowList}>
                {BOOK_STEPS.map((step) => <li key={step}>{step}</li>)}
              </ol>
              <Link href="/search" className={styles.textLink}>Find a shop to book <span aria-hidden="true">→</span></Link>
            </article>

            <article className={`${styles.choiceCard} ${styles.queueChoiceCard}`} data-keep-colors>
              <div className={styles.choiceHead}>
                <span className={styles.choiceIcon} aria-hidden="true">02</span>
                <span className={styles.choiceKicker}>Join live</span>
              </div>
              <h3>Stand in line from anywhere.</h3>
              <p>Keep moving while your position updates in real time.</p>
              <ol className={styles.flowList}>
                {QUEUE_STEPS.map((step) => <li key={step}>{step}</li>)}
              </ol>
              <Link href="/search" className={styles.textLink}>Find a live queue <span aria-hidden="true">→</span></Link>
            </article>
          </div>
        </div>
      </section>

      <section id="services" className={styles.categorySection}>
        <div className={styles.inner}>
          <div className={styles.sectionIntro}>
            <p className={styles.eyebrow}>Every kind of chair</p>
            <h2 className={styles.sectionTitle}>Beyond the barber&apos;s chair.</h2>
            <p className={styles.sectionLead}>
              FastQue covers the full grooming and beauty floor. Browse by category to search
              real shops offering that service near you.
            </p>
          </div>

          <div className={styles.categoryGrid}>
            {SERVICE_CATEGORIES.map((category) => (
              <Link
                key={category.id}
                href={`/search?service=${encodeURIComponent(category.query)}`}
                className={styles.categoryCard}
              >
                <span className={styles.categoryArt}>
                  <EditorialImage id={category.assetId} sizes="(max-width: 720px) 45vw, 220px" />
                </span>
                <span className={styles.categoryLabel}>{category.label}</span>
              </Link>
            ))}
          </div>

          <div className={styles.serviceShowcase}>
            <p className={styles.eyebrow}>Popular services</p>
            <h3 className={styles.serviceShowcaseTitle}>Pick the exact look or service.</h3>
            <div className={`${styles.categoryGrid} ${styles.serviceGrid}`}>
              {SERVICE_SHOWCASE.map((service) => (
                <Link
                  key={service.id}
                  href={`/search?service=${encodeURIComponent(service.query)}`}
                  className={styles.categoryCard}
                >
                  <span className={styles.categoryArt}>
                    <EditorialImage id={service.id} sizes="(max-width: 980px) 45vw, 280px" />
                  </span>
                  <span className={styles.categoryLabel}>{service.label}</span>
                </Link>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section id="shops" className={styles.discoverySection}>
        <div className={styles.inner}>
          <div className={styles.discoveryHeader}>
            <div>
              <p className={styles.eyebrow}>Find your next barber</p>
              <h2 className={styles.sectionTitle}>Shops worth knowing.</h2>
            </div>
            <Link href="/search" className={styles.outlineLink}>Explore all shops <span aria-hidden="true">→</span></Link>
          </div>

          {featured && featured.items.length > 0 ? (
            <div className={styles.shopGrid}>
              {featured.items.map((salon) => <SalonCard key={salon.id} salon={salon} />)}
            </div>
          ) : (
            <div className={styles.marketplaceEmpty}>
              <div>
                <strong>FastQue is opening up shop by shop.</strong>
                <p>Use search to see what is available near you, or bring your own barber onto FastQue.</p>
              </div>
              <Link href="/search" className={styles.textLink}>Search FastQue <span aria-hidden="true">→</span></Link>
            </div>
          )}

          <div className={styles.cityBar}>
            <span className={styles.cityBarLabel}>Browse by city</span>
            {cities && cities.length > 0 ? (
              <nav className={styles.chipRow} aria-label="Browse cities">
                {cities.map((city) => (
                  <Link
                    key={`${city.countryCode}:${city.slug}`}
                    href={`/${city.countryCode.toLowerCase()}/${city.slug}`}
                    className={styles.chip}
                  >
                    {city.name}
                  </Link>
                ))}
              </nav>
            ) : (
              <p className={styles.cityEmpty}>City guides appear as shops open their FastQue profiles.</p>
            )}
          </div>
        </div>
      </section>

      <section className={styles.advisorSection}>
        <div className={styles.inner}>
          <div className={styles.advisorGrid}>
            <div className={styles.advisorArt} aria-hidden="true">
              <span className={styles.advisorHalo} />
              <span className={styles.advisorProfile} />
              <span className={styles.advisorBadge}>
                <EditorialImage id="hair-flagship" width={56} height={42} />
              </span>
              <span className={`${styles.advisorSpark} ${styles.advisorSparkOne}`}>✦</span>
              <span className={`${styles.advisorSpark} ${styles.advisorSparkTwo}`}>✦</span>
              <span className={styles.advisorLabel}>AI Style Advisor</span>
            </div>
            <div className={styles.advisorCopy}>
              <p className={styles.eyebrow}>Know the look before the cut</p>
              <h2 className={styles.sectionTitle}>Walk in with a clearer idea.</h2>
              <p className={styles.sectionLead}>
                Preview supported hairstyles on your own photo, compare looks, and carry your
                choice into booking. Style matches are guidance—not a guarantee.
              </p>
              <div className={styles.styleRow} aria-label="Styles available in the Style Advisor">
                {HAIRSTYLE_CATALOG.slice(0, 6).map((style) => <span key={style.id}>{style.name}</span>)}
              </div>
              <Link href="/style-advisor" className={styles.primaryLink}>Try the Style Advisor <span aria-hidden="true">→</span></Link>
            </div>
          </div>
        </div>
      </section>

      <section id="for-shops" className={styles.ownerSection} data-keep-colors>
        <div className={styles.ownerInner}>
          <div>
            <p className={styles.ownerEyebrow}>For modern barbershops</p>
            <h2>Run the floor.<br /><em>Not the paperwork.</em></h2>
            <div className={styles.ownerArt}>
              <EditorialImage id="owner-workstation" sizes="(max-width: 980px) 90vw, 480px" />
            </div>
          </div>
          <div className={styles.ownerPanel}>
            <p>
              Give customers one place to book ahead or join today&apos;s line while your team runs
              chairs, services and the live queue from one focused dashboard.
            </p>
            <ul>
              {OWNER_POINTS.map((point) => <li key={point}>{point}</li>)}
            </ul>
            <Link href="/owner/register" className={styles.ownerCta}>Register your shop <span aria-hidden="true">→</span></Link>
          </div>
        </div>
      </section>

      <section id="faq" className={styles.faqSection}>
        <div className={styles.inner}>
          <div className={styles.sectionIntro}>
            <div>
              <p className={styles.eyebrow}>Frequently asked questions</p>
              <h2 className={styles.sectionTitle}>Know before you book, queue or join.</h2>
            </div>
            <p className={styles.sectionLead}>
              Quick answers for customers, shops, candidates and employees. The full FAQ covers
              accounts, privacy, onboarding, careers and HR policy too.
            </p>
          </div>

          <div className={styles.faqGrid}>
            {HOME_FAQS.map((item) => (
              <details className={styles.faqItem} key={item.question}>
                <summary>{item.question}</summary>
                <p>{item.answer}</p>
              </details>
            ))}
          </div>

          <div className={styles.faqActions}>
            <Link href="/faq" className={styles.primaryLink}>View all FAQs <span aria-hidden="true">→</span></Link>
            <Link href="/contact-us" className={styles.outlineLink}>Contact FastQue</Link>
          </div>
        </div>
      </section>

      <section className={styles.finalCta}>
        <div className={styles.finalCtaInner}>
          <p className={styles.eyebrow}>Your next chair is closer than you think</p>
          <h2>Book the time. Or join the line.</h2>
          <p>Find a barbershop and choose the way you want to walk in.</p>
          <div className={styles.finalActions}>
            <Link href="/search" className={styles.finalPrimary}>Find a barber</Link>
            {shopLinks && <Link href="/shop" className={styles.finalSecondary}>✨ Marketplace</Link>}
            <Link href="/login" className={styles.finalSecondary}>Sign in</Link>
          </div>
        </div>
      </section>

      </main>

    </div>
  );
}
