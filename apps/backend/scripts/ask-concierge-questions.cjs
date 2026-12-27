/**
 * Asks the real AI model the questions in test/fixtures/concierge-questions.json and prints every answer.
 * It costs money (about $0.001 a question), so it is never part of the automatic tests.
 * Build first (npx nest build), set the CONCIERGE_* values and a key, then in apps/backend:
 *   SALON_ID=... CUSTOMER_ID=... node scripts/ask-concierge-questions.cjs out.json [filter]
 * "ok" only means the answer holds the expected word and no forbidden one. Read the answers too.
 */
const fs=require('fs');const R=process.cwd();
if(!/\/\/[^/]*@?(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL||'')||!process.env.SALON_ID){console.error('Only for a local test database, with SALON_ID set.');process.exit(1);}
const {NestFactory}=require(R+'/node_modules/@nestjs/core/index.js'.replace('/node_modules','')in{}?'':require.resolve('@nestjs/core',{paths:[R]}));
(async()=>{
 const {AppModule}=require(R+'/dist/app.module.js');const {ConciergeConversationsService}=require(R+'/dist/concierge/concierge-conversations.service.js');
 const g=require(R+'/dist/concierge/concierge-guard.js');const o=g.checkReply;g.checkReply=(d,...x)=>{const k=o(d,...x);if(!k.ok)console.log('REFUSE '+k.reason+' :: '+d.replace(/\s+/g,' '));return k};
 const app=await NestFactory.createApplicationContext(AppModule,{logger:['error']});
 const chats=app.get(ConciergeConversationsService);const [salonId,user]=[process.env.SALON_ID,process.env.CUSTOMER_ID||null];
 let bank=JSON.parse(fs.readFileSync(process.env.BANK||R+'/test/fixtures/concierge-questions.json'));const only=process.argv[3];if(only)bank=bank.filter(q=>new RegExp(only).test(q[0]+' '+q[1]));
 const out=[];let i=0;const t0=Date.now();
 await Promise.all(Array.from({length:5},async()=>{while(i<bank.length){const n=i++;const [cat,q,want,never]=bank[n];try{
  const c=await chats.start({salonId},user);const t=Date.now();await chats.receive(c.conversationId,{externalId:'web:'+crypto.randomUUID(),text:q});
  const r=await chats.chat(c.conversationId,0);const m=r.messages.at(-1);
  const s=`${m.text} [${m.cards.map(x=>[x.title,...(x.lines||[])].join(' ')).join('; ')}] {${m.actions.map(x=>x.label).join(', ')}} ${r.state}`;
  out[n]={cat,q,ok:new RegExp(want).test(s)&&!(never&&new RegExp(never).test(s)),dunno:/not sure about that|पक्का जवाब नहीं|pakka jawab nahi/.test(s),s,ms:Date.now()-t,id:c.conversationId};}catch(e){out[n]={cat,q,ok:false,s:'ERR '+e.message,ms:0}}}}));
 for(const o of out)console.log(`${o.ok?'ok ':'BAD'} ${o.dunno?'DUNNO ':''}[${o.cat}] ${o.q}\n      ${o.s.replace(/\s+/g,' ').slice(0,+process.argv[4]||330)}`);
 console.log(`TOTAL ${out.length} ok ${out.filter(o=>o.ok).length} dunno ${out.filter(o=>o.dunno).length} avg ${Math.round(out.reduce((a,o)=>a+o.ms,0)/out.length)}ms took ${Math.round((Date.now()-t0)/1000)}s`);
 fs.writeFileSync(process.argv[2],JSON.stringify(out));process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
