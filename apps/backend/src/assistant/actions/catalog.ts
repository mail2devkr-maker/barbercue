import {
  ADMIN_PERMISSION_ROLES,
  AssistantActionId,
  Role,
} from '@barbercue/shared';
import type { ActionDef } from './kit';

// CO_FOUNDER manages shops through the same delegated Owner Dashboard access as PLATFORM_ADMIN
// (#382). Both platform roles only count from an ADMIN-audience (TOTP) session - enforced in
// AssistantService.effectiveRoles/checkAccess - and the per-shop check still runs on every action.
const SHOP_MANAGERS: Role[] = [
  Role.SALON_OWNER,
  Role.PLATFORM_ADMIN,
  Role.CO_FOUNDER,
];
const SHOP_TEAM: Role[] = [
  Role.SALON_OWNER,
  Role.SALON_STAFF,
  Role.PLATFORM_ADMIN,
  Role.CO_FOUNDER,
];
const CUSTOMERS: Role[] = [Role.CUSTOMER];
const OWNERS: Role[] = [Role.SALON_OWNER];
const PLATFORM_READERS: Role[] = [
  Role.PLATFORM_ADMIN,
  Role.CO_FOUNDER,
  Role.PLATFORM_VIEWER,
];
const EVERYONE: Role[] = Object.values(Role);
const EMPLOYEES: Role[] = [Role.FIELD_EXECUTIVE];

const read = (
  title: string,
  roles: Role[],
  access: ActionDef['access'],
  examples: string[],
): ActionDef => ({
  title,
  kind: 'READ',
  confirm: false,
  roles,
  access,
  examples,
});
const write = (
  title: string,
  roles: Role[],
  access: ActionDef['access'],
  examples: string[],
): ActionDef => ({
  title,
  kind: 'WRITE',
  confirm: true,
  roles,
  access,
  examples,
});

/**
 * The allowlist. Anything not here cannot be executed, whatever the words say. Every write needs an
 * on-screen confirmation. `roles` is only the first filter; the shop-level check and the existing
 * service's own rules decide.
 */
