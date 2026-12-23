import { HOME_VERIFICATION_LABEL } from './home-services';
import { homeHindi, homeHindiNote } from './home-services-hindi';

describe('homeHindi', () => {
  it.each([
    ['Save', 'सहेजें'],
    ['45 min', '45 मिनट'],
    ['Up to ₹500 ✕', '₹500 तक ✕'],
    ['✓ Hygiene checklist (before)', '✓ साफ़-सफ़ाई की सूची (सेवा से पहले)'],
    ['₹200 · 12 completed · Online now', '₹200 · 12 सेवा पूरी · अभी ऑनलाइन'],
    [' · about 10 min late', ' · लगभग 10 मिनट की देरी'],
    ["Products – Men's haircut", 'उत्पाद – पुरुष हेयरकट'],
    ['No one is available for this: Already booked; Outside working hours.', 'इसके लिए कोई उपलब्ध नहीं है: पहले से बुक हैं; काम के समय से बाहर।'],
    ['Serves: Within 8 km (straight line) of their base, 201301', 'सेवा का इलाका: उनकी जगह से 8 किमी तक (सीधी दूरी), 201301'],
    ['Your mobile check is now under review.', 'आपकी जाँच (मोबाइल नंबर) की नई स्थिति: जाँच में।'],
    ["Men's haircut, Beard trimming in Sector 18. Please respond before it expires.", 'पुरुष हेयरकट, दाढ़ी ट्रिम, जगह: Sector 18। कृपया समय खत्म होने से पहले जवाब दें।'],
    ['Your profile is rejected. Photo is not clear.\nSend it again', 'आपकी प्रोफ़ाइल की स्थिति: नामंज़ूर। Photo is not clear.\nSend it again'],
    ['Salon Professional – Associated with Handsome', 'सैलून प्रोफेशनल – Handsome से जुड़े'],
  ])('%s', (en, hi) => {
    expect(homeHindi(en)).toBe(hi);
    expect(homeHindi(hi)).toBe(hi);
  });

  it('keeps names, unknown sentences and what people typed', () => {
    expect(homeHindi('Ravi Kumar')).toBe('Ravi Kumar');
    expect(homeHindi('A sentence nobody translated yet.')).toBe('A sentence nobody translated yet.');
    expect(homeHindi('Response: Thank you')).toBe('जवाब: Thank you');
    expect(homeHindiNote('next time please')).toBe('next time please');
    expect(homeHindiNote('New time accepted')).toBe('नया समय स्वीकार हुआ');
  });

  it('keeps amounts that look like replacement marks', () => {
    expect(homeHindi('Due: $& $1')).toBe('बाकी: $& $1');
  });

  it('has Hindi for every verification badge', () => {
    for (const label of Object.values(HOME_VERIFICATION_LABEL)) expect(homeHindi(label)).toMatch(/[\u0900-\u097f]/);
  });
});
