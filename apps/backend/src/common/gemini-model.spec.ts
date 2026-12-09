import {
  GEMINI_IMAGE_MODEL_DEFAULT,
  GEMINI_TEXT_MODEL_DEFAULT,
  geminiImageModel,
  geminiTextModel,
} from './gemini-model';

describe('gemini model selection', () => {
  it('never defaults to the retired gemini-2.5-flash text model', () => {
    expect(geminiTextModel({})).toBe(GEMINI_TEXT_MODEL_DEFAULT);
    expect(GEMINI_TEXT_MODEL_DEFAULT).not.toBe('gemini-2.5-flash');
  });
  it('lets Railway variables override both models', () => {
    expect(geminiTextModel({ GEMINI_TEXT_MODEL: ' gemini-3.6-flash ' })).toBe('gemini-3.6-flash');
    expect(geminiImageModel({})).toBe(GEMINI_IMAGE_MODEL_DEFAULT);
    expect(geminiImageModel({ GEMINI_IMAGE_MODEL: 'gemini-3.1-flash-image' })).toBe('gemini-3.1-flash-image');
    expect(geminiTextModel({ GEMINI_TEXT_MODEL: '  ' })).toBe(GEMINI_TEXT_MODEL_DEFAULT);
  });
});
