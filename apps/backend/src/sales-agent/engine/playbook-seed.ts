import {
  LEAD_NEEDS,
  type LeadNeed,
  type SalesPlaybook,
  type SalesSay,
} from '@barbercue/shared';
import { OBJECTION_SEEDS } from './objections';

const s = (en: string, hinglish: string, hi: string): SalesSay => ({
  en,
  hinglish,
  hi,
});

const BENEFITS: Partial<Record<LeadNeed, SalesSay>> = {
  WAITING: s(
    LEAD_NEEDS.WAITING.pitch,
    'Live Queue mein customer phone se line mein lagta hai aur apni baari dekhta hai, bahar khade rehne ki zarurat nahi.',
    'लाइव क्यू में ग्राहक फ़ोन से लाइन में लगता है और अपनी बारी देखता है, बाहर खड़े रहने की ज़रूरत नहीं।',
  ),
  BOOKING: s(
    LEAD_NEEDS.BOOKING.pitch,
    'Customer online service aur time chunkar book karta hai, aur saari booking ek hi list mein dikhti hai.',
    'ग्राहक ऑनलाइन सर्विस और समय चुनकर बुक करता है, और सारी बुकिंग एक ही सूची में दिखती है।',
  ),
  CUSTOMERS: s(
    LEAD_NEEDS.CUSTOMERS.pitch,
    'Salon ko apna FastQue page milta hai jo aas-paas ke customer dekh sakte hain, offers aur shop ke QR ke saath.',
    'सैलून को अपना FastQue पेज मिलता है जो आस-पास के ग्राहक देख सकते हैं, ऑफ़र और दुकान के QR के साथ।',
  ),
  RETENTION: s(
    LEAD_NEEDS.RETENTION.pitch,
    'Prepaid service packages aur invites se purane customer ko wapas bulana aasan hota hai.',
    'प्रीपेड सर्विस पैकेज और इनवाइट से पुराने ग्राहक को वापस बुलाना आसान होता है।',
  ),
  STAFF: s(
    LEAD_NEEDS.STAFF.pitch,
    'Staff, chairs aur timing ek jagah manage hote hain, aur har staff ki booking alag dikhti hai.',
    'स्टाफ़, कुर्सी और समय एक जगह संभलते हैं, और हर स्टाफ़ की बुकिंग अलग दिखती है।',
  ),
  STOCK: s(
    LEAD_NEEDS.STOCK.pitch,
    'Inventory mein products aur stock ka hisaab rehta hai.',
    'इन्वेंटरी में प्रोडक्ट और स्टॉक का हिसाब रहता है।',
  ),
  BILLING: s(
    LEAD_NEEDS.BILLING.pitch,
    'Invoice aur roz ki revenue report register ki jagah le lete hain.',
    'इनवॉइस और रोज़ की रेवेन्यू रिपोर्ट रजिस्टर की जगह ले लेते हैं।',
  ),
  REMOTE: s(
    LEAD_NEEDS.REMOTE.pitch,
    'Owner phone par booking, queue aur revenue dekh sakta hai, shop par hona zaroori nahi.',
    'मालिक फ़ोन पर बुकिंग, क्यू और रेवेन्यू देख सकता है, दुकान पर होना ज़रूरी नहीं।',
  ),
  BRANCHES: s(
    LEAD_NEEDS.BRANCHES.pitch,
    'Ek owner account mein kai salons rakh sakte hain aur unke beech switch kar sakte hain.',
    'एक मालिक खाते में कई सैलून रख सकते हैं और उनके बीच बदल सकते हैं।',
  ),
  SOFTWARE: s(
    LEAD_NEEDS.SOFTWARE.pitch,
    'FastQue mein booking, Live Queue, staff aur reports ek saath hain, Indian salons ke liye.',
    'FastQue में बुकिंग, लाइव क्यू, स्टाफ़ और रिपोर्ट एक साथ हैं, भारतीय सैलून के लिए।',
  ),
  NEW_SALON: s(
    LEAD_NEEDS.NEW_SALON.pitch,
    'Naya salon pehle din se apna page, online booking aur QR ke saath shuru kar sakta hai.',
    'नया सैलून पहले दिन से अपना पेज, ऑनलाइन बुकिंग और QR के साथ शुरू कर सकता है।',
  ),
};

