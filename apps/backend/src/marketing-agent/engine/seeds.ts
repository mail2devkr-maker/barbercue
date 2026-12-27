import type {
  LeadNeed,
  MktCta,
  MktEmotion,
  MktFormat,
  MktLanguage,
  MktPersona,
  MktPillar,
} from '@barbercue/shared';
import { SCRIPTS } from './scripts';

export interface IdeaSeed {
  title: string;
  concept: string;
  hook: string;
  persona: MktPersona;
  pillar: MktPillar;
  format: MktFormat;
  emotion: MktEmotion;
  need: LeadNeed | null;
  language: MktLanguage;
  cta: MktCta;
  series: string | null;
}
/** title | concept | hook | persona | pillar | format | emotion | need or - | language | call to action | series or - */
const ROWS = `
The chair by the window|An old customer always asks for the chair by the window. When he stops coming, the barber keeps it free for a week, then finds his number.|Yeh kursi kisi ki hai.|FAMILY_SALON|OWNER_STORY|MICROFILM|NOSTALGIA|RETENTION|hinglish|WHATSAPP|salon-ki-kahani
First salary, first haircut|A boy who got his school haircuts on credit returns with his first salary and pays for ten years at once.|Uncle, purana hisaab dena hai.|ROADSIDE_BARBER|OWNER_STORY|SHORT_STORY|BELONGING|-|hinglish|FOLLOW|salon-ki-kahani
The apprentice's mirror|An apprentice is allowed to cut hair for the first time. The customer is his own teacher.|आज ग्राहक मैं हूँ, उस्ताद ने कहा।|MENS_SALON|OWNER_STORY|MICROFILM|PRIDE|-|hi|FOLLOW|salon-ki-kahani
Two shops, one wall|Two rival barbers share a wall and a tea seller. When one falls ill, the other opens both shutters.|Dushman ne meri dukaan kholi.|ROADSIDE_BARBER|OWNER_STORY|TWIST|BELONGING|-|hinglish|FOLLOW|salon-ki-kahani
Mother's scissors|A daughter reopens her mother's parlour with the same scissors and a new sign.|माँ की कैंची, मेरी दुकान।|PARLOUR|OWNER_STORY|SHORT_STORY|PRIDE|NEW_SALON|hi|WHATSAPP|salon-ki-kahani
The school play|An owner promises to see her son's play at five. The film counts down with the bookings.|Paanch baje. Bas aaj, please.|PARLOUR|OWNER_STORY|SUSPENSE|HOPE|BOOKING|hinglish|WHATSAPP|salon-ki-kahani
Umbrella day|It rains, the shop is empty, and the barber teaches the tea boy to shave a balloon.|Baarish. Khaali dukaan. Ek gubbara.|ROADSIDE_BARBER|OWNER_STORY|SHORT_STORY|CALM|-|hinglish|FOLLOW|salon-ki-kahani
The night bus|An owner sleeps on the bus between two branches and dreams that all her salons are in one room.|She slept between her two salons, on the bus.|MULTI_BRANCH|OWNER_STORY|VISUAL_METAPHOR|CALM|BRANCHES|en|DEMO|salon-ki-kahani
Papa learns to swipe|Rohan teaches Papa to swipe. Papa calls the next customer by accident, and it is his own brother.|Papa ne pehli baar swipe kiya.|LOW_DIGITAL|OWNER_STORY|SERIES|HUMOUR|WAITING|hinglish|WHATSAPP|papa-ka-salon
Papa's one rule|Papa accepts the phone queue under one condition: old people never wait. Rohan makes a chair with a name on it.|Papa ki ek hi shart thi.|FAMILY_SALON|OWNER_STORY|SERIES|BELONGING|WAITING|hinglish|WHATSAPP|papa-ka-salon
Rohan's first shave|Rohan always avoided the razor. Today Papa hands it to him in front of Chacha.|पापा ने उस्तरा मेरे हाथ में रखा।|FAMILY_SALON|OWNER_STORY|SERIES|PRIDE|-|hi|FOLLOW|papa-ka-salon
The photograph on the wall|The faded opening-day photo has one stranger in it. It is the first customer, and he walks in.|Is photo mein yeh kaun hai?|FAMILY_SALON|OWNER_STORY|SUSPENSE|NOSTALGIA|-|hinglish|FOLLOW|papa-ka-salon
Salt in the tea|After closing, father and son count money and find an old mistake made out of kindness.|Hisaab galat tha. Jaan boojhkar.|FAMILY_SALON|OWNER_STORY|TWIST|BELONGING|BILLING|hinglish|WHATSAPP|papa-ka-salon
The wedding morning|A barber does the groom's hair at five in the morning and is back in his shop at eight.|Subah paanch baje, doolha aur main.|MENS_SALON|OWNER_STORY|DAY_IN_LIFE|PRIDE|BOOKING|hinglish|WHATSAPP|salon-ki-kahani
Her own signboard|She painted other people's signboards by day until she could paint her own.|आख़िरी बोर्ड मेरा अपना था।|NEW_OWNER|ASPIRATION|SHORT_STORY|AMBITION|NEW_SALON|hi|WHATSAPP|salon-ki-kahani
Eight years in one box|A young barber opens the tin box with eight years of tips and counts out the rent.|Aath saal ek dabbe mein the.|NEW_OWNER|ASPIRATION|MICROFILM|AMBITION|NEW_SALON|hinglish|WHATSAPP|salon-ki-kahani
From one chair to three|The same corner of the shop is filmed over the years. Each new chair has a small story.|One chair. Then a question. Then three.|MEDIUM|ASPIRATION|BEFORE_AFTER|HOPE|STAFF|en|DEMO|salon-ki-kahani
She hired her neighbour|A home parlour owner trains the woman next door and gets her first employee.|मेरी पहली स्टाफ़ मेरी पड़ोसन थी।|PARLOUR|ASPIRATION|SHORT_STORY|BELONGING|STAFF|hi|WHATSAPP|salon-ki-kahani
The bank said no|A loan is refused. The owner starts with a second-hand chair and a borrowed mirror.|Bank ne mana kiya. Sheeshe ne nahi.|NEW_OWNER|ASPIRATION|SHORT_STORY|HOPE|-|hinglish|FOLLOW|salon-ki-kahani
A salon at the station|Morning trains decide the rush. An owner learns the timetable better than the station master.|5:40 ki train, 5:50 ki bheed.|MENS_SALON|ASPIRATION|DAY_IN_LIFE|CURIOSITY|WAITING|hinglish|WHATSAPP|salon-ki-kahani
Second generation, second branch|A son opens the second branch with his father's photo and different opening hours.|Same name. Different street. Same father.|MULTI_BRANCH|ASPIRATION|MINI_DOC|AMBITION|BRANCHES|en|DEMO|salon-ki-kahani
The quiet room|A spa owner builds the one room her city does not have: a quiet one.|Her whole business plan was silence.|SPA|ASPIRATION|VISUAL_METAPHOR|CALM|BOOKING|en|DEMO|salon-ki-kahani
What one empty chair costs|Work out the rent of a chair per hour, on screen, with the viewer's own numbers.|आपकी एक कुर्सी का एक घंटा कितने का है?|MEDIUM|EDUCATION|LESSON|CURIOSITY|-|hi|FOLLOW|barber-business-school
The five-minute goodbye|The last five minutes of a visit decide the next one: mirror, one tip, next date.|Agli visit aaj hi tay hoti hai.|MENS_SALON|EDUCATION|LESSON|CURIOSITY|RETENTION|hinglish|FOLLOW|barber-business-school
Count people, not money|For one week write down how many people came each hour. The pattern will surprise you.|Ek hafta paise mat giniye.|ROADSIDE_BARBER|EDUCATION|LESSON|CURIOSITY|-|hinglish|FOLLOW|barber-business-school
Teach before you scold|How to correct an employee without losing them, shown twice.|डाँटने से पहले सिखाइए।|UNISEX|EDUCATION|BEFORE_AFTER|BELONGING|STAFF|hi|FOLLOW|barber-business-school
Your light is your salesman|The same haircut under two lights. One sells itself.|Baal wahi. Sirf bulb badla.|NEW_OWNER|EDUCATION|BEFORE_AFTER|SURPRISE|-|hinglish|FOLLOW|barber-business-school
Say no nicely|Three polite sentences for the customer who wants it now, during someone else's turn.|"Abhi nahi" kehne ke teen achhe tareeke.|PARLOUR|EDUCATION|LESSON|HUMOUR|BOOKING|hinglish|FOLLOW|barber-business-school
The Monday meeting|Seven minutes with the team, three questions, no phone.|सात मिनट की मीटिंग, पूरा हफ़्ता आसान।|MEDIUM|EDUCATION|LESSON|CALM|STAFF|hi|FOLLOW|barber-business-school
Buy less, know more|Why half-used bottles are money standing on a shelf, and how to count them in ten minutes.|Shelf par paisa sookh raha hai.|PARLOUR|EDUCATION|LESSON|SURPRISE|STOCK|hinglish|FOLLOW|barber-business-school
Ask one question at the chair|"What did you not like last time?" and how to listen to the answer.|एक सवाल जो सब पूछने से डरते हैं।|FAMILY_SALON|EDUCATION|LESSON|CURIOSITY|RETENTION|hi|FOLLOW|barber-business-school
The two-line reply|How to answer an angry review in two lines and win the readers.|Gusse wala review. Do line ka jawab.|PREMIUM|EDUCATION|LESSON|CALM|CUSTOMERS|hinglish|FOLLOW|barber-business-school
Four walls, four jobs|Entrance, waiting, chair, counter: what each wall should tell a customer.|Every wall in your salon is talking.|PREMIUM|EDUCATION|EXPLAINER|CURIOSITY|-|en|FOLLOW|barber-business-school
Keep the regular's story|A small notebook habit: one personal fact per customer.|Bete ka exam kaisa gaya?|FAMILY_SALON|EDUCATION|LESSON|BELONGING|RETENTION|hinglish|FOLLOW|barber-business-school
First week plan for a new shop|Seven days, seven small jobs, from the signboard to the first ten neighbours.|नई दुकान? पहले सात दिन ये कीजिए।|NEW_OWNER|EDUCATION|LESSON|HOPE|NEW_SALON|hi|WHATSAPP|barber-business-school
When to raise your price|Signs that your price is too low, and how to tell regulars with respect.|Daam badhaane se darr lagta hai?|MENS_SALON|EDUCATION|LESSON|CURIOSITY|-|hinglish|FOLLOW|barber-business-school
Myth: a crowd means success|A full bench looks good from outside. Inside, three people are leaving.|भीड़ मतलब कमाई? रुकिए।|MENS_SALON|EDUCATION|MYTH|SURPRISE|WAITING|hi|WHATSAPP|salon-business-myths
Myth: my customers do not use phones|Grandfather in the queue shows the barber a video call with his grandson in another city.|"Mere customer phone nahi chalate."|LOW_DIGITAL|EDUCATION|MYTH|HUMOUR|WAITING|hinglish|WHATSAPP|salon-business-myths
Myth: discounts bring regulars|Two customers: one came for the discount, one for the conversation. Who returns?|Discount wala gaya. Baaton wala aaya.|PARLOUR|EDUCATION|MYTH|CURIOSITY|RETENTION|hinglish|FOLLOW|salon-business-myths
Myth: women do not start barber shops|She holds the razor, he holds his breath. A minute later he books again.|"Aap shave karengi?"|NEW_OWNER|EDUCATION|MYTH|PRIDE|-|hinglish|FOLLOW|salon-business-myths
Myth: the owner must do everything|She writes down everything she does in one day. The list is longer than her arm.|मालिक मतलब सब कुछ ख़ुद?|MEDIUM|EDUCATION|MYTH|HUMOUR|STAFF|hi|WHATSAPP|salon-business-myths
Myth: changing software takes months|An owner moves one thing on the first evening: tomorrow's bookings.|You do not have to move everything on day one.|SWITCHER|EDUCATION|MYTH|RELIEF|SOFTWARE|en|DEMO|salon-business-myths
The man who only wants a look|He sits down "only to look in the mirror" and leaves with a shave, a story and half a samosa.|"Main bas sheesha dekhne aaya hoon."|ROADSIDE_BARBER|HUMOUR|SKETCH|HUMOUR|-|hinglish|FOLLOW|salon-owner-problems
Same as last time|"Same as last time" says a customer who was last here three years ago.|"पिछली बार जैसा।" पिछली बार कब?|FAMILY_SALON|HUMOUR|SKETCH|HUMOUR|-|hi|FOLLOW|salon-owner-problems
The hero photo|A customer brings a film star's photo. The barber brings the truth, gently.|Photo hero ki. Baal hamare.|MENS_SALON|HUMOUR|SKETCH|HUMOUR|-|hinglish|FOLLOW|salon-owner-problems
Five minutes away|"I am five minutes away", says a man who is still in the shower.|"Bas paanch minute mein pahuncha!"|PARLOUR|HUMOUR|TWIST|HUMOUR|BOOKING|hinglish|WHATSAPP|salon-owner-problems
The whole family's turn|One man holds the place for his son, his brother, his uncle and a neighbour.|लाइन में एक आदमी। बारी पाँच की।|FAMILY_SALON|HUMOUR|SKETCH|HUMOUR|WAITING|hi|WHATSAPP|salon-owner-problems
The remote-control war|The shop TV has one remote and six customers with six channels.|Remote kiske paas hai?|ROADSIDE_BARBER|HUMOUR|SKETCH|HUMOUR|WAITING|hinglish|WHATSAPP|salon-owner-problems
News at the barber's|The barber's chair knows the election, the weather and who got married, before the newspaper.|Akhbaar baad mein. Pehle barber.|FAMILY_SALON|HUMOUR|SKETCH|BELONGING|-|hinglish|FOLLOW|salon-owner-problems
Just a trim|"Just a trim" has eleven meanings. The hairdresser shows all of them with her hands.|"थोड़ा सा ही काटना।"|PARLOUR|HUMOUR|EXPLAINER|HUMOUR|-|hi|FOLLOW|salon-owner-problems
The employee and the broom|Whenever the owner looks, he is sweeping the same tile.|Yeh tile kab saaf hogi?|UNISEX|HUMOUR|SKETCH|HUMOUR|STAFF|hinglish|WHATSAPP|salon-owner-problems
The bottle with no name|Six white bottles without a label, one confident employee.|Isme shampoo hai. Shayad.|UNISEX|HUMOUR|SUSPENSE|SURPRISE|STOCK|hinglish|WHATSAPP|salon-owner-problems
Meena's three phones|One for clients, one for family, one nobody can explain. All ring together.|तीनों फ़ोन एक साथ बजे।|PARLOUR|HUMOUR|SKETCH|HUMOUR|BOOKING|hi|WHATSAPP|salon-owner-problems
Chacha gives advice|Sharma Chacha has never owned a shop and knows exactly how to run this one.|"Main hota na, to..."|ROADSIDE_BARBER|HUMOUR|SERIES|HUMOUR|-|hinglish|FOLLOW|papa-ka-salon
The secret of the good chair|Everybody waits for one chair although three are free. The film finds out why.|Teen kursi khaali. Sab ek ke liye khade.|MENS_SALON|HUMOUR|SUSPENSE|CURIOSITY|STAFF|hinglish|WHATSAPP|salon-owner-problems
A day as the waiting bench|The story of a Sunday told by the wooden bench.|मैं इस दुकान की बेंच हूँ।|ROADSIDE_BARBER|HUMOUR|POV|HUMOUR|WAITING|hi|WHATSAPP|salon-owner-problems
A day as the scissors|The scissors complain about overtime and defend their owner in the end.|Main tees saal se is haath mein hoon.|FAMILY_SALON|OWNER_STORY|POV|PRIDE|-|hinglish|FOLLOW|salon-ki-kahani
The pen that lost its job|The pen on the counter reads the news: bookings now come online.|Main counter ki pen hoon. Aaj chhutti hai.|SWITCHER|PRODUCT|VISUAL_METAPHOR|HUMOUR|BOOKING|hinglish|DEMO|fastque-in-action
From call to calendar|One appointment, twice: a phone call with four questions, then an online booking.|Chaar sawaal. Ya ek booking.|PARLOUR|PRODUCT|BEFORE_AFTER|RELIEF|BOOKING|hinglish|DEMO|fastque-in-action
What your customer sees|The camera is the customer's phone from finding the shop to sitting down.|This is what your customer sees.|UNISEX|PRODUCT|WALKTHROUGH|CURIOSITY|CUSTOMERS|en|DEMO|fastque-in-action
Your counter code, step by step|Where to place the code so that nobody has to ask for it.|QR कहाँ लगाएँ? यहाँ नहीं।|ROADSIDE_BARBER|PRODUCT|WALKTHROUGH|CURIOSITY|CUSTOMERS|hi|DEMO|fastque-in-action
Next, please|How an owner calls the next customer without raising the voice.|Ab awaaz lagane ki zarurat nahi.|MENS_SALON|PRODUCT|WALKTHROUGH|CALM|WAITING|hinglish|DEMO|fastque-in-action
Closing time in one minute|From the last customer to the day's report, in real time, on the real screen.|The last customer left. Start the clock.|MEDIUM|PRODUCT|WALKTHROUGH|RELIEF|BILLING|en|DEMO|fastque-in-action
Whose booking is it?|Three employees, three lists, no discussion.|Yeh customer kiska hai?|UNISEX|PRODUCT|WALKTHROUGH|RELIEF|STAFF|hinglish|DEMO|fastque-in-action
Switching between two salons|Kavya looks at two of her salons during one traffic light.|One red light. Two salons.|MULTI_BRANCH|PRODUCT|WALKTHROUGH|CALM|BRANCHES|en|DEMO|fastque-in-action
A package for the regular|Meena sells five visits together and the client stops counting.|पाँच बार का एक साथ।|PARLOUR|PRODUCT|EXPLAINER|BELONGING|RETENTION|hi|DEMO|fastque-in-action
The shelf that answers|Before a big bridal day, Meena checks what is left of each product.|Dulhan kal. Stock aaj.|PREMIUM|PRODUCT|WALKTHROUGH|CALM|STOCK|hinglish|DEMO|fastque-in-action
Traditional and smart, one Sunday|Two shops, same street, same Sunday. Both barbers are good. Only one eats lunch.|Do dukaan. Ek ravivar.|MENS_SALON|PRODUCT|BEFORE_AFTER|CURIOSITY|WAITING|hinglish|WHATSAPP|smart-vs-traditional
Traditional and smart: the diary|A page torn out by the wind against a list that cannot fly away.|हवा आई। पन्ना गया।|PARLOUR|PRODUCT|BEFORE_AFTER|SURPRISE|BOOKING|hi|WHATSAPP|smart-vs-traditional
Traditional and smart: the holiday|Two owners close for a day. One of them relaxes.|Chhutti dono ne li. Aaram ek ne kiya.|MEDIUM|PRODUCT|BEFORE_AFTER|CALM|REMOTE|hinglish|WHATSAPP|smart-vs-traditional
Festival eve on fast forward|The evening before the festival in 25 seconds, ending with a barber who is home in time.|त्योहार की शाम, 25 सेकंड में।|MENS_SALON|SEASONAL|FESTIVAL|BELONGING|WAITING|hi|WHATSAPP|-
The bridal season map|How a parlour plans the season: trial, date, team, stock.|Shaadi ka season aa raha hai. Taiyaari?|PARLOUR|SEASONAL|LESSON|AMBITION|BOOKING|hinglish|WHATSAPP|barber-business-school
Exam-time haircuts|Every student comes in the same week. A gentle film about nerves and fringes.|Board exam se pehle, ek haircut.|FAMILY_SALON|SEASONAL|SHORT_STORY|BELONGING|WAITING|hinglish|WHATSAPP|salon-ki-kahani
Monsoon and the empty chair|Rain keeps people away. Who could you call today?|बारिश है। दुकान ख़ाली है। अब?|ROADSIDE_BARBER|SEASONAL|LESSON|HOPE|RETENTION|hi|WHATSAPP|barber-business-school
New year, old customers|On the first of January an owner writes ten names, not ten resolutions.|Naye saal mein das purane naam.|UNISEX|SEASONAL|SHORT_STORY|NOSTALGIA|RETENTION|hinglish|WHATSAPP|thirty-seconds-growth
Teacher's Day in the salon|Barbers name the person who taught them to hold scissors.|किसने पहली बार कैंची पकड़ाई?|FAMILY_SALON|SEASONAL|QUESTION|PRIDE|-|hi|FOLLOW|-
Greater Noida after office hours|The new towers empty at seven, and one small shop has to be ready.|Saat baje, poori society ek saath.|MENS_SALON|OWNER_STORY|DAY_IN_LIFE|AMBITION|WAITING|hinglish|WHATSAPP|salon-ki-kahani
Indore wakes up early|A shop that opens with the poha stalls and closes its first shift by ten.|Pehle poha. Phir dukaan.|ROADSIDE_BARBER|OWNER_STORY|DAY_IN_LIFE|PRIDE|BOOKING|hinglish|WHATSAPP|salon-ki-kahani
Patna, one ghat, one barber|A barber near the river knows every family by its festivals.|हर घर का त्योहार मुझे याद है।|FAMILY_SALON|OWNER_STORY|MINI_DOC|NOSTALGIA|-|hi|FOLLOW|salon-ki-kahani
Bhopal between two lakes|A parlour owner crosses the city for one bride and plans the day around the traffic.|Do jheel ke beech ek dulhan.|PARLOUR|OWNER_STORY|SHORT_STORY|HOPE|BOOKING|hinglish|WHATSAPP|salon-ki-kahani
Ghaziabad, platform two|A salon owner takes the same train as his customers and learns what they need.|Mere customer mere saath safar karte hain.|MENS_SALON|OWNER_STORY|SHORT_STORY|CURIOSITY|CUSTOMERS|hinglish|WHATSAPP|salon-ki-kahani
Bhubaneswar, the temple-town salon|A quiet family salon prepares for the week when the whole city has guests.|The week the whole city has guests.|FAMILY_SALON|OWNER_STORY|MINI_DOC|BELONGING|BOOKING|en|DEMO|salon-ki-kahani
Delhi winter, first customer|Six in the morning, fog, and one customer who is always there.|Kohra. Chhe baje. Wahi customer.|ROADSIDE_BARBER|OWNER_STORY|MICROFILM|BELONGING|-|hinglish|FOLLOW|salon-ki-kahani
Tip: the last mirror|Always show the back of the head. Slowly.|आज का टिप: आख़िरी आईना।|UNISEX|EDUCATION|POSTER|CURIOSITY|-|hi|FOLLOW|aaj-ka-salon-tip
Tip: one free hook|Hang the customer's bag where they can see it.|Bag kahan rakhte hain aapke customer?|PARLOUR|EDUCATION|POSTER|CURIOSITY|-|hinglish|FOLLOW|aaj-ka-salon-tip
Tip: phone on silent|Your phone on silent during a shave is a service.|शेव के समय फ़ोन शांत।|MENS_SALON|EDUCATION|POSTER|CALM|BOOKING|hi|FOLLOW|aaj-ka-salon-tip
Tip: write the date|Write the opening date on every bottle.|Bottle kab kholi thi?|PARLOUR|EDUCATION|POSTER|CURIOSITY|STOCK|hinglish|FOLLOW|aaj-ka-salon-tip
Tip: a glass of water|The cheapest welcome on a summer day.|गर्मी में पहला सवाल: पानी?|ROADSIDE_BARBER|EDUCATION|POSTER|BELONGING|-|hi|FOLLOW|aaj-ka-salon-tip
Tip: tell them the time|"Twenty minutes" is kinder than "a little while".|"Thodi der" kitni der hoti hai?|FAMILY_SALON|EDUCATION|POSTER|RELIEF|WAITING|hinglish|FOLLOW|aaj-ka-salon-tip
30 seconds: the empty Wednesday|Call three people today who were here last month.|Teen phone. Tees second ka idea.|MENS_SALON|EDUCATION|LESSON|HOPE|RETENTION|hinglish|FOLLOW|thirty-seconds-growth
30 seconds: the neighbour shops|Offer the chemist, the tailor and the tea seller a visit. They talk to everybody.|दवा वाला, दर्ज़ी, चाय वाला।|NEW_OWNER|EDUCATION|LESSON|CURIOSITY|CUSTOMERS|hi|WHATSAPP|thirty-seconds-growth
30 seconds: photos of your work|Three photos, same light, same wall. How to do it with any phone.|Teen photo. Ek deewar. Bas.|PARLOUR|EDUCATION|LESSON|CURIOSITY|CUSTOMERS|hinglish|FOLLOW|thirty-seconds-growth
30 seconds: the second visit|A first customer is luck. What makes the second visit?|पहली बार क़िस्मत। दूसरी बार?|NEW_OWNER|EDUCATION|LESSON|CURIOSITY|RETENTION|hi|WHATSAPP|thirty-seconds-growth
If time were visible|Every waiting person carries an hourglass. In the last shot, the shop has none.|What if you could see the waiting?|LUXURY|PRODUCT|VISUAL_METAPHOR|CALM|WAITING|en|DEMO|-
The orchestra|A luxury salon on a busy evening is conducted like an orchestra. The score is the booking list.|Eight stylists. One score.|LUXURY|PRODUCT|VISUAL_METAPHOR|PRIDE|BOOKING|en|DEMO|-
The therapist's silence|In a spa nobody should hear a phone. A film without a single spoken word until the end.|Listen. Exactly.|SPA|PRODUCT|VISUAL_METAPHOR|CALM|BOOKING|en|DEMO|-
Every branch, one handshake|A franchise owner visits five shops and gets the same greeting in each.|Five shops. The same first ten seconds.|FRANCHISE|ASPIRATION|CASE|PRIDE|STAFF|en|DEMO|-
What would you do with one free hour?|Owners would sleep, cook, call their mother. A question film with drawn answers.|Ek ghanta khaali mile to?|MEDIUM|OWNER_STORY|QUESTION|HOPE|-|hinglish|FOLLOW|-
The numbers on my phone|A young owner explains one number he looks at every morning, and why not ten.|I look at one number every morning.|DIGITAL|EDUCATION|LESSON|CURIOSITY|BILLING|en|DEMO|barber-business-school
Two languages, one shop|Customers speak four languages. The barber answers all of them with the same smile.|Is dukaan mein chaar bhasha chalti hain.|UNISEX|OWNER_STORY|CONVERSATION|BELONGING|-|hinglish|FOLLOW|salon-ki-kahani
`;
const rows: IdeaSeed[] = ROWS.trim()
  .split('\n')
  .map((r) => {
    const [
      title,
      concept,
      hook,
      persona,
      pillar,
      format,
      emotion,
      need,
      language,
      cta,
      series,
    ] = r.split('|').map((x) => x.trim());
    return {
      title,
      concept,
      hook,
      persona,
      pillar,
      format,
      emotion,
      need: need === '-' ? null : need,
      language,
      cta,
      series: series === '-' ? null : series,
    } as IdeaSeed;
  });
/** The ten written scripts first, then the open concepts. */
export const IDEA_SEEDS: IdeaSeed[] = [
  ...SCRIPTS.map((s) => ({
    title: s.title,
    concept: `${s.objective} ${s.scenes
      .map((x) => x.direction)
      .filter(Boolean)
      .join(' ')}`.slice(0, 1200),
    hook: s.hook,
    persona: s.persona,
    pillar: s.pillar,
    format: s.format,
    emotion: s.emotion,
    need: s.need,
    language: s.language,
    cta: s.cta.kind,
    series: s.series,
  })),
  ...rows,
];
