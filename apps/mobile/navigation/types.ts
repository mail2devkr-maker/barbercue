import type { NavigatorScreenParams } from '@react-navigation/native';
import type { OperatingHoursDto, ServiceDto, VisitOfferDto } from '@barbercue/shared';

// Multi-service booking core mission — the booking wizard now carries the customer's COMPLETE
// service selection (ordered) step to step, not a single serviceId/serviceName/servicePrice set.
// name/price/durationMinutes here are display-only hints for rendering earlier steps' summaries
// without extra round-trips (same convention the single-service fields followed before this
// mission) — the backend never trusts them: BookingsService.create independently re-derives
// duration/price from serviceIds alone (see ConfirmBookingScreen's own comment on this).
export interface SelectedServiceParam {
  id: string;
  name: string;
  price: number;
  durationMinutes: number;
}

// Params are carried forward step-to-step rather than re-fetched, since the customer already
// loaded them on the salon profile screen — same data-flow shape as apps/web's BookingFlow.
export type SearchStackParamList = {
  // initialQuery/initialLat/initialLng let Home's search card and Popular Services chips hand off
  // a query (and, when the customer's location is already known, coordinates) into this screen's
  // own search state without duplicating the search engine itself — SalonSearchScreen still owns
  // `q`/`nearMe` and the one real request to DISCOVERY_PATHS.salons.
  SalonSearch: { selectedStyleName?: string; initialQuery?: string; service?: string; initialLat?: number; initialLng?: number; initialFavoritesOnly?: boolean } | undefined;
  Offers: undefined;
  SalonProfile: {
    countryCode: string;
    citySlug: string;
    salonSlug: string;
    selectedStyleName?: string;
    /** Public promotion selected from Offers; the server remains authoritative at booking. */
    offerId?: string;
    offerTitle?: string;
    /** From the Live Queue page: 'join' opens the walk-in join screen as soon as the shop loads. */
    intent?: 'join' | 'book';
  };
  StaffSelect: {
    salonId: string;
    salonName: string;
    services: SelectedServiceParam[];
    operatingHours: OperatingHoursDto[];
    // Pre-confirmation timezone fix — the salon's resolved IANA zone (SalonProfileDto.
    // salonTimezone), carried forward step-to-step the same way operatingHours already is, so
    // every date/slot render from here through ConfirmBooking uses the salon's own local time
    // rather than the device's. Null degrades to the device zone, same convention as elsewhere.
    salonTimezone: string | null;
    selectedStyleName?: string;
    offerId?: string;
    offerTitle?: string;
    /** The shop's own offers; the last step applies the best one for the chosen services and time. */
    visitOffers?: VisitOfferDto[];
    currency?: string | null;
    countryCode?: string | null;
    onlineBookingDiscountPercent?: number;
  };
  DateSelect: {
    salonId: string;
    salonName: string;
    services: SelectedServiceParam[];
    operatingHours: OperatingHoursDto[];
    salonTimezone: string | null;
    preferredStaffId: string | null;
    preferredStaffName: string | null;
    selectedStyleName?: string;
    offerId?: string;
    offerTitle?: string;
    /** The shop's own offers; the last step applies the best one for the chosen services and time. */
    visitOffers?: VisitOfferDto[];
    currency?: string | null;
    countryCode?: string | null;
    onlineBookingDiscountPercent?: number;
  };
  SlotSelect: {
    salonId: string;
    salonName: string;
    services: SelectedServiceParam[];
    salonTimezone: string | null;
    preferredStaffId: string | null;
    preferredStaffName: string | null;
    date: string;
    selectedStyleName?: string;
    offerId?: string;
    offerTitle?: string;
    /** The shop's own offers; the last step applies the best one for the chosen services and time. */
    visitOffers?: VisitOfferDto[];
    currency?: string | null;
    countryCode?: string | null;
    onlineBookingDiscountPercent?: number;
  };
  ConfirmBooking: {
    salonId: string;
    salonName: string;
    services: SelectedServiceParam[];
    salonTimezone: string | null;
    preferredStaffId: string | null;
    preferredStaffName: string | null;
    slotStart: string;
    slotEnd: string;
    selectedStyleName?: string;
    offerId?: string;
    offerTitle?: string;
    /** The shop's own offers; the last step applies the best one for the chosen services and time. */
    visitOffers?: VisitOfferDto[];
    currency?: string | null;
    countryCode?: string | null;
    onlineBookingDiscountPercent?: number;
  };
  WalkInJoin: { salonId: string; salonName: string; services: ServiceDto[]; currency?: string; countryCode?: string; serviceOffers?: Array<{ serviceId: string; offerId: string; offerPrice: number; saving: number }>; visitOffers?: VisitOfferDto[]; salonTimezone?: string | null };
};