/** Discovery question per kind of business. One question, about their day, not about FastQue. */
const SEGMENTS: SalesPlaybook['segments'] = {
  SMALL_BARBER: {
    focus: ['WAITING', 'CUSTOMERS', 'RETENTION', 'BOOKING'],
    opener: s(
      'When the shop is full, what do customers do: wait inside or go somewhere else?',
      'Jab shop full hoti hai to customer kya karte hain: baithkar wait karte hain ya chale jaate hain?',
      'जब दुकान भरी होती है तो ग्राहक क्या करते हैं: बैठकर इंतज़ार करते हैं या चले जाते हैं?',
    ),
  },
  PARLOUR: {
    focus: ['BOOKING', 'RETENTION', 'CUSTOMERS'],
    opener: s(
      'How do your customers fix a time with you today: phone, WhatsApp or directly?',
      'Aapki customers time kaise fix karti hain: phone, WhatsApp ya seedhe aakar?',
      'आपकी ग्राहक समय कैसे तय करती हैं: फ़ोन, WhatsApp या सीधे आकर?',
    ),
  },
  MEDIUM: {
    focus: ['BOOKING', 'STAFF', 'RETENTION', 'BILLING'],
    opener: s(
      'What takes more of your time today: appointments, staff or daily accounts?',
      'Aaj aapka zyada time kisme jaata hai: appointments, staff ya roz ka hisaab?',
      'आज आपका ज़्यादा समय किसमें जाता है: अपॉइंटमेंट, स्टाफ़ या रोज़ का हिसाब?',
    ),
  },
  PREMIUM: {
    focus: ['BOOKING', 'RETENTION', 'STOCK', 'STAFF'],
    opener: s(
      'What would you most like to improve for your clients: booking, waiting or bringing them back?',
      'Clients ke liye sabse pehle kya behtar karna chahenge: booking, waiting ya unka wapas aana?',
      'ग्राहकों के लिए सबसे पहले क्या बेहतर करना चाहेंगे: बुकिंग, इंतज़ार या उनका वापस आना?',
    ),
  },
  SPA: {
    focus: ['BOOKING', 'RETENTION', 'STAFF'],
    opener: s(
      'How do you match appointments with free therapists and rooms today?',
      'Appointments ko khaali therapist ke saath aap abhi kaise match karte hain?',
      'अपॉइंटमेंट को ख़ाली थेरेपिस्ट के साथ आप अभी कैसे मिलाते हैं?',
    ),
  },
  MULTI_BRANCH: {
    focus: ['BRANCHES', 'STAFF', 'BILLING', 'REMOTE'],
    opener: s(
      'How do you know today what is happening in each branch?',
      'Har branch mein kya chal raha hai, yeh aapko abhi kaise pata chalta hai?',
      'हर ब्रांच में क्या चल रहा है, यह आपको अभी कैसे पता चलता है?',
    ),
  },
};

