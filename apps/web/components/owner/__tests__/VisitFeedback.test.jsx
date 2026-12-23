import React, { act } from 'react';
import TestRenderer from 'react-test-renderer';
import { VisitFeedback } from '../VisitFeedback';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

async function render(props) {
  let tree;
  await act(async () => { tree = TestRenderer.create(<VisitFeedback {...props} />); });
  return tree;
}

describe('VisitFeedback', () => {
  it('asks on WhatsApp with this visit\'s own link while the visit is not rated', async () => {
    const link = 'https://fastque.com/feedback/q1#token';
    const tree = await render({ feedback: { rating: null, comment: null, link }, phone: '9000000001', customerName: 'Asha' });
    const { href } = tree.root.findByType('a').props;
    expect(href).toContain('9000000001');
    expect(decodeURIComponent(href)).toContain(link);
  });

  it('shows the rating and comment, and no longer asks', async () => {
    const tree = await render({ feedback: { rating: 4, comment: 'Good', link: null } });
    expect(tree.root.findAllByType('a')).toHaveLength(0);
    expect(tree.root.findByProps({ role: 'img' }).props['aria-label']).toBe('Rated 4 out of 5');
    expect(JSON.stringify(tree.toJSON())).toContain('Good');
  });

  it('shows nothing for a visit that is not completed', async () => {
    expect((await render({ feedback: undefined })).toJSON()).toBeNull();
  });
});
