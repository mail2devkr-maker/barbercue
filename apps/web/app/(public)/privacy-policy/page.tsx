import type { Metadata } from "next";
import Link from "next/link";
import { COMPANY } from "../../../components/landing/PolicyPage";
import { CustomerShell } from "../../../components/layout/CustomerShell";
import { CookiePreferencesLink } from "../../../components/privacy/ConsentBanner";
import { absoluteUrl } from "../../../lib/seo";
import { payLinksEnabled } from "../../../lib/dashboard-flags";
import styles from "./privacy-policy.module.css";

const TITLE = "Privacy Policy";
const DESCRIPTION =
  "How FastQue handles your personal data, your rights under India's Digital Personal Data Protection Act, 2023, and how to raise a privacy complaint.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: absoluteUrl("/privacy-policy") },
  openGraph: {
    title: `${TITLE} | FastQue`,
    description: DESCRIPTION,
    url: absoluteUrl("/privacy-policy"),
    type: "website",
  },
};

export default function PrivacyPolicyPage() {
  return (
    <CustomerShell>
      <main className={styles.page}>
        <article className={styles.article}>
          <header className={styles.hero}>
            <p className={styles.eyebrow}>FastQue legal information</p>
            <h1>Privacy Policy</h1>
            <p className={styles.updated}>Last updated: December 24, 2026</p>
            <p className={styles.lead}>
              This policy explains how FastQue handles information when you use the FastQue mobile app and fastque.com.
              FastQue helps customers discover salons, book appointments and follow participating live queues, while
              helping salons manage their services, staff, bookings and queue operations.
            </p>
            <p className={styles.lead}>
              FastQue is operated by {COMPANY.legalName}, which decides why and how your personal data is used on
              FastQue. A salon you visit also uses your booking details to serve you, and is responsible for its own
              use of them.
            </p>
          </header>

          <nav className={styles.contents} aria-label="Privacy policy sections">
            <a href="#rights">Your rights (DPDP Act)</a>
            <a href="#data">Information FastQue handles</a>
            <a href="#use">How FastQue uses it</a>
            <a href="#sharing">Services involved</a>
            <a href="#advertising">Advertising choices</a>
            <a href="#retention">Retention and deletion</a>
            <a href="#contact">Grievances and contact</a>
            <a href="#security">Security and data breaches</a>
          </nav>

          <section id="rights">
            <h2>Your rights under the Digital Personal Data Protection Act, 2023</h2>
            <p>
              This policy is FastQue&apos;s notice to you under India&apos;s Digital Personal Data Protection Act, 2023
              (the DPDP Act). It says which personal data FastQue handles, why, how you can use your rights and how to
              complain. The Act&apos;s duties for companies apply from May 2027. You can use the rights below now.
            </p>
            <div className={styles.stack}>
              <section>
                <h3>Your consent</h3>
                <p>
                  FastQue asks before it uses optional data: analytics and marketing cookies, and your phone&apos;s
                  location, camera, photos, microphone and notifications. You can refuse any of these and still book a
                  salon. Other data, such as your phone number or email and your booking details, is needed to provide
                  the service you ask for.
                </p>
                <p>
                  You can withdraw your consent at any time. Change your cookie choice here: <CookiePreferencesLink />.
                  Turn off a phone permission in your phone&apos;s settings. For anything else, email us. Withdrawing
                  consent does not affect what was done before you withdrew it.
                </p>
              </section>
              <section>
                <h3>What you can ask for</h3>
                <ul>
                  <li>
                    <strong>Access:</strong> what personal data FastQue holds about you, how it is used and which
                    companies have received it.
                  </li>
                  <li>
                    <strong>Correction:</strong> to correct, complete or update your data. You can also edit your name,
                    gender, address and contact email in your FastQue profile.
                  </li>
                  <li>
                    <strong>Erasure:</strong> to delete your account or particular data, unless a law requires FastQue
                    to keep it. See <a href="#retention">Retention and deletion</a>.
                  </li>
                  <li>
                    <strong>Nomination:</strong> to name another person who can use these rights if you die or become
                    unable to use them yourself.
                  </li>
                  <li>
                    <strong>Complaint:</strong> to have a grievance answered. See{" "}
                    <a href="#contact">Grievances and contact</a>.
                  </li>
                </ul>
                <p>
                  To use a right, email <a href={`mailto:${COMPANY.email}?subject=Privacy%20request`}>{COMPANY.email}</a>{" "}
                  from the email address on your account, or include your registered phone number. FastQue may first
                  check that the account is yours. Never send a password, OTP or UPI PIN.
                </p>
              </section>
              <section>
                <h3>Children</h3>
                <p>
                  If you are under 18, please use FastQue only with the consent of your parent or guardian. Work
                  assignments are open only to people aged 18 or over. If you think a child has given FastQue personal
                  data without that consent, email us and we will delete it.
                </p>
              </section>
            </div>
          </section>

          <section id="advertising">
            <h2>Optional advertising measurement</h2>
            <p>
              When you allow advertising measurement on fastque.com, FastQue uses Meta Pixel to share
              activity such as page views, searches, salon views and confirmed bookings with Meta.
              Meta receives browser and network information when the Pixel runs.
              Use Advertising choices to decline or withdraw your permission at any time.
              FastQue also honors the Global Privacy Control browser signal for this measurement.
            </p>
          </section>

          <section id="data">
            <h2>Information FastQue handles</h2>
            <div className={styles.stack}>
              <section>
                <h3>Account and sign-in information</h3>
                <p>
                  FastQue may handle your email address, phone number, account role, language preference and session
                  information when you sign in or use a FastQue account. Depending on the account, you can sign in with a
                  code sent to your phone, an email and password, Google or Apple. You may also choose to add your name,
                  gender, address, contact email and a profile picture.
                </p>
              </section>
              <section>
                <h3>Location information</h3>
                <p>
                  The mobile app requests foreground precise location only when you choose a location-based feature,
                  such as nearby discovery or using the current location while registering a shop. Nearby-search
                  coordinates are sent with that search. FastQue does not request background location through these
                  features.
                </p>
                <p>
                  You may also choose to share your location in a chat. A home-service professional&apos;s location can be
                  shown to the customer during a visit, and a worker&apos;s location can be recorded when checking in to a
                  work assignment.
                </p>
              </section>
              <section>
                <h3>Booking, queue and salon information</h3>
                <p>
                  FastQue handles the information needed to operate bookings and live queues, including selected salon,
                  service, staff preference, appointment time, booking status, cancellation or reschedule information,
                  queue position and applicable amount. Salon operators may provide shop profile details, services,
                  working hours, staff details and chair information.
                </p>
                <p>
                  A salon can also add the name and phone number of a customer who walks in, or a list of its own
                  customers. If our team contacts a business about joining FastQue, we keep its contact details and notes
                  of the conversation. A conversation is recorded only with consent, and Google Gemini may turn the
                  recording into notes.
                </p>
              </section>
              <section>
                <h3>Messages with a salon</h3>
                <p>
                  When you use FastQue chat, FastQue stores the messages, files and voice notes you send, so that you and
                  the salon can read them. FastQue&apos;s team does not browse chats. An authorised team member can open
                  one only for a stated reason, such as a support request or an abuse report, and that access is
                  recorded.
                </p>
              </section>
              <section>
                <h3>Home services, shop orders, jobs and work</h3>
                <ul>
                  <li>
                    <strong>Home services:</strong> the address and map location of the visit, the contact name and phone
                    number, and the services booked.
                  </li>
                  <li>
                    <strong>Shop orders:</strong> your name, phone number, email, delivery and billing address, and the
                    products ordered.
                  </li>
                  <li>
                    <strong>Jobs:</strong> the profile you create, such as name, date of birth, contact details, skills,
                    work history and references, and your applications. Employers can see the profile according to the
                    visibility you choose. Please add a reference only with that person&apos;s permission.
                  </li>
                  <li>
                    <strong>Work assignments:</strong> name, date of birth, college, and the UPI ID or bank account used to
                    pay you. Bank account numbers are stored encrypted.
                  </li>
                </ul>
              </section>
              <section>
                <h3>Payment-routing and promotional-credit information</h3>
                <p>
                  A salon may upload a payment QR image and, when FastQue can safely read a valid UPI payment QR, the
                  associated UPI ID and payee name. After a booking is created, FastQue can present the server-calculated
                  payable amount, the salon QR and a generic UPI payment intent. FastQue Credits are promotional credits
                  recorded against an account and may affect the final amount returned by the booking service.
                </p>
                {payLinksEnabled() ? (
                  <p>
                    Opening a UPI app, scanning a salon&apos;s QR or returning to FastQue does not make FastQue mark a direct
                    payment to a salon as paid or verify its settlement.
                  </p>
                ) : (
                  <p>
                    FastQue is not a payment gateway. Opening a UPI app, scanning a QR or returning to FastQue does not
                    make FastQue mark a payment as paid or verify settlement.
                  </p>
                )}
                {payLinksEnabled() && (
                  <p>
                    When you pay online through FastQue, the payment is processed by our payment partner Razorpay. FastQue
                    receives the payment and order references, amount, status, the payment method type (for example UPI
                    or card) and refund status. FastQue does not receive or store your card number, CVV, UPI PIN or OTP.
                  </p>
                )}
              </section>
              <section>
                <h3>Photos and content you choose to provide</h3>
                <p>
                  Salon operators can upload or link salon cover, gallery and payment-QR images. Customers who submit a
                  review may provide a rating and optional review text; review text can appear on the relevant public
                  salon profile, without a customer display name. Owners can add a response to a review.
                </p>
                <p>
                  The optional Style Advisor makes hairstyle previews from a photo you choose. FastQue does not store
                  that original photo. It is held only until the preview is made or the request ends. Previews are
                  currently made on FastQue&apos;s own computer. If FastQue uses Google&apos;s Gemini service for this
                  instead, that service receives the photo to make the preview.
                </p>
                <p>
                  Previews and looks you save are kept in private storage until you delete them. If you choose a look for
                  your next visit, that salon can see it until 7 days after the visit.
                </p>
                <p>
                  A photo of a salon&apos;s price list is read by AI to fill in its services. FastQue may also use it to
                  improve its own AI.
                </p>
              </section>
              <section>
                <h3>FastQue Assistant</h3>
                <p>
                  When you type or speak to the FastQue Assistant, your words are sent to an AI service so that it can
                  understand the request. Speech is turned into text by your phone&apos;s or browser&apos;s own speech
                  service. FastQue does not keep the audio or the text of what you say; it keeps a record of the action
                  taken.
                </p>
              </section>
              <section>
                <h3>Notification information</h3>
                <p>
                  If you allow notifications, FastQue registers a push token for your device and your notification
                  preferences to deliver booking, queue, offer and operational updates. Notification content is designed
                  to avoid unnecessary customer contact details.
                </p>
              </section>
              <section>
                <h3>Website analytics</h3>
                <p>
                  Only if you allow it, FastQue measures how fastque.com is used. See{" "}
                  <Link href="/privacy/analytics">how we measure visits</Link>.
                </p>
              </section>
            </div>
          </section>

          <section id="use">
            <h2>How FastQue uses information</h2>
            <ul>
              <li>Authenticate users, protect sessions and apply role-based access controls.</li>
              <li>Show salons, services, availability, booking details and live-queue updates.</li>
              <li>Operate booking creation, cancellation, rescheduling, payment-routing display and promotional-credit redemption.</li>
              <li>Let salon operators manage their shop profile, photos, payment QR, staff, chairs, services and operations.</li>
              <li>Carry messages between customers and salons, and run the home visits, shop orders, job applications and work assignments you ask for.</li>
              <li>Answer requests made to the FastQue Assistant and make the hairstyle previews you ask for.</li>
              <li>Send requested or enabled in-app and device notifications.</li>
              <li>Measure how the website is used, if you allow it.</li>
              <li>Prevent abuse, diagnose service failures and maintain audit records for authorised operational actions.</li>
            </ul>
          </section>

          <section id="sharing">
            <h2>Services involved in providing FastQue</h2>
            <p>
              FastQue sends information to its application backend and configured storage service to provide the product.
              Salon images and payment QR images are public-facing shop content when a salon publishes them, while access
              to account, booking and operational data is controlled by FastQue roles and endpoints.
            </p>
            <ul>
              <li>
                <strong>Google sign-in:</strong> when you choose Google sign-in, Google processes the authentication
                request and FastQue receives the verified identity information needed to sign you in.
              </li>
              <li>
                <strong>Apple sign-in:</strong> when you choose Sign in with Apple, Apple processes the request in the
                same way. Apple lets you hide your email address from FastQue.
              </li>
              <li>
                <strong>2Factor:</strong> sends the sign-in code to your phone number by SMS.
              </li>
              <li>
                <strong>Google Gemini and Groq:</strong> AI services that help the FastQue Assistant understand a request.
                Gemini may also read a price-list photo or a recorded conversation. FastQue also uses its own AI for this
                work.
              </li>
              <li>
                <strong>Expo notifications:</strong> when notifications are enabled, Expo&apos;s push service processes the
                device push token and notification delivery request, and Google or Apple delivers it to your phone.
              </li>
              <li>
                <strong>Resend transactional email:</strong> FastQue uses Resend to send transactional email where
                applicable, such as password-reset and staff-invitation messages.
              </li>
              <li>
                <strong>Hosting companies:</strong> provide the servers, database and file storage FastQue runs on.
              </li>
              <li>
                <strong>WhatsApp, maps and Google&apos;s AI page:</strong> when you tap a button that opens one of these,
                that service&apos;s own privacy policy applies.
              </li>
              <li>
                <strong>Your UPI app and salon:</strong> when you use a UPI payment option, the payment is handled by the
                UPI app and the salon&apos;s payment account. FastQue does not receive an automatic settlement confirmation.
              </li>
              {payLinksEnabled() && (
                <li>
                  <strong>Razorpay:</strong> processes online payments, refunds and settlements made through FastQue and
                  receives the payment details you enter in its checkout.
                </li>
              )}
            </ul>
            <p>
              Some of these companies process data outside India. FastQue may also share data when a law or a lawful
              order requires it. This policy will be updated when a new company starts to receive personal data for
              FastQue.
            </p>
          </section>

          <section id="retention">
            <h2>Retention and deletion</h2>
            <p>
              FastQue retains account, booking, queue, credit and authorised
              operational records while they are needed to operate the service, maintain security and meet applicable
              record-keeping obligations. The current FastQue implementation does not use one universal automatic
              deletion schedule for all account and operational records.
            </p>
            <p>
              Salon operators can remove salon and payment-QR images through the relevant shop-management controls.
              Authenticated customer accounts can be deleted in the FastQue mobile app from Account &gt; Delete account.
              That flow removes direct account identifiers, profile details and picture, linked sign-in methods, refresh-session records,
              phone-keyed OTP requests, customer reviews and attached owner responses, push-device registrations, notification preferences
              and in-app notifications.
              Booking, credit, subscription
              and security records may remain only in de-identified form where necessary for transaction integrity,
              security and applicable record-keeping obligations.
            </p>
            <p>
              To also delete chat messages, saved looks, home-service addresses, shop orders, or a job or work profile,
              email <a href={`mailto:${COMPANY.email}?subject=Privacy%20request`}>{COMPANY.email}</a>. FastQue will delete
              them unless a law requires a record to be kept.
            </p>
            <p>
              If you no longer have the app, see <Link href="/account-deletion">FastQue account deletion</Link> for a
              support-assisted request path. FastQue does not publish one universal automatic deletion period.
            </p>
          </section>

          <section id="contact">
            <h2>Grievances and contact</h2>
            <p>For any question, request or complaint about your personal data, write to:</p>
            <p className={styles.notice}>
              <strong>Privacy and grievance contact</strong>
              <br />
              {COMPANY.legalName}
              <br />
              <a href={`mailto:${COMPANY.email}?subject=Privacy%20grievance`}>{COMPANY.email}</a>
            </p>
            <p>
              FastQue answers a grievance within 30 days of receiving it. If the answer does not settle it, you can
              complain to the Data Protection Board of India under the DPDP Act.
            </p>
          </section>

          <section id="security">
            <h2>Security and data breaches</h2>
            <p>
              FastQue uses HTTPS for its public web service and application API. The product uses authenticated sessions,
              role-based access controls and server-side validation for the functions described above. No system can
              guarantee absolute security, so please keep your sign-in credentials and device access secure.
            </p>
            <h3>If there is a data breach</h3>
            <p>
              If a breach affects your personal data, FastQue will tell you without delay through your account, email or
              phone number. We will say what happened, what it may mean for you, what we are doing about it, what you can
              do to stay safe and whom to contact. FastQue will also report the breach to the Data Protection Board of
              India and other authorities as the law requires.
            </p>
          </section>

          <section>
            <h2>Changes to this policy</h2>
            <p>
              FastQue will update this policy when its data practices or relevant processors change. The current version
              is published at <Link href="/privacy-policy">fastque.com/privacy-policy</Link>.
            </p>
          </section>
        </article>
      </main>
    </CustomerShell>
  );
}