export type HomeStackParamList = {
  // Owner (18 Nov): the customer's first tab is their Dashboard; Home stays reachable by name.
  CustomerDashboard: undefined;
  Home: undefined;
  StyleAdvisor: undefined;
  StyleGallery: undefined;
};

export type BookingsStackParamList = {
  MyBookings: undefined;
  /** action: from the My bookings card — open straight into Cancel or Reschedule. */
  BookingDetail: { bookingId: string; action?: 'cancel' | 'reschedule' };
  MyInvoices: undefined;
  InvoiceDetail: { invoiceId: string };
};

export type QueueStackParamList = {
  QueueHome: undefined;
};

export type AccountStackParamList = {
  Account: undefined;
  Assistant: { salonId?: string } | undefined;
  StyleAdvisor: undefined;
  StyleGallery: undefined;
  Notifications: undefined;
  CreditsHistory: undefined;
  // Customer dashboard (website parity, 17 Nov 2026)
  CustomerDashboard: undefined;
  RecentlyViewed: undefined;
  MyReviews: undefined;
  /** Digital tips: one finished visit, and everything given so far. */
  Tip: { bookingId?: string; queueEntryId?: string; invoiceId?: string };
  TipsGiven: undefined;
  MyProfile: undefined;
  Security: undefined;
  // Mobile Shop Owner Onboarding mission — reachable directly from Account ("List your shop") and
  // via the pending-intent replay from the signed-out CTAs (see shop-registration-intent.ts).
  RegisterShop: undefined;
  IssueDropBox: undefined;
  // Website parity (Dec 2026): FastQue Connect, Talent and Home for the customer.
  Messages: undefined;
  Conversation: { conversationId: string; title?: string };
  Jobs: undefined;
  JobSearch: { filters?: Record<string, string> } | undefined;
  JobDetail: { id: string };
  Professionals: undefined;
  ProfessionalDetail: { slug: string };
  JobRegister: { nextJobId?: string } | undefined;
  JobProfile: { tab?: string } | undefined;
  JobResume: undefined;
  ShiftCode: undefined;
  HomeServices: undefined;
  HomeSearch: { filters?: Record<string, string> } | undefined;
  HomeProfessional: { id: string };
  HomeBooking: { packageId?: string; providerId?: string; offers?: string } | undefined;
  HomeTracking: { code: string };
  HomeAccount: { tab?: string } | undefined;
  HomeCommunity: undefined;
};

// Bottom-tab level — each tab owns its own native stack. NavigatorScreenParams lets a caller
// jump into a specific screen of another tab's stack (e.g. Home's "Find a salon" CTA opening
// SearchTab directly at SalonSearch) with full type-checking on the nested params.
export type TabParamList = {
  HomeTab: NavigatorScreenParams<HomeStackParamList>;
  SearchTab: NavigatorScreenParams<SearchStackParamList>;
  BookingsTab: NavigatorScreenParams<BookingsStackParamList>;
  QueueTab: NavigatorScreenParams<QueueStackParamList>;
  AccountTab: NavigatorScreenParams<AccountStackParamList>;
  // Not a real page: pressing the Menu tab opens the menu sheet (RootNavigator) instead.
  MenuTab: undefined;
};
