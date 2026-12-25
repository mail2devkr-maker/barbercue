import type { ImageSourcePropType } from 'react-native';

/** One service in the slideshow at the top of home. The name itself comes from `wishText`, as everywhere. */
export interface Slide {
  id: string;
  photo: ImageSourcePropType;
  /** What Explore opens with: one of the popular services, or a service by its name. */
  wish: { popular: string } | { text: string };
  line: readonly [english: string, hindi: string];
}

/** Only services that salons on FastQue really offer; every slide opens the salons that have it. */
export const SLIDES: readonly Slide[] = [
  { id: 'haircut', photo: require('../assets/time/services/haircut.jpg'), wish: { popular: 'haircut' }, line: ['A fresh new look', 'एक नया लुक'] },
  { id: 'facial', photo: require('../assets/time/services/facial.jpg'), wish: { popular: 'facial' }, line: ['Clean, glowing skin', 'साफ़ और चमकती स्किन'] },
  { id: 'beard', photo: require('../assets/time/services/beard.jpg'), wish: { popular: 'beard-styling' }, line: ['Sharp and well shaped', 'सही शेप, साफ़ लुक'] },
  { id: 'colour', photo: require('../assets/time/services/colour.jpg'), wish: { popular: 'hair-color' }, line: ['Find your shade', 'अपना रंग चुनें'] },
  { id: 'massage', photo: require('../assets/time/services/massage.jpg'), wish: { popular: 'massage' }, line: ['Let the day go', 'थकान दूर करें'] },
  { id: 'bridal', photo: require('../assets/time/services/bridal.jpg'), wish: { text: 'bridal' }, line: ['Ready for your big day', 'आपके खास दिन के लिए'] },
  { id: 'spa', photo: require('../assets/time/services/spa.jpg'), wish: { popular: 'hair-spa' }, line: ['Soft, shiny hair', 'मुलायम और चमकदार बाल'] },
  { id: 'manicure', photo: require('../assets/time/services/manicure.jpg'), wish: { text: 'manicure' }, line: ['Neat, beautiful hands', 'साफ़ और सुंदर हाथ'] },
];

/** Explore, showing the nearby salons with this service. */
export const slideHref = ({ wish }: Slide): string => `/search?${'popular' in wish ? `popularService=${wish.popular}` : `service=${encodeURIComponent(wish.text)}`}&when=now`;