const FAQS: SalesPlaybook['faqs'] = [
  {
    key: 'WHAT_IS',
    phrases: [
      'what is fastque',
      'what do you do',
      'fastque kya hai',
      'kya hai yeh',
      'kya karte ho',
      'kis baare mein',
      'फास्टक्यू क्या है',
      'यह क्या है',
      'क्या करते हो',
    ],
    answer: s(
      'FastQue is for salons: customers book online or join the shop queue from their phone, and you see everything in one list.',
      'FastQue salons ke liye hai: customer online book karta hai ya phone se shop ki queue mein lagta hai, aur aapko sab ek list mein dikhta hai.',
      'FastQue सैलून के लिए है: ग्राहक ऑनलाइन बुक करता है या फ़ोन से दुकान की क्यू में लगता है, और आपको सब एक सूची में दिखता है।',
    ),
    escalate: false,
  },
  {
    key: 'HOW_QUEUE',
    phrases: [
      'how does queue work',
      'how queue works',
      'queue kaise kaam',
      'qr kaise kaam',
      'line kaise',
      'क्यू कैसे',
      'लाइन कैसे',
    ],
    answer: s(
      'The customer scans the QR in your shop and joins. You see the list and call the next person; they see their turn on the phone.',
      'Customer shop ka QR scan karke queue mein lagta hai. Aapko list dikhti hai, aap agle ko bulate hain, aur use phone par baari dikhti hai.',
      'ग्राहक दुकान का QR स्कैन करके क्यू में लगता है। आपको सूची दिखती है, आप अगले को बुलाते हैं, और उसे फ़ोन पर बारी दिखती है।',
    ),
    escalate: false,
  },
  {
    key: 'HOW_BOOKING',
    phrases: [
      'how does booking work',
      'how booking works',
      'booking kaise hoti',
      'booking kaise hogi',
      'booking kaise aati',
      'customer book kaise',
      'बुकिंग कैसे',
    ],
    answer: s(
      'You list services, prices and hours. The customer picks a service and a free time, and the booking comes into your list.',
      'Aap services, rates aur timing daalte hain. Customer service aur khaali time chunta hai, aur booking aapki list mein aa jaati hai.',
      'आप सर्विस, रेट और समय डालते हैं। ग्राहक सर्विस और ख़ाली समय चुनता है, और बुकिंग आपकी सूची में आ जाती है।',
    ),
    escalate: false,
  },
  {
    key: 'WHAT_NEEDED',
    phrases: [
      'what do i need',
      'what is required',
      'kya chahiye hoga',
      'kya kya chahiye',
      'kaise shuru',
      'how to start',
      'how do i start',
      'क्या चाहिए',
      'कैसे शुरू',
    ],
    answer: s(
      'A smartphone, your service list with prices, your hours and staff names. You can register yourself or a person helps you.',
      'Ek smartphone, services aur rates ki list, timing aur staff ke naam. Aap khud register kar sakte hain ya hamara aadmi madad karega.',
      'एक स्मार्टफ़ोन, सर्विस और रेट की सूची, समय और स्टाफ़ के नाम। आप ख़ुद रजिस्टर कर सकते हैं या हमारा आदमी मदद करेगा।',
    ),
    escalate: false,
  },
  {
    key: 'QR_CODE',
    phrases: [
      'qr code milega',
      'what is qr',
      'qr kya hai',
      'qr code kya',
      'क्यूआर',
    ],
    answer: s(
      'Your shop gets its own QR code. A customer scans it with the phone camera to join your queue.',
      'Aapki shop ko apna QR code milta hai. Customer phone camera se scan karke queue mein lagta hai.',
      'आपकी दुकान को अपना QR कोड मिलता है। ग्राहक फ़ोन कैमरे से स्कैन करके क्यू में लगता है।',
    ),
    escalate: false,
  },
  {
    key: 'MULTI_STAFF',
    phrases: [
      'add my staff',
      'how many staff',
      'staff add kar',
      'staff ka alag',
      'स्टाफ जोड़',
    ],
    answer: s(
      'You can add your staff and chairs, and see the bookings of each person.',
      'Aap staff aur chairs add kar sakte hain, aur har ek ki booking alag dekh sakte hain.',
      'आप स्टाफ़ और कुर्सियाँ जोड़ सकते हैं, और हर एक की बुकिंग अलग देख सकते हैं।',
    ),
    escalate: false,
  },
  {
    key: 'HOW_MANY_SALONS',
    phrases: [
      'how many salons',
      'how many shops',
      'kitne salon',
      'kitni shop',
      'kaun use karta',
      'who uses',
      'कितने सैलून',
      'कौन इस्तेमाल',
    ],
    answer: s(
      'I do not want to give you a number I cannot prove. Our team can show you salons near you that use it.',
      'Main aisa number nahi bolunga jo sabit na kar sakun. Team aapko aas-paas ke salons dikha sakti hai.',
      'मैं ऐसी संख्या नहीं बोलूँगा जो साबित न कर सकूँ। टीम आपको आस-पास के सैलून दिखा सकती है।',
    ),
    escalate: true,
  },
  {
    key: 'OFFICE',
    phrases: [
      'where is your office',
      'office kahan',
      'company kahan ki',
      'ऑफिस कहाँ',
      'ऑफ़िस कहाँ',
    ],
    answer: s(
      'Our team will give you the office details. You can also find us on fastque.com.',
      'Office ki details team degi. fastque.com par bhi dekh sakte hain.',
      'ऑफ़िस की जानकारी टीम देगी। fastque.com पर भी देख सकते हैं।',
    ),
    escalate: true,
  },
  {
    key: 'AI_RECEPTIONIST',
    phrases: [
      'ai receptionist',
      'whatsapp bot',
      'auto reply',
      'automatic reply',
      'chatbot',
    ],
    answer: s(
      'I cannot say yes to that today. Our team will tell you honestly what is available for your salon now.',
      'Iske liye main aaj haan nahi bol sakta. Team saaf bata degi ki aapke salon ke liye abhi kya available hai.',
      'इसके लिए मैं आज हाँ नहीं बोल सकता। टीम साफ़ बता देगी कि आपके सैलून के लिए अभी क्या उपलब्ध है।',
    ),
    escalate: true,
  },
];

/** Version 1. Offers, assets, comparisons and testimonials start empty: only a person may add a real one. */
export const PLAYBOOK_SEED: SalesPlaybook = {
  company: s(
    'FastQue is booking and live-queue software for Indian salons.',
    'FastQue Indian salons ke liye booking aur live queue ka software hai.',
    'FastQue भारतीय सैलून के लिए बुकिंग और लाइव क्यू का सॉफ़्टवेयर है।',
  ),
  benefits: BENEFITS,
  segments: SEGMENTS,
  objections: OBJECTION_SEEDS,
  faqs: FAQS,
  offers: [],
  assets: [],
  competitors: [],
  testimonials: [],
  regions: [],
  notes: [
    'Never offer what FastQue does not have today: loyalty points, salary calculation, hiring.',
    'Prices come from the plan in the system, never from this playbook.',
  ],
};
