// Reads the WhatsApp test settings and asks Meta whether they fit together. Sends no message and never
// prints a secret. "--subscribe" also connects the WhatsApp account to the app, so that messages arrive.
const e = (k) => (process.env[k] || '').trim();
const say = (ok, t) => console.log(`${ok ? 'OK ' : 'NO '} ${t}`);
const NEED = ['SALES_WA_PHONE_NUMBER_ID', 'SALES_WA_WABA_ID', 'SALES_WA_TOKEN', 'SALES_WA_APP_SECRET', 'SALES_WA_VERIFY_TOKEN', 'SALES_TEST_PHONES', 'CONTACT_LEDGER_HASH_KEY', 'CONCIERGE_META_GRAPH_VERSION'];
(async () => {
  const gone = NEED.filter((k) => !e(k));
  say(!gone.length, gone.length ? `Still empty: ${gone.join(', ')}` : 'Every setting is filled in');
  if (gone.length) return;
  const phones = e('SALES_TEST_PHONES').split(',').map((x) => x.replace(/\D/g, ''));
  say(phones.length <= 5 && phones.every((p) => /^91[6-9]\d{9}$/.test(p)), `${phones.length} test phones (Indian mobiles with 91, at most 5)`);
  say(/^[0-9a-f]{32}$/.test(e('SALES_WA_APP_SECRET')), 'The app secret has the usual form');
  const ask = async (path, method = 'GET') => {
    const r = await fetch(`https://graph.facebook.com/${e('CONCIERGE_META_GRAPH_VERSION')}/${path}`, { method, headers: { Authorization: `Bearer ${e('SALES_WA_TOKEN')}` }, signal: AbortSignal.timeout(15000) });
    const j = await r.json().catch(() => ({}));
    return r.ok ? j : { problem: `Meta says ${r.status}${j.error?.code ? `, code ${j.error.code}` : ''}${j.error?.code === 190 ? ': the token is wrong or has expired' : ''}` };
  };
  const list = await ask(`${e('SALES_WA_WABA_ID')}/phone_numbers?fields=id`);
  say(!list.problem, list.problem || 'Token and WhatsApp Business Account ID work together');
  if (list.problem) return;
  say((list.data || []).some((x) => x.id === e('SALES_WA_PHONE_NUMBER_ID')), 'The phone number ID belongs to this account');
  const path = `${e('SALES_WA_WABA_ID')}/subscribed_apps`;
  if (process.argv.includes('--subscribe')) {
    const r = await ask(path, 'POST');
    say(!r.problem, r.problem || 'The account now sends its messages to the app');
  } else {
    const r = await ask(path);
    say(!r.problem && (r.data || []).length > 0, r.problem || 'The account sends its messages to an app');
  }
})().catch(() => say(false, 'Meta could not be reached'));
