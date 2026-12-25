import { joinWhatsAppText, winBackWhatsAppText } from '../customer-invites';
import { Language } from '../enums';

const words = { customerName: 'Asha  Rao', shopName: 'Studio 360', url: 'https://fastque.com/in/hajipur/studio-360' };

describe('invitations a shop sends from its own WhatsApp', () => {
  it('greet by first name, name the shop and end with the link, in all three languages', () => {
    for (const text of [winBackWhatsAppText, joinWhatsAppText]) {
      for (const language of [Language.EN, Language.HI, Language.HINGLISH]) {
        const message = text(language, words);
        expect(message).toMatch(/Asha!/);
        expect(message).not.toContain('Rao');
        expect(message).toContain('Studio 360');
        expect(message.endsWith(`\n${words.url}`)).toBe(true);
        expect(/[ऀ-ॿ]/.test(message)).toBe(language === Language.HI);
      }
    }
  });

  it('work without a name, and are English when no language is known', () => {
    expect(winBackWhatsAppText(null, { ...words, customerName: ' ' })).toMatch(/^Hello! It has been a while/);
    expect(joinWhatsAppText(undefined, { ...words, customerName: null })).toMatch(/^Hello! You can now book/);
  });
});