export const ASSISTANT_ACTIONS: Record<AssistantActionId, ActionDef> = {
  // ---- staff
  [AssistantActionId.STAFF_LIST]: read(
    'Show staff',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['Show my staff'],
  ),
  [AssistantActionId.STAFF_ADD]: write(
    'Add a staff member',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['Add Ravi as staff 9876543210'],
  ),
  [AssistantActionId.STAFF_SET_STATUS]: write(
    'Activate or deactivate staff',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['Deactivate staff Ravi', 'Activate staff Ravi'],
  ),
  [AssistantActionId.STAFF_RENAME]: write(
    'Rename a staff member',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['Rename staff Ravi to Ravi Kumar'],
  ),
  // ---- services
  [AssistantActionId.SERVICE_LIST]: read(
    'Show services',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['List my services'],
  ),
  [AssistantActionId.SERVICE_ADD]: write(
    'Add a service',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['Add service Beard trim ₹100 20 minutes'],
  ),
  [AssistantActionId.SERVICE_SET_PRICE]: write(
    'Change a service price',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['Change Haircut price from ₹200 to ₹150', 'Increase Massage price by 10%'],
  ),
  [AssistantActionId.SERVICE_SET_DURATION]: write(
    'Change a service duration',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['Set Haircut duration to 45 minutes'],
  ),
  [AssistantActionId.SERVICE_RENAME]: write(
    'Rename a service',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['Rename service Facial to Gold Facial'],
  ),
  [AssistantActionId.SERVICE_ARCHIVE]: write(
    'Remove (archive) a service',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['Remove service Facial'],
  ),
  [AssistantActionId.SERVICE_RESTORE]: write(
    'Restore an archived service',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['Restore service Facial'],
  ),
  // ---- opening hours
  [AssistantActionId.HOURS_VIEW]: read(
    'Show opening hours',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['Show opening hours'],
  ),
  [AssistantActionId.HOURS_SET]: write(
    'Change opening hours',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['Close on Sunday', 'Set Monday hours 10 am to 8 pm', 'Set opening hours every day 9 am to 9 pm'],
  ),
  // ---- live queue
  [AssistantActionId.QUEUE_STATUS]: read(
    'Show the live queue',
    SHOP_TEAM,
    'STAFF_OR_ADMIN',
    ["Show today's queue"],
  ),
  [AssistantActionId.QUEUE_CALL_NEXT]: write(
    'Call the next customer',
    SHOP_TEAM,
    'STAFF_OR_ADMIN',
    ['Call next'],
  ),
  [AssistantActionId.QUEUE_MARK_ARRIVED]: write(
    'Mark a customer arrived',
    SHOP_TEAM,
    'STAFF_OR_ADMIN',
    ['Token 12 arrived'],
  ),
  [AssistantActionId.QUEUE_NO_SHOW]: write(
    'Mark a no-show',
    SHOP_TEAM,
    'STAFF_OR_ADMIN',
    ['Token 12 no show'],
  ),
  [AssistantActionId.QUEUE_CANCEL]: write(
    'Cancel a queue entry',
    SHOP_TEAM,
    'STAFF_OR_ADMIN',
    ['Cancel token 12'],
  ),
  [AssistantActionId.QUEUE_COMPLETE]: write(
    'Complete a service',
    SHOP_TEAM,
    'STAFF_OR_ADMIN',
    ['Complete token 12'],
  ),
  [AssistantActionId.QUEUE_ADD_WALK_IN]: write(
    'Add a walk-in to the queue',
    SHOP_TEAM,
    'STAFF_OR_ADMIN',
    ['Add walk-in Amit'],
  ),
  // ---- schedule and customers (the shop bookings list is owner/admin only in FastQue, so these are too;
  //      barbers keep using the Live Queue)
  [AssistantActionId.SCHEDULE_VIEW]: read(
    'Show appointments',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ["Show today's appointments", "Tomorrow's bookings"],
  ),
  [AssistantActionId.BOOKING_CANCEL_BY_SHOP]: write(
    'Cancel an appointment',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ["Cancel today's 5 pm appointment"],
  ),
  [AssistantActionId.BOOKING_RESCHEDULE_BY_SHOP]: write(
    'Reschedule an appointment',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ["Move tomorrow's 5 pm appointment to 6 pm"],
  ),
  [AssistantActionId.CUSTOMERS_FIND]: read(
    'Find customers',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['Find customer Amit', 'Show customers'],
  ),
  [AssistantActionId.TODAY_INSIGHTS]: read(
    "Today's sales and summary",
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ["Show today's sales", "Today's summary"],
  ),
  // ---- customers (self-service)
  [AssistantActionId.SALON_SEARCH]: read(
    'Find a salon',
    Object.values(Role),
    'ANY_SIGNED_IN',
    ['Find a haircut salon'],
  ),
  [AssistantActionId.MY_BOOKINGS]: read('Show my bookings', CUSTOMERS, 'SELF', [
    'Show my bookings',
  ]),
  [AssistantActionId.MY_BOOKING_CANCEL]: write(
    'Cancel my appointment',
    CUSTOMERS,
    'SELF',
    ['Cancel my appointment'],
  ),
  [AssistantActionId.MY_BOOKING_RESCHEDULE]: write(
    'Reschedule my appointment',
    CUSTOMERS,
    'SELF',
    ['Move my appointment to tomorrow 6 pm'],
  ),
  [AssistantActionId.MY_QUEUE_STATUS]: read(
    'My queue status',
    CUSTOMERS,
    'SELF',
    ['Show my queue status'],
  ),
  [AssistantActionId.MY_QUEUE_LEAVE]: write(
    'Leave the queue',
    CUSTOMERS,
    'SELF',
    ['Leave the queue'],
  ),
  [AssistantActionId.BOOK_APPOINTMENT]: write(
    'Book an appointment',
    CUSTOMERS,
    'SELF',
    ['Book haircut tomorrow 5 pm'],
  ),
  // ---- batch 3: shop
  [AssistantActionId.CHAIRS_LIST]: read(
    'Show chairs',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['Show chairs'],
  ),
  [AssistantActionId.CHAIRS_ADD]: write(
    'Add a chair',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['Add a new chair Chair 3'],
  ),
  [AssistantActionId.CHAIRS_SET_STATUS]: write(
    'Activate, deactivate or repair a chair',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['Put Chair 2 in maintenance', 'Deactivate Chair 2'],
  ),
  [AssistantActionId.STAFF_HOURS_VIEW]: read(
    'Show a staff member’s weekly hours',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ["Show staff Ravi's hours"],
  ),
  [AssistantActionId.STAFF_HOURS_SET]: write(
    'Change a staff member’s weekly hours',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['Staff Ravi Sunday off', 'Set staff Ravi hours Monday 10 am to 6 pm'],
  ),
  [AssistantActionId.BOOKING_NO_SHOW]: write(
    'Mark an appointment as no-show',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ["Mark today's 5 pm appointment as no show"],
  ),
  [AssistantActionId.OFFERS_LIST]: read('Show offers', OWNERS, 'OWNER_ONLY', [
    'Show offers',
  ]),
  [AssistantActionId.OFFERS_PAUSE]: write(
    'Pause an offer',
    OWNERS,
    'OWNER_ONLY',
    ['Pause Diwali offer'],
  ),
  [AssistantActionId.OFFERS_PUBLISH]: write(
    'Publish an offer',
    OWNERS,
    'OWNER_ONLY',
    ['Publish Diwali offer'],
  ),
  [AssistantActionId.REVIEWS_LIST]: read(
    'Show reviews',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['Show reviews'],
  ),
  [AssistantActionId.REVIEWS_REPLY]: write(
    'Reply to a review',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['Reply to review: Thank you, please visit again!'],
  ),
  [AssistantActionId.INVOICES_LIST]: read(
    'Show invoices',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['Show invoices'],
  ),
  [AssistantActionId.REVENUE_REPORT]: read(
    'Revenue report',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['Sales report this week', 'Revenue report this month'],
  ),
  // ---- batch 3: everyone
  [AssistantActionId.NOTIFICATIONS_LIST]: read(
    'Show my notifications',
    EVERYONE,
    'ANY_SIGNED_IN',
    ['Show notifications'],
  ),
  [AssistantActionId.NOTIFICATIONS_READ_ALL]: write(
    'Mark all notifications read',
    EVERYONE,
    'ANY_SIGNED_IN',
    ['Mark all notifications read'],
  ),
  // ---- batch 3: customer
  [AssistantActionId.MY_QUEUE_JOIN]: write(
    'Join this salon’s queue',
    CUSTOMERS,
    'SELF',
    ['Join the queue for haircut'],
  ),
  [AssistantActionId.MY_FAVORITES]: read(
    'Show my favorite salons',
    CUSTOMERS,
    'SELF',
    ['Show my favorite salons'],
  ),
  [AssistantActionId.MY_FAVORITE_ADD]: write(
    'Save this salon as a favorite',
    CUSTOMERS,
    'SELF',
    ['Add this salon to favorites'],
  ),
  [AssistantActionId.MY_FAVORITE_REMOVE]: write(
    'Remove a favorite salon',
    CUSTOMERS,
    'SELF',
    ['Remove from favorites'],
  ),
  [AssistantActionId.MY_INVOICES]: read('Show my bills', CUSTOMERS, 'SELF', [
    'Show my bills',
  ]),
  // ---- batch 3: platform (read-only; the platform viewer included)
  [AssistantActionId.ADMIN_OVERVIEW]: read(
    'Platform overview (last 30 days)',
    PLATFORM_READERS,
    'PLATFORM',
    ['Show platform overview'],
  ),
  [AssistantActionId.ADMIN_SHOP_STATUS]: read(
    'Which shops are open now',
    PLATFORM_READERS,
    'PLATFORM',
    ['How many shops are open'],
  ),
  // ---- batch 4: explicit choices and stronger confirmations
  [AssistantActionId.QUEUE_ASSIGN]: write(
    'Seat a customer with a barber and chair',
    SHOP_TEAM,
    'STAFF_OR_ADMIN',
    ['Assign token 5 to Ravi Chair 1'],
  ),
  [AssistantActionId.QUEUE_START]: write(
    'Start a service',
    SHOP_TEAM,
    'STAFF_OR_ADMIN',
    ['Start token 5'],
  ),
  [AssistantActionId.BOOKING_IN_SHOP]: write(
    'Book an appointment for a walk-up caller',
    SHOP_TEAM,
    'STAFF_OR_ADMIN',
    ['Book haircut appointment for Amit tomorrow 5 pm'],
  ),
  [AssistantActionId.BOOKING_CORRECT_COMPLETED]: write(
    'Correct a no-show to completed',
    SHOP_TEAM,
    'STAFF_OR_ADMIN',
    ['5 pm appointment no show was wrong, mark completed'],
  ),
  // ---- batch 5: offers, shop profile, customer review, language
  [AssistantActionId.OFFERS_CREATE]: write(
    'Create an offer (as a draft)',
    OWNERS,
    'OWNER_ONLY',
    ['Create Diwali offer 20% off for 10 days'],
  ),
  [AssistantActionId.OFFERS_EDIT]: write(
    'Change an offer’s discount or end date',
    OWNERS,
    'OWNER_ONLY',
    ['Change Diwali offer to 25%', 'Extend Diwali offer till 30 Nov'],
  ),
  [AssistantActionId.SALON_PROFILE_VIEW]: read(
    'Show my shop profile',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['Show shop profile'],
  ),
  [AssistantActionId.SALON_PROFILE_SET]: write(
    'Change shop description, phone, email or address',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['Change shop description: Best haircuts in town'],
  ),
  [AssistantActionId.REVIEW_WRITE]: write(
    'Review a completed visit',
    CUSTOMERS,
    'SELF',
    ['Give Haircut 5 star review: very good'],
  ),
  [AssistantActionId.LANGUAGE_SET]: write(
    'Change my app language',
    EVERYONE,
    'ANY_SIGNED_IN',
    ['Change my language to Hindi'],
  ),
  // ---- batch 6: a field employee's own CRM, read-only
  [AssistantActionId.EMPLOYEE_DASHBOARD]: read(
    'My field work summary',
    EMPLOYEES,
    'EMPLOYEE',
    ['Show my dashboard'],
  ),
  [AssistantActionId.EMPLOYEE_LEADS]: read('My leads', EMPLOYEES, 'EMPLOYEE', [
    'Show my leads',
    'Show interested leads',
  ]),
  [AssistantActionId.EMPLOYEE_FOLLOW_UPS]: read(
    'My follow-ups',
    EMPLOYEES,
    'EMPLOYEE',
    ["Show today's follow ups", 'Overdue follow ups'],
  ),
  [AssistantActionId.EMPLOYEE_VISITS]: read(
    'My visits',
    EMPLOYEES,
    'EMPLOYEE',
    ['Show my visits'],
  ),
  // ---- batch 7: platform reads, same audiences as the admin routes (ADMIN session)
  [AssistantActionId.ADMIN_VERIFICATION_QUEUE]: read(
    'Verification queue (read only)',
    [Role.PLATFORM_ADMIN, Role.CO_FOUNDER],
    'PLATFORM',
    ['Show pending verification'],
  ),
  [AssistantActionId.ADMIN_CRM_OVERVIEW]: read(
    'Field sales team overview',
    [Role.PLATFORM_ADMIN, Role.CO_FOUNDER, Role.HR_ADMIN, Role.SALES_ADMIN],
    'PLATFORM',
    ['CRM overview'],
  ),
  // ---- batch 8: a field employee records their own work
  [AssistantActionId.EMPLOYEE_LOG_VISIT]: write(
    'Log a visit to one of my leads',
    EMPLOYEES,
    'EMPLOYEE',
    ['Log a visit to Sharma Salon, interested'],
  ),
  [AssistantActionId.EMPLOYEE_CLOSE_FOLLOW_UP]: write(
    'Mark my follow-up done',
    EMPLOYEES,
    'EMPLOYEE',
    ['Sharma Salon follow up done: demo tomorrow'],
  ),
  // ---- batch 9
  [AssistantActionId.EMPLOYEE_SCHEDULE_FOLLOW_UP]: write(
    'Schedule a follow-up on my lead',
    EMPLOYEES,
    'EMPLOYEE',
    ['Schedule Sharma Salon follow up tomorrow 4 pm'],
  ),
  [AssistantActionId.REVIEW_EDIT]: write(
    'Change my review',
    CUSTOMERS,
    'SELF',
    ['Change Haircut review to 4 star'],
  ),
  [AssistantActionId.ADMIN_SHOP_ACTIVITY]: read(
    'Shop activity (counts only)',
    [
      Role.PLATFORM_ADMIN,
      Role.CO_FOUNDER,
      Role.HR_ADMIN,
      Role.SALES_ADMIN,
      Role.PLATFORM_VIEWER,
    ],
    'PLATFORM',
    ['Which shops are busy today', 'Shop activity this week'],
  ),
  // ---- batch 11: platform analytics, figures only; roles are the admin routes' own constants
  [AssistantActionId.ADMIN_CUSTOMER_ANALYTICS]: read(
    'Customer analytics (figures only)',
    [...ADMIN_PERMISSION_ROLES.viewCustomerAnalytics],
    'PLATFORM',
    ['How many new customers this month'],
  ),
  [AssistantActionId.ADMIN_STAFF_ANALYTICS]: read(
    'Staff analytics (figures only)',
    [...ADMIN_PERMISSION_ROLES.viewStaffAnalytics],
    'PLATFORM',
    ['How many staff are working today'],
  ),
  // ---- batch 12: a barber's own day, cancellation figures, customer credits (reads)
  [AssistantActionId.STAFF_MY_WORK]: read(
    'My work today',
    SHOP_TEAM,
    'STAFF_OR_ADMIN',
    ['Show my work today'],
  ),
  [AssistantActionId.CANCELLATION_ANALYTICS]: read(
    'Cancellation figures',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['Cancellations this month', 'Cancellations this week'],
  ),
  [AssistantActionId.MY_CREDITS]: read(
    'My FastQue credits',
    CUSTOMERS,
    'SELF',
    ['How many credits do I have'],
  ),
  // ---- batch 13: booking sources (read), automatic staff assignment (view + reversible switch)
  [AssistantActionId.BOOKING_SOURCES]: read(
    'Where bookings come from',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['Where did bookings come from this month', 'Show booking sources'],
  ),
  [AssistantActionId.AUTO_ASSIGN_VIEW]: read(
    'Automatic staff assignment status',
    SHOP_TEAM,
    'STAFF_OR_ADMIN',
    ['Is auto assign on'],
  ),
  [AssistantActionId.AUTO_ASSIGN_SET]: write(
    'Switch automatic staff assignment on or off',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['Turn off auto assign', 'Turn on auto assign'],
  ),
  // ---- batch 14: a barber takes the next customer; share link and tracked links (reads)
  [AssistantActionId.STAFF_TAKE_NEXT]: write(
    'Take the next arrived customer',
    SHOP_TEAM,
    'STAFF_OR_ADMIN',
    ['I will take the next customer'],
  ),
  [AssistantActionId.SHARE_LINKS]: read(
    "My shop's booking link",
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['Show my shop link'],
  ),
  [AssistantActionId.TRACKED_LINKS]: read(
    'Tracked booking links',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['Show tracking links'],
  ),
  // ---- issue #368: conversation basics. None of these changes data.
  [AssistantActionId.HELP]: read('What I can do', EVERYONE, 'ANY_SIGNED_IN', [
    'What can you do?',
  ]),
  [AssistantActionId.NAVIGATE]: read(
    'Open a page',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['Open bookings', 'Open services page', 'Open live queue'],
  ),
  [AssistantActionId.BOOKINGS_REPORT]: read(
    'Bookings for a period',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['Show bookings this week', 'Bookings in the last 7 days', 'Last month cancelled bookings'],
  ),
  [AssistantActionId.QUEUE_HISTORY]: read(
    'Queue activity for a period',
    SHOP_MANAGERS,
    'OWNER_OR_ADMIN',
    ['How many customers joined the queue this month', 'Queue last week'],
  ),
  [AssistantActionId.ADMIN_NAVIGATE]: read(
    'Open an admin page',
    [
      Role.PLATFORM_ADMIN,
      Role.CO_FOUNDER,
      Role.HR_ADMIN,
      Role.SALES_ADMIN,
      Role.PLATFORM_VIEWER,
    ],
    'PLATFORM',
    ['Open live queue monitoring', 'Open all bookings', 'Open onboarding page'],
  ),
  // Going back changes nothing and the client only returns along pages the assistant itself opened,
  // so it is available on every screen where "X kholo" is (shop managers and the admin screens).
  [AssistantActionId.NAVIGATE_BACK]: read(
    'Go back',
    [
      ...SHOP_MANAGERS,
      Role.HR_ADMIN,
      Role.SALES_ADMIN,
      Role.PLATFORM_VIEWER,
    ],
    'ANY_SIGNED_IN',
    ['Go back'],
  ),
};
