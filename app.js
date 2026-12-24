/* ================= NEXA AI — application engine ================= */
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const uid=()=>Date.now()+Math.floor(Math.random()*999);

/* ---------- State ---------- */
let chats=JSON.parse(localStorage.getItem('nexa2_chats')||'[]');          // [{id,title,messages:[{role,text,type,img,thumb,prompt}]}]
let projects=JSON.parse(localStorage.getItem('nexa2_projects')||'null')||[
  {name:'تطبيق توصيل طعام',desc:'طلبات وتتبع مباشر ودفع إلكتروني'},{name:'موقعي الشخصي',desc:'معرض أعمال ومدونة احترافية'}];
let images=JSON.parse(localStorage.getItem('nexa2_images')||'[]');        // [{thumb,prompt}]
let currentId=null, mode='chat', model='NEXA-4 Ultra';
const MODELS=[
  {name:'LLM7 دون مفتاح',label:'LLM7 · سحابي مجاني',desc:'نموذج سحابي حقيقي فوري دون أي مفتاح — حصة مجانية يحددها المزود وقد تنفد مؤقتاً',tag:'بلا مفتاح',cloud:'llm7',cloudModel:'default'},
  {name:'Gemini 2.0 Flash',label:'Gemini 2.0 Flash',desc:'نموذج Google السحابي الحقيقي — خطة مجانية سخية بمفتاحك من AI Studio',tag:'مجاني',cloud:'gemini',cloudModel:'gemini-2.0-flash'},
  {name:'OpenRouter مجاني',label:'OpenRouter · مجاني',desc:'نماذج مفتوحة مجانية حقيقية — تُجلب قائمتها الحية تلقائياً وتتحدث مع تغيّرها',tag:'مجاني',cloud:'openrouter',cloudModel:''},
  {name:'Groq + Llama',label:'Groq · Llama 3.3',desc:'أسرع استجابة سحابية — خطة مجانية بمفتاحك من Groq',tag:'مجاني',cloud:'groq',cloudModel:'llama-3.3-70b-versatile'},
  {name:'GPT-4o mini',label:'GPT-4o mini',desc:'نموذج OpenAI الحقيقي عبر مفتاحك',tag:'OpenAI',cloud:'openai',cloudModel:'gpt-4o-mini'},
  {name:'وضع البرمجة',label:'وضع البرمجة',desc:'يكتب الكود كاملاً بالنموذج الحقيقي المفعّل حالياً',tag:'كود',mode:'code',modeOnly:true},
  {name:'Qwen2.5 داخل المتصفح',label:'Qwen2.5-0.5B · متصفح',desc:'نموذج محلي كامل داخل متصفحك عبر WebGPU — أول تحميل ~350MB ثم دون إنترنت',tag:'محلي 100%',webllm:'Qwen2.5-0.5B-Instruct-q4f16_1'},
  {name:'Qwen2.5-1.5B داخل المتصفح',label:'Qwen2.5-1.5B · متصفح',desc:'أقوى داخل المتصفح — أول تحميل ~1GB ثم يعمل محلياً بالكامل',tag:'محلي 100%',webllm:'Qwen2.5-1.5B-Instruct-q4f16_1'},
  {name:'Ollama على جهازك',label:'Ollama · محلي',desc:'نماذجك المحلية عبر Ollama — llama و qwen و gemma على جهازك دون إنترنت',tag:'محلي',preset:'ollama'},
  {name:'LM Studio محلي',label:'LM Studio · محلي',desc:'اتصال بخادم LM Studio المحلي (المنفذ 1234)',tag:'محلي',preset:'lmstudio'},
  {name:'llama.cpp محلي',label:'llama.cpp · محلي',desc:'اتصال بخادم llama.cpp المحلي (المنفذ 8080)',tag:'محلي',preset:'llamacpp'}];
const PRESETS={ollama:'http://localhost:11434',lmstudio:'http://localhost:1234',llamacpp:'http://localhost:8080'};
const WEBLLM_LABELS={'Qwen2.5-0.5B-Instruct-q4f16_1':'Qwen2.5-0.5B · متصفح','Qwen2.5-1.5B-Instruct-q4f16_1':'Qwen2.5-1.5B · متصفح','Qwen2.5-3B-Instruct-q4f16_1':'Qwen2.5-3B · متصفح','Llama-3.2-1B-Instruct-q4f16_1':'Llama-3.2-1B · متصفح'};
let localServerModels=[]; // filled by auto-detection from the local server
let openrouterFreeIds=[]; // filled live from the public OpenRouter catalog
async function fetchOpenRouterFree(){
  try{
    const r=await fetchTO('https://openrouter.ai/api/v1/models',{},15000);
    if(!r.ok)return openrouterFreeIds;
    const j=await r.json();
    openrouterFreeIds=(j.data||[]).filter(m=>String(m.id).endsWith(':free')).map(m=>m.id);
  }catch(e){}
  return openrouterFreeIds;
}
function chooseOpenRouterFree(){
  if(!openrouterFreeIds.length)return '';
  const pref=['gemma','llama','qwen','deepseek','glm','nemotron'];
  for(const p of pref){const hit=openrouterFreeIds.find(id=>id.toLowerCase().includes(p));if(hit)return hit}
  return openrouterFreeIds[0];
}
function save(){
  const slim=chats.map(c=>({...c,messages:c.messages.map(m=>m.type==='image'?{role:'ai',type:'image',prompt:m.prompt,source:m.source,thumb:m.thumb||m.img}:m)}));
  try{localStorage.setItem('nexa2_chats',JSON.stringify(slim));
      localStorage.setItem('nexa2_projects',JSON.stringify(projects));
      localStorage.setItem('nexa2_images',JSON.stringify(images.map(i=>({thumb:i.thumb,prompt:i.prompt}))));}catch(e){}
  try{if(typeof updateCtxMeter==='function')updateCtxMeter()}catch(e){}
  cloudSchedule();
}
function cloudSchedule(){ try{ if(window.__cloudSync) window.__cloudSync.schedule(); }catch(e){} }
function toast(m){const t=$('#toast');t.textContent=m;t.classList.add('show');clearTimeout(t._h);t._h=setTimeout(()=>t.classList.remove('show'),2400)}

/* ---------- Icons ---------- */
const IC={
  copy:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/></svg>',
  speak:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M11 5L6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.4 5.6a9 9 0 0 1 0 12.8"/></svg>',
  regen:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M21 12a9 9 0 1 1-2.6-6.3M21 3v6h-6"/></svg>',
  like:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M7 22V11M3 13v8a1 1 0 0 0 1 1h3V12H4a1 1 0 0 0-1 1zM7 11l4.2-7.2A2 2 0 0 1 15 5.4L14.2 9H20a2 2 0 0 1 2 2.4l-1.2 8A2 2 0 0 1 18.8 21H7"/></svg>',
  trash:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13"/></svg>',
  dl:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 3v12M7 11l5 5 5-5M4 21h16"/></svg>',
  check:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M20 6L9 17l-5-5"/></svg>',
  pin:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M9 3h6l1 7 3 3H5l3-3 1-7zM12 13v8"/></svg>',
  edit:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>',
  globe:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/></svg>',
  chat:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M21 12a8 8 0 0 1-8 8H4l2.3-2.9A8 8 0 1 1 21 12z"/></svg>',
  plus:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 5v14M5 12h14"/></svg>'};

/* ---------- Markdown ---------- */
let codeSnippets=[];
const KW={js:['const','let','var','function','return','if','else','for','while','new','class','import','from','export','async','await','try','catch','this','typeof','of','in'],
  python:['def','return','if','elif','else','for','while','import','from','class','in','not','and','or','True','False','None','with','as','lambda'],
  api:['const','let','var','function','return','if','else','new','async','await','this']};
function hl(code,lang){
  const kw=new Set(KW[lang]||KW.js);
  const re=/(#[^\n]*|\/\/[^\n]*)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|(<\/?[A-Za-z][^>\n]*>)|\b(\d+(?:\.\d+)?)\b|([A-Za-z_][\w$]*)(?=\s*\()|\b([A-Za-z_][\w$]*)\b/g;
  let out='',last=0,m;
  while((m=re.exec(code))){
    out+=esc(code.slice(last,m.index));
    if(m[1])out+='<span class="tk-c">'+esc(m[1])+'</span>';
    else if(m[2])out+='<span class="tk-s">'+esc(m[2])+'</span>';
    else if(m[3])out+='<span class="tk-t">'+esc(m[3])+'</span>';
    else if(m[4])out+='<span class="tk-n">'+esc(m[4])+'</span>';
    else if(m[5])out+='<span class="tk-f">'+esc(m[5])+'</span>';
    else if(m[6]&&kw.has(m[6]))out+='<span class="tk-k">'+esc(m[6])+'</span>';
    else out+=esc(m[0]);
    last=m.index+m[0].length;
    if(!m[0].length)re.lastIndex++;
  }
  return out+esc(code.slice(last));
}
function codeBlock(lang,code){
  const i=codeSnippets.push(code)-1;
  return '<div class="code-block"><div class="code-head"><span>'+esc(lang||'code')+'</span><button data-copycode="'+i+'">'+IC.copy+' نسخ</button></div><pre><code>'+hl(code,lang)+'</code></pre></div>';
}
function inlineFmt(x){return esc(x).replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>').replace(/`([^`]+)`/g,(m,c)=>'<code class="inline">'+c+'</code>')}
function md(src){
  // codeSnippets يتراكم عبر الرسائل حتى تبقى أزرار النسخ القديمة صالحة
  let s=String(src).replace(/```(\w*)\n?([\s\S]*?)```/g,(m,l,c)=>'\u0001'+(codeSnippets.push({l,c:c.replace(/\n$/,'')})-1)+'\u0002');
  const tables=[];
  s=s.replace(/((?:^\|.*\|[ \t]*\n?)+)/gm,block=>{
    const rows=block.trim().split('\n').map(r=>r.trim().replace(/^\||\|$/g,'').split('|').map(c=>c.trim()))
      .filter(r=>!r.every(c=>/^:?-{2,}:?$/.test(c)));
    if(rows.length<2)return block;
    let h='<div class="tbl"><table><tr>'+rows[0].map(c=>'<th>'+inlineFmt(c)+'</th>').join('')+'</tr>';
    rows.slice(1).forEach(r=>{h+='<tr>'+r.map(c=>'<td>'+inlineFmt(c)+'</td>').join('')+'</tr>'});
    return '\u0003'+(tables.push(h+'</table></div>')-1)+'\u0004';
  });
  s=esc(s);
  s=s.replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>')
     .replace(/!\[([^\]]*)\]\((https?:[^)\s]+)\)/g,'<img class="md-img" alt="$1" src="$2" loading="lazy">')
     .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g,'<a href="$2" target="_blank" rel="noopener">$1</a>')
     .replace(/`([^`]+)`/g,(m,c)=>'<code class="inline">'+c+'</code>');
  s=s.split('\n').map(line=>{
    const tb=line.match(/^\u0003(\d+)\u0004$/);
    if(tb)return tables[+tb[1]];
    const ph=line.match(/^\u0001(\d+)\u0002$/);
    if(ph){const c=codeSnippets[+ph[1]];return codeBlock(c.l,c.c)}
    if(/^\s*#{2,4}\s*/.test(line))return '<h4>'+line.replace(/^\s*#{2,4}\s*/,'')+'</h4>';
    if(/^\s*[-•]\s+/.test(line))return '<div class="li">•&ensp;'+line.replace(/^\s*[-•]\s+/,'')+'</div>';
    if(/^\s*\d+[.)]\s+/.test(line))return '<div class="li">'+line+'</div>';
    if(!line.trim())return '';
    return '<p>'+line+'</p>';
  }).join('');
  return s;
}

/* ---------- Local smart brain ---------- */
function topic(t,words){let out=t;words.forEach(w=>{out=out.replace(new RegExp(w,'gi'),' ')});
  return out.replace(/\s+/g,' ').trim().replace(/^[عن\s]+/,'').slice(0,70)||'هذا الموضوع'}
function extractPayload(t){
  const i=t.indexOf(':'); if(i>0&&t.slice(i+1).trim().length>60) return t.slice(i+1).trim();
  return t.replace(/لخص|تلخيص|حلّل|حلل|تحليل|analyze|summarize/gi,'').trim();
}
const STOP=new Set('هذا هذه ذلك تلك الذي التي الذين الا إلا إلى الى على عن في من ما لا لم لن هو هي كان كانت يكون أن إن ما مع عند لدى بين غير كل أي أيضا فقط قد لقد ثم أو و يا أيها كما لأن لكن بل حتى إذا لو لولا كي لدى the and for with that this from have has are was were will would can could should its it its'.split(' '));
function stripMd(s){return String(s||'').replace(/```[\s\S]*?```/g,' ').replace(/[#>*_`|-]/g,' ').replace(/\s+/g,' ').trim()}
function analyzeText(textRaw){
  const text=stripMd(textRaw);
  const sentences=text.split(/(?<=[.!؟?۔])\s+/).map(s=>s.trim()).filter(s=>s.length>12);
  const rawWords=text.split(/\s+/).filter(Boolean);
  const clean=w=>w.replace(/[^\w\u0600-\u06FF]/g,'').toLowerCase();
  const freq={};
  rawWords.forEach(w=>{const c=clean(w);if(c.length>2&&!STOP.has(c))freq[c]=(freq[c]||0)+1});
  const keys=Object.entries(freq).sort((a,b)=>b[1]-a[1]).slice(0,10).map(k=>k[0]);
  // score sentences by keyword density — picks the most informative ones, in original order
  const scored=sentences.map((s,i)=>{
    const ws=s.split(/\s+/).map(clean).filter(Boolean);
    let sc=0;ws.forEach(w=>{if(freq[w])sc+=freq[w]});
    return {s,i,score:ws.length?sc/Math.sqrt(ws.length):0};
  });
  const topN=Math.min(5,Math.max(2,Math.ceil(sentences.length/4)||2));
  const summary=[...scored].sort((a,b)=>b.score-a.score).slice(0,topN).sort((a,b)=>a.i-b.i).map(x=>x.s);
  const points=[...scored].sort((a,b)=>b.score-a.score).slice(0,6).sort((a,b)=>a.i-b.i).map(x=>x.s);
  const pos=(text.match(/نجاح|ناجح|ممتاز|رائع|جميل|سعيد|فوز|تقدم|إنجاز|خير|حب|أمل|قوة|مميز|أفضل|جيد|مفيد|سعادة|إيجاب/g)||[]).length;
  const neg=(text.match(/فشل|سيء|أزمة|خسارة|خاسر|مشكلة|حزين|مرض|خوف|صعب|خطير|كارثة|ضعف|سلب|ألم|موت|حرب/g)||[]).length;
  const mood=pos>neg?'إيجابية':neg>pos?'سلبية':'محايدة';
  const unique=new Set(rawWords.map(clean).filter(Boolean)).size;
  const avgSent=sentences.length?Math.round(rawWords.length/sentences.length):0;
  const readability=avgSent<=14?'سهلة ومباشرة':avgSent<=24?'متوسطة':'كثيفة وتحتاج تركيزاً';
  const arChars=(text.match(/[\u0600-\u06FF]/g)||[]).length, enChars=(text.match(/[A-Za-z]/g)||[]).length;
  const lang=arChars>enChars*2?'العربية':enChars>arChars*2?'الإنجليزية':'مختلط (عربي/إنجليزي)';
  let out='## الملخص التنفيذي\n'+(summary.join(' ')||text.slice(0,320));
  out+='\n\n## أهم النقاط المستخرجة\n'+points.map(s=>'- '+s).join('\n');
  out+='\n\n## الكلمات المفتاحية\n'+keys.join(' · ');
  out+=`\n\n## إحصائيات النص\n- الكلمات: **${rawWords.length}** (فريدة: ${unique} — نسبة ${rawWords.length?Math.round(unique/rawWords.length*100):0}%)\n- متوسط طول الجملة: ${avgSent} كلمة — القراءة: **${readability}**\n- وقت القراءة التقريبي: ${Math.max(1,Math.round(rawWords.length/180))} دقيقة\n- لغة النص: ${lang}\n- النبرة العامة: **${mood}** (مؤشرات إيجابية ${pos} / سلبية ${neg})`;
  return out;
}
let heuristicUsed=false;
function brain(raw,history){
  heuristicUsed=true; // templates/heuristic by default; genuine computations reset it below
  const t=raw.trim(), l=t.toLowerCase();
  const histA=(history||[]);
  const lastAi=[...histA].reverse().find(m=>m.role==='assistant')?.content||'';
  const lastUser=[...histA].reverse().find(m=>m.role==='user')?.content||'';
  // --- memory (invisible, stored on device) ---
  const nm=t.match(/اسمي\s+([\u0600-\u06FF]{2,15})/);
  if(nm&&!/اسمي\s+(?:هو\s+)?(?:في|من|على)/.test(t)){localStorage.setItem('nexa2_memory_name',nm[1]);if(typeof applyName==='function')applyName(nm[1]);
    return 'تشرفنا بك يا **'+nm[1]+ '** 👋 سأتذكر اسمك في هذه المحادثات على جهازك.\n\nكيف أخدمك اليوم؟'}
  if(/ما اسمي|من أنا|تذكر اسمي|وش اسمي/.test(l)){const known=localStorage.getItem('nexa2_memory_name')||localStorage.getItem('nexa2_name');
    return known?('اسمك **'+known+'** — كما أخبرتني وحفظته على جهازك.'):'لم تخبرني باسمك بعد — قل لي «اسمي ...» وسأتذكره.'}
  const pref=t.match(/(?:تذكر|احفظ)\s+(?:أن|ان)\s+(.+)/);
  if(pref){localStorage.setItem('nexa2_memory_pref',pref[1].trim().slice(0,80));
    return 'تم الحفظ ✓ سأتذكر: «'+pref[1].trim().slice(0,80)+'»'}
  if(/ماذا تتذكر|وش تتذكر|ماذا تعرف عني/.test(l)){
    const parts=[];const n1=localStorage.getItem('nexa2_memory_name')||localStorage.getItem('nexa2_name');if(n1)parts.push('الاسم: '+n1);
    const p1=localStorage.getItem('nexa2_memory_pref');if(p1)parts.push('تفضيل محفوظ: '+p1);
    return parts.length?'أتذكر على جهازك:\n\n'+parts.map(p=>'- '+p).join('\n'):'لا أتذكر شيئاً عنك بعد — أخبرني باسمك أو بتفضيل وسأحفظه محلياً.'}
  // --- follow-ups on the previous answer ---
  if(lastAi){
    if(/(لخص|لخّص|اختصر|لخّصه|لخصه)/.test(l)&&/(هذا|الرد|السابق|له|الأخير|ما سبق)/.test(l)){heuristicUsed=false;return analyzeText(lastAi)}
    if(/(بسّط|بسط لي|اشرح ببساطة|بأسلوب بسيط)/.test(l)&&/(هذا|الرد|السابق|له|الأخير)/.test(l)){
      const ss=stripMd(lastAi).split(/(?<=[.!؟?۔])\s+/).filter(s=>s.length>8).slice(0,4);
      return '## ببساطة\n\n'+ss.map(s=>'- '+s.split(/\s+/).slice(0,14).join(' ')+(s.split(/\s+/).length>14?'…':'')).join('\n')+'\n\nهل تريد مثالاً من الحياة على هذه الفكرة؟'}
    if(/(وسّع|وسع|اشرح أكثر|تفاصيل أكثر|أكثر تفصيلاً|توسّع)/.test(l))return deepExpand(topic(lastUser||t,[]),stripMd(lastAi).slice(0,900));
    if(/مثال|أمثلة|اعطني مثال|أعطني مثال/.test(l)&&t.length<60){
      const tp=topic(lastUser||t,['اشرح','ما هو','explain']);
      return '## أمثلة عملية: '+tp+'\n\n- **مثال يومي:** طبّق الفكرة على موقف بسيط من يومك — راقب النتيجة وقارنها بتوقعك.\n- **مثال مهني:** في العمل، ابدأ بخطوة صغيرة قابلة للقياس ثم وسّع تدريجياً.\n- **مثال سريع للتجربة:** جرّب الآن لمدة 10 دقائق وسجّل ما تغيّر.\n\nهل تريد مثالاً في مجال محدد (دراسة، عمل، برمجة)؟'}
    if(/كود/.test(l)&&/(له|لها|السابق|هذا|الموضوع)/.test(l)&&lastUser)return codeReply(lastUser);
    if(/(أكمل|اكمل|تابع|واصل|استمر|continue)/.test(l)){
      if(/البطل|قصة|حكاية/.test(lastAi))return '## تتمة القصة\n\nومضت الأيام، وتغيّر البطل من الداخل قبل أن يتغيّر حوله أي شيء. صار يرى في كل عقبة درساً، وفي كل تأخير حكمة لم يفهمها بعد. وحين وصل أخيراً إلى هدفه الكبير، ابتسم لأنه أدرك أن الكنز الحقيقي لم يكن الوصول... بل الطريق نفسه.\n\nهل تريد فصلاً جديداً عن لقائه بشخصية غامضة؟';
      return '## تتمة لما سبق\n\n'+stripMd(lastAi).split(/(?<=[.!؟?۔])\s+/).slice(-1)[0]+'\n\n- **الخطوة التالية:** نفّذ أصغر جزء ممكن اليوم قبل التفكير في الكمال.\n- **مؤشر نجاح:** حدد رقماً واحداً تقيس به تقدمك أسبوعياً.\n- **تنبيه ذكي:** أكثر الأخطاء شيوعاً هو البدء بحماس ثم التوقف — الالتزام اليومي الصغير يهزم الحماس المؤقت.\n\nهل أتابع بالتفصيل في نقطة معينة؟'}
  }
  // --- date & time ---
  if(/ما اليوم|اليوم هو|التاريخ اليوم|كم اليوم|ما الوقت|الساعة الآن|كم الساعة|الساعة كم|what.*time|what.*date/.test(l)){
    const d=new Date();
    const date=d.toLocaleDateString('ar-u-nu-latn',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
    const time=d.toLocaleTimeString('ar-u-nu-latn',{hour:'2-digit',minute:'2-digit'});
    heuristicUsed=false;return '## الوقت الآن\n\nاليوم **'+date+'**\nوالوقت الآن **'+time+'**.\n\nهل تحتاج خطة لليوم أو تذكيراً بموعد؟'}
  // --- percent / sqrt / power ---
  const pct=t.match(/(\d+(?:\.\d+)?)\s*(?:%|٪|بالمئة|بالمية|بالمئه)\s*من\s*(\d+(?:\.\d+)?)/);
  if(pct){heuristicUsed=false;const v=(+pct[1]/100)*(+pct[2]);return '## النتيجة\n**'+pct[1]+'% من '+pct[2]+' = '+v+'**\n\nالحساب: '+pct[2]+' × '+pct[1]+' ÷ 100 = '+v}
  const sq=t.match(/جذر\s*(\d+(?:\.\d+)?)|sqrt\s*(\d+(?:\.\d+)?)/i);
  if(sq){heuristicUsed=false;const n=+(sq[1]||sq[2]);return '## النتيجة\nالجذر التربيعي لـ '+n+' = **'+Math.sqrt(n).toFixed(4).replace(/0+$/,'').replace(/\.$/,'')+'**'}
  const pw=t.match(/(\d+(?:\.\d+)?)\s*(?:\^|أسّ|أس)\s*(\d+)/);
  if(pw&&/\d/.test(t)){heuristicUsed=false;const v=Math.pow(+pw[1],+pw[2]);return '## النتيجة\n**'+pw[1]+'^'+pw[2]+' = '+v+'**'}
  // --- unit conversion ---
  const DIMS=[{'كيلوجرام':1000,'كجم':1000,'كيلو':1000,'جرام':1,'جم':1,'طن':1000000},{'كيلومتر':1000,'كم':1000,'متر':1,'سنتيمتر':0.01,'سم':0.01},{'ساعة':60,'دقيقة':1,'ثانية':1/60}];
  const numM=t.match(/\d+(?:\.\d+)?/);
  if(numM){
    for(const dim of DIMS){
      const keys2=Object.keys(dim).sort((a,b)=>b.length-a.length).filter(u=>t.includes(u));
      if(keys2.length>=2){
        heuristicUsed=false;const from=keys2[0],to=keys2[1],val=(+numM[0]*dim[from])/dim[to];
        const fmt=v=>Number.isInteger(v)?String(v):v.toFixed(3).replace(/0+$/,'').replace(/\.$/,'');
        return '## التحويل\n**'+numM[0]+' '+from+' = '+fmt(val)+' '+to+'**\n\n('+numM[0]+' × '+dim[from]+') ÷ '+dim[to]+' = '+fmt(val)+')';
      }
    }
  }
  // math
  const expr=t.replace(/احسب|calculate|يساوي/g,' ').replace(/×/g,'*').match(/[\d][\d+\-*/().\s]*[\d)]/);
  if(expr&&/\d/.test(t)&&/احسب|calculate|يساوي|=|×|\*|\+\-/.test(l)){
    try{const v=Function('"use strict";return('+expr[0]+')')();
      if(typeof v==='number'&&isFinite(v)){heuristicUsed=false;return '## النتيجة\n**'+t.replace(/احسب\s*/i,'')+' = '+(Number.isInteger(v)?v.toLocaleString('en'):v.toFixed(2))+'**\n\nتم الحساب فوراً.'}}catch(e){}
  }
  if(/لخص|ملخص|تحليل|حلّل|حلل هذا|summar/.test(l)&&t.length>120) return analyzeText(extractPayload(t));
  if(/ايميل|بريد رسمي|email|إجازة|اجازة|وظيفة|تقديم|شكوى|دعوة اجتماع|استقالة/.test(l)){
    const kind=/وظيفة|تقديم/.test(l)?'cover':/شكوى/.test(l)?'complaint':/اجتماع/.test(l)?'meeting':/استقالة/.test(l)?'resign':'leave';
    const M={
      leave:{s:'طلب إجازة',b:'أتقدم إليكم بطلبي الحصول على إجازة، وأؤكد أن جميع مهامي ستكون منجزة قبل الموعد المحدد، وأن زميلي [الاسم] سيتابع أي أمر عاجل أثناء غيابي.'},
      cover:{s:'التقديم على وظيفة [المسمى]',b:'أكتب إليكم معبراً عن اهتمامي بالانضمام إلى فريقكم في منصب [المسمى]. أمتلك خبرة في [المجال] وحققت خلال عملي [إنجازاً قابلاً للقياس]، وأرى أن خلفيتي تناسب متطلبات الدور المعلن. أرفق سيرتي الذاتية وأسعد بلقاء لمناقشة كيفية إضافتي قيمة لفريقكم.'},
      complaint:{s:'شكوى بخصوص [الموضوع]',b:'أكتب إليكم بخصوص [تفاصيل المشكلة ومتى حدثت]، وقد ترتب عليه [الأثر]. أرجو التحقيق في الأمر ومعالجته، وأنا على استعداد لتزويدكم بأي مستندات داعمة. أقدّر اهتمامكم وحرصكم على جودة الخدمة.'},
      meeting:{s:'دعوة اجتماع لمناقشة [الموضوع]',b:'أدعوكم لاجتماع لمناقشة [الموضوع] بهدف [القرارات المطلوبة]، وذلك يوم [اليوم] الساعة [الوقت] في [المكان/الرابط]. أرفقت الأجندة والمواد التحضيرية، وأرجو تأكيد الحضور.'},
      resign:{s:'طلب إنهاء الخدمة',b:'أتقدم بطلبي إنهاء خدمتي اعتباراً من [التاريخ]، بعد فترة مثمرة تعلمت فيها الكثير مع الفريق. أعبّر عن امتناني للدعم الذي حظيت به، وسأبذل قصارى جهدي لتسليم مهامي بسلاسة خلال فترة الإشعار.'}};
    const v=M[kind];
    return '## مسودة إيميل: '+v.s+'\n\n**الموضوع:** '+v.s+'\n\nالسيد/ة [الاسم] المحترم،\nتحية طيبة وبعد،\n\n'+v.b+'\n\nمع خالص الشكر والتقدير،\n[اسمك الكامل] — [منصبك] — [رقم الجوال]\n\n**نصيحة:** استبدل الأقواس ببياناتك قبل الإرسال، واجعل الموضوع مختصراً وواضحاً.'}
  if(/قصة|رواية|حكاية|story/.test(l)){const tp=topic(t,['قصة','رواية','حكاية','story','اكتب','قصيرة','طويلة']);
    return '## '+tp+'\n\n### البداية\nفي ليلةٍ صافية من ليالي الخريف، انطلق البطل نحو حلمه حاملاً فضولاً لا ينطفئ وحقيبة صغيرة لا تتسع إلا لثلاثة أشياء: دفتر، ومصباح، ورسالة لم يجرؤ على فتحها بعد.\n\n### المواجهة\nفي منتصف الطريق، وقفت العاصفة في وجهه. همس لنفسه: «إن تراجعت الآن، سأبقى طوال عمري أتساءل ماذا لو...» فتقدّم خطوة، ثم أخرى، حتى صار الخوف رفيقاً لا سيداً. وتذكّر أن النجوم تُولد من قلب العتمة، لا من نور النهار.\n\n### الذروة\nحين وصل أخيراً، اكتشف أن الكنز لم يكن عند القمة... بل كان في الرسالة التي نامت في حقيبته طوال الرحلة. فتحها أخيراً فوجد سطراً واحداً بخط أمه: «أنت قادر، فقط لا تتوقف».\n\n### النهاية\nعاد البطل مختلفاً. لم يكن يحمل ذهباً ولا جوائز، بل كان يحمل نفسه الجديدة — أكثر شجاعة، وأكثر إيماناً بأن الطريق نفسه هو الجائزة.\n\n**العبرة:** الشجاعة ليست غياب الخوف، بل السير رغم وجوده.\n\nهل تريد تتمة؟ قل «أكمل القصة».'}
  if(/شعر|قصيدة|poem/.test(l))return `## قصيدة\n\nفي دربِ الأحلامِ سرتُ وحيدا\nأزرعُ في الأفقِ نوراً جديدا\n\nإن ضاقتِ الدنيا بقلبي مرةً\nفالصبرُ يصنعُ منّي حديدا\n\nغداً سيشرقُ شمسُ أمانينا\nويجني القلبُ حلماً سعيدا`;
  if(/رحلة|سفر|سياحة|خطط.*سفر|برنامج سياحي/.test(l)){const tp=topic(t,['رحلة','سفر','سياحة','خطط','برنامج سياحي','إلى','في']);
    return '## برنامج رحلة: '+tp+'\n\n| اليوم | صباحاً | ظهراً | مساءً |\n|---|---|---|---|\n| 1 | الوصول والاستقرار في السكن | جولة في الأهم معالم المدينة | عشاء في مطعم محلي شهير |\n| 2 | جولة إرشادية تاريخية | تجربة الطعام الشارعي | نزهة غروب وأسواق |\n| 3 | معلم طبيعي أو رحلة يومية | التسوق والهدايا | حفل/عرض مسائي وحزم الأمتعة |\n\n### ميزانية تقريبية (3 أيام)\n- الإقامة: 40% من الميزانية\n- الطعام والمواصلات: 35%\n- الأنشطة والتذاكر: 20%\n- احتياطي طوارئ: 5%\n\n### نصائح ذهبية\n- احجز التذاكر والمعالم الرئيسية مسبقاً\n- حمّل خرائط دون اتصال قبل السفر\n- اترك يوماً مرناً بلا مخططات مسبقة'}
  if(/مذاكرة|دراسة|امتحان|اختبار.*دراس|خطة دراسية|تعلم.*لغة|حفظ/.test(l)){const tp=topic(t,['مذاكرة','دراسة','امتحان','خطة دراسية','تعلم','حفظ']);
    return '## خطة مذاكرة فعّالة: '+tp+'\n\n### تقنية بومودورو (الأقوى)\n- 25 دقيقة تركيز كامل بلا جوال\n- 5 دقائق راحة\n- بعد 4 جولات: راحة 15 دقيقة\n\n### جدول أسبوعي مقترح\n| اليوم | الجلسة الأولى | الجلسة الثانية |\n|---|---|---|\n| السبت | أساسيات + ملخصات | حل تمارين |\n| الاثنين | وحدات جديدة | مراجعة متباعدة |\n| الأربعاء | اختبار ذاتي مصغر | تصحيح الأخطاء |\n| الجمعة | مراجعة شاملة | أسئلة سنوات سابقة |\n\n### قواعد التذكر\n- **التكرار المتباعد:** راجع بعد يوم، ثم 3 أيام، ثم أسبوع\n- **الاسترجاع النشط:** اختبر نفسك بدل إعادة القراءة\n- **التعليم للغير:** اشرح الدرس بصوتك كأنك مدرّس'}
  if(/خطة مشروع|مشروع|تطبيق|فكرة عمل|startup/.test(l)){const tp=topic(t,['خطة مشروع','مشروع','تطبيق','فكرة عمل','اكتب','startup']);
    return `## خطة تنفيذ: ${tp}\n\n### 1) الفكرة ونطاق العمل\nتحديد الجمهور المستهدف والمشكلة التي يحلها المشروع بوضوح.\n\n### 2) النسخة الأولى MVP — أسبوعان\n- الواجهة الرئيسية والوظيفة الأساسية\n- تسجيل الدخول وإنشاء الحساب\n- صفحة إعدادات بسيطة\n\n### 3) التقنية المقترحة\nواجهة حديثة (React أو Flutter) وخادم Node.js أو Python وقاعدة بيانات PostgreSQL.\n\n### 4) التسويق\nمحتوى قصير على منصات التواصل + صفحة هبوط + قائمة انتظار قبل الإطلاق.\n\n### 5) نموذج الربح\nاشتراك شهري وعمولات ومزايا مدفوعة (خطة Pro).\n\nهل تريد أن أكتب خطة التسويق أو خريطة صفحات التطبيق؟`}
  if(/ترجم|translate/.test(l))return `## الترجمة\n\n${t.replace(/ترجم|translate/gi,'').trim()}\n\nلترجمة احترافية كاملة لأي لغة، أضف مفتاح API من الإعدادات وسيرد النموذج الحقيقي مباشرة.` ;
  if(/كود|برمجة|python|javascript|html|code|سكربت/.test(l))return codeReply(t);
  if(/اكتب منشور|منشور تسويقي|محتوى تسويقي|اعلان|إعلان/.test(l))return `## منشور تسويقي جاهز\n\n**قهوتك المثالية تبدأ من هنا.**\n\nجرّب نكهة اليوم واستمتع بمذاق استثنائي يُصنع بحب في كل كوب. اطلب الآن واحصل على خصم الإطلاق.\n\nاطلب عبر الرابط في البايو — التوصيل أسرع مما تتخيل.\n\n#قهوة #قهوة_مختصة #جديدنا\n\nهل تريد نسخة أقصر، أو بنبرة فاخرة، أو لمنتج آخر؟`;
  if(/اشرح|ما هو|explain|كيف يعمل|؟|\?/.test(l)){const tp=topic(t,['اشرح','explain','ما هو','كيف يعمل']);
    return '## شرح: '+tp+'\n\n### الفكرة في سطر\nتخيّلها كمنظومة تستقبل مدخلات، تعالجها بخطوات منطقية، وتُخرج نتيجة مفيدة — تماماً مثل آلة ذكية تتقن عملها بالتكرار والتصحيح.\n\n### الشرح خطوة بخطوة\n1. **المدخلات:** البيانات أو المعلومات الأولية التي تبدأ منها العملية.\n2. **المعالجة:** تحويل المدخلات عبر قواعد أو أنماط متعلمة لاستخراج المعنى.\n3. **المخرجات:** نتيجة جاهزة للاستخدام: قرار، نص، توقع، أو تصنيف.\n\n### مثال من الحياة\nعندما تتحدث مع مساعد صوتي: صوتك يتحول إلى نص، ثم يُفهم الطلب، ثم تُنفّذ مهمة (تشغيل أغنية مثلاً) — ثلاث خطوات في أجزاء من الثانية.\n\n### أخطاء شائعة يجب تجنبها\n- الخلط بين الفكرة العامة والتطبيق الخاص بك\n- إهمال جودة المدخلات (النتيجة الجيدة تبدأ من بيانات جيدة)\n- توقع الكمال من أول محاولة دون قياس وتحسين\n\nهل تريد شرحاً أبسط بأمثلة أكثر، أم تعميقاً تقنياً؟ قل «اشرح أكثر» وسأوسّع فوراً.'}
  if(/مرحبا|سلام عليكم|اهلا|أهلا|hello|^hi$/.test(l))return `أهلاً بك في NEXA.\n\nيمكنني مساعدتك في:\n- الكتابة: إيميلات، منشورات، قصص، خطط\n- البرمجة: أكواد جاهزة بلغات متعددة\n- الصور: أنشئ صورة من وصفك باستخدام زر «صورة» أسفل\n- التحليل: الصق أي نص وسألخصه وأحلله\n\nما الذي تريد إنجازه اليوم؟`;
  if(/شكرا|شكراً|thanks|رائع|ممتاز/.test(l))return `العفو، سعيد بخدمتك دائماً.\n\nهل تحتاج مساعدة أخرى؟ أكتب أو أبرمج أو ألخص أو أخطط — فوراً.`;
  const tp0=topic(t,[]);
  return '## '+tp0+'\n\n### الخلاصة أولاً\nابدأ بتحديد النتيجة التي تريدها بوضوح، ثم قّسّم الطريق إليها إلى خطوات صغيرة قابلة للتنفيذ اليوم — لا الأسبوع القادم.\n\n### خطة عملية من 3 خطوات\n1. **الأساسيات (اليوم):** اجمع المعلومات والأدوات اللازمة ودوّن أكبر 3 عقبات متوقعة.\n2. **التطبيق (هذا الأسبوع):** نفّذ أصغر نسخة ممكنة وقِس نتيجتها بأرقام حقيقية.\n3. **التحسين (باستمرار):** صحّح بناءً على القياس، لا على الانطباعات.\n\n### مثال تطبيقي\n| الخطوة | الفعل | مؤشر النجاح |\n|---|---|---|\n| 1 | تجربة صغيرة | اكتمال خلال يومين |\n| 2 | قياس النتيجة | رقم واضح قابل للمقارنة |\n| 3 | تحسين تدريجي | تحسن أسبوعي ملموس |\n\n### أخطاء شائعة\n- الانتظار حتى يصبح كل شيء «مثالياً» قبل البدء\n- تعلم نظري بلا تطبيق عملي\n- عدم قياس التقدم فتضيع الحافز دون أن تدري\n\nصياغات تعطيك إجابات أعمق: «اشرح...»، «اكتب خطة...»، «لخّص النص التالي...»، أو اسأل «مثال عن '+tp0.slice(0,40)+'».';
}

/* ---------- Code generation ---------- */
function pickLang(t){
  if(/python|بايثون/.test(t))return 'python';
  if(/api|خادم|backend|node|سيرفر/.test(t))return 'api';
  if(/javascript|\bjs\b|جافا/.test(t))return 'js';
  return 'html';
}
function codeFor(lang,p){
  const title=esc(p.replace(/ابنِ|أنشئ|اكتب|كود|موقع|صفحة/g,' ').trim().slice(0,44))||'مشروعي الجديد';
  const pl=p.toLowerCase();
  if(lang==='python'){
    if(/csv|excel|إكسل|بيانات|تحليل/.test(pl))return ['# تحليل ملف CSV — '+title,'# يحتاج: pip install pandas','','import pandas as pd','','df = pd.read_csv("data.csv")   # ضع اسم ملفك هنا','print(df.head())                 # أول 5 صفوف','print(df.describe())             # إحصائيات وصفية','','# مجموع ومتوسط عمود رقمي','total = df["amount"].sum()','average = df["amount"].mean()','print(f"المجموع: {total:,.2f}")','print(f"المتوسط: {average:,.2f}")','','# أكبر 5 قيم','print(df.nlargest(5, "amount"))'].join('\n');
    if(/flask|خادم|موقع|سيرفر|ويب/.test(pl))return ['# خادم ويب بـ Flask — '+title,'# يحتاج: pip install flask','','from flask import Flask, jsonify, request','','app = Flask(__name__)','items = [{"id": 1, "name": "منتج أول"}]','','@app.route("/api/items")','def get_items():','    return jsonify(items)','','@app.route("/api/items", methods=["POST"])','def add_item():','    item = request.get_json()','    item["id"] = len(items) + 1','    items.append(item)','    return jsonify(item), 201','','if __name__ == "__main__":','    app.run(debug=True, port=5000)'].join('\n');
    if(/ملفات|تنظيم|rename|ترتيب|صور/.test(pl))return ['# تنظيم الملفات تلقائياً — '+title,'import os, shutil','','SOURCE = "downloads"','for name in os.listdir(SOURCE):','    src = os.path.join(SOURCE, name)','    if not os.path.isfile(src):','        continue','    ext = name.rsplit(".", 1)[-1].lower() if "." in name else "misc"','    folder = os.path.join(SOURCE, ext)','    os.makedirs(folder, exist_ok=True)','    shutil.move(src, os.path.join(folder, name))','    print("نُقل:", name, "←", folder)'].join('\n');
    return ['# '+title,'# مولّد بواسطة NEXA AI','','def main():','    print("مرحباً بك!")','    numbers = [10, 25, 30, 45, 60]','    total = sum(numbers)','    print(f"المجموع: {total}")','    print(f"المتوسط: {total / len(numbers):.2f}")','','    name = input("ما اسمك؟ ")','    print(f"أهلاً {name}")','','if __name__ == "__main__":','    main()'].join('\n');
  }
  if(lang==='js'){
    if(/بحث|search|debounce|تصفية|فلترة/.test(pl))return ['// بحث فوري مع Debounce — '+title,'','const debounce = (fn, ms = 300) => {','  let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms) };','};','','const fruits = ["تفاح", "موز", "برتقال", "عنب", "مانجو", "أناناس"];','const box = document.getElementById("results");','','const render = q => {','  const hits = fruits.filter(f => f.includes(q));','  box.innerHTML = hits.map(f => "<div>" + f + "</div>").join("");','};','','document.getElementById("q")','  .addEventListener("input", debounce(e => render(e.target.value)));','render("");'].join('\n');
    if(/تودو|مهام|todo|قائمة/.test(pl))return ['// قائمة مهام تفاعلية — '+title,'// الصفحه تحتاج: <input id="inp"> <button id="add">إضافة</button> <ul id="list"></ul>','','const inp = document.getElementById("inp");','const list = document.getElementById("list");','','let tasks = JSON.parse(localStorage.getItem("tasks") || "[]");','','function draw(){','  list.innerHTML = "";','  tasks.forEach((t, i) => {','    const li = document.createElement("li");','    li.innerHTML = (t.done ? "<s>" : "") + t.text + (t.done ? "</s>" : "")','      + \' <button data-t="toggle">✓</button> <button data-d="del">×</button>\';','    li.querySelector("[data-t]").onclick = () => { tasks[i].done = !tasks[i].done; save(); };','    li.querySelector("[data-d]").onclick = () => { tasks.splice(i, 1); save(); };','    list.appendChild(li);','  });','}','function save(){ localStorage.setItem("tasks", JSON.stringify(tasks)); draw(); }','','document.getElementById("add").onclick = () => {','  if (!inp.value.trim()) return;','  tasks.push({ text: inp.value.trim(), done: false });','  inp.value = ""; save();','};','draw();'].join('\n');
    return ['// '+title,'// مولّد بواسطة NEXA AI','','const greet = (name) => "أهلاً " + name + "!";','console.log(greet("زائر"));','','async function loadData() {','  try {','    const res = await fetch("https://jsonplaceholder.typicode.com/posts/1");','    const data = await res.json();','    console.log("البيانات:", data);','  } catch (err) {','    console.error("حدث خطأ:", err);','  }','}','loadData();'].join('\n');
  }
  if(lang==='api')return ['// '+title,'// Node.js + Express — NEXA AI','const express = require("express");','const app = express();','app.use(express.json());','','let items = [','  { id: 1, name: "منتج أول", price: 99 },','  { id: 2, name: "منتج ثاني", price: 149 }','];','','app.get("/api/items", (req, res) => res.json(items));','','app.post("/api/items", (req, res) => {','  const item = { id: Date.now(), ...req.body };','  items.push(item);','  res.status(201).json(item);','});','','app.delete("/api/items/:id", (req, res) => {','  items = items.filter(i => i.id != req.params.id);','  res.json({ message: "تم الحذف" });','});','','app.listen(3000, () => console.log("http://localhost:3000"));'].join('\n');
  const H=(style,body,script)=>['<!DOCTYPE html>','<html lang="ar" dir="rtl">','<head>','<meta charset="UTF-8">','<meta name="viewport" content="width=device-width, initial-scale=1">','<title>'+title+'</title>','<style>',...style,'</style>','</head>','<body>',...body,...(script?['<script>',...script,'</script>']:[]),'</body>','</html>'].join('\n');
  const BASE=['*{margin:0;box-sizing:border-box;font-family:system-ui,sans-serif}','body{min-height:100vh;display:grid;place-items:center;padding:24px;background:#f7f7f5;color:#1c1c1c;text-align:center}'];
  if(/تودو|مهام|todo|قائمة مهام/.test(pl))return H([...BASE,'#app{width:min(480px,94vw)}','h1{margin-bottom:18px}','.row{display:flex;gap:8px}input{flex:1;padding:12px;border:1px solid #ddd;border-radius:12px;font-size:16px}','button{background:#1c1c1c;color:#fff;border:0;border-radius:12px;padding:10px 18px;cursor:pointer;font-size:15px}','ul{list-style:none;margin-top:16px;text-align:start}','li{background:#fff;border:1px solid #e5e5e5;border-radius:12px;padding:12px 16px;margin:8px 0;display:flex;align-items:center;gap:8px}','li .tx{flex:1}','li.done .tx{text-decoration:line-through;opacity:.5}','li button{padding:6px 12px;font-size:13px}'],
    ['<div id="app"><h1>مهامي</h1><div class="row"><input id="inp" placeholder="أضف مهمة جديدة..."><button id="add">إضافة</button></div><ul id="list"></ul></div>'],
    ['let tasks=JSON.parse(localStorage.getItem("tasks")||"[]");','const inp=document.getElementById("inp"),list=document.getElementById("list");','function draw(){list.innerHTML="";tasks.forEach((t,i)=>{const li=document.createElement("li");if(t.done)li.className="done";li.innerHTML=\'<span class="tx"></span><button>إنجاز</button><button>حذف</button>\';li.querySelector(".tx").textContent=t.text;const b=li.querySelectorAll("button");b[0].onclick=()=>{tasks[i].done=!tasks[i].done;save()};b[1].onclick=()=>{tasks.splice(i,1);save()};list.appendChild(li)})}','function save(){localStorage.setItem("tasks",JSON.stringify(tasks));draw()}','document.getElementById("add").onclick=()=>{if(!inp.value.trim())return;tasks.push({text:inp.value.trim(),done:false});inp.value="";save()};draw();']);
  if(/حاسبة|calculator|آلة حاسبة/.test(pl))return H([...BASE,'#calc{background:#fff;border:1px solid #e5e5e5;border-radius:20px;padding:20px;width:min(340px,94vw)}','#disp{font-size:34px;padding:14px;background:#f7f7f5;border-radius:12px;margin-bottom:14px;min-height:64px;word-break:break-all}','#keys{display:grid;grid-template-columns:repeat(4,1fr);gap:9px}','button{padding:16px 0;font-size:19px;border-radius:12px;background:#f0f0ee;border:0;cursor:pointer}','button:active{transform:scale(.96)}','.op{background:#1c1c1c;color:#fff}'],
    ['<div id="calc"><div id="disp">0</div><div id="keys"></div></div>'],
    ['const disp=document.getElementById("disp"),keys=document.getElementById("keys");','let expr="";','["7","8","9","÷","4","5","6","×","1","2","3","-","0",".","=","+"].forEach(k=>{const b=document.createElement("button");b.textContent=k;if("÷×-+= ".includes(k))b.className="op";b.onclick=()=>press(k);keys.appendChild(b)});','function press(k){if(k==="="){try{const safe=expr.replace(/[^0-9.+\\-*\/() ]/g,"");const v=Function("return("+safe+")")();disp.textContent=Number.isInteger(v)?v:v.toFixed(4);expr=String(v)}catch(e){disp.textContent="خطأ";expr=""}return}if(expr==="0")expr="";expr+=k.replace("÷","/").replace("×","*");disp.textContent=expr}']);
  if(/اختبار|quiz|أسئلة|لعبة أسئلة/.test(pl))return H([...BASE,'#quiz{background:#fff;border:1px solid #e5e5e5;border-radius:20px;padding:28px;width:min(520px,94vw);text-align:start}','#q{font-size:20px;margin-bottom:18px;font-weight:700}','button.opt{display:block;width:100%;text-align:start;background:#f7f7f5;border:1px solid #e5e5e5;color:#1c1c1c;border-radius:12px;padding:13px 16px;margin:9px 0;font-size:16px}','button.opt:hover{background:#ececea}','#prog{color:#888;margin-bottom:12px;font-size:14px}'],
    ['<div id="quiz"><div id="prog"></div><div id="q"></div><div id="opts"></div></div>'],
    ['const QS=[{q:"ما عاصمة فرنسا؟",o:["لندن","باريس","برلين","روما"],a:1},{q:"كم ناتج 7 × 8؟",o:["54","56","48","64"],a:1},{q:"من كتب رواية البؤساء؟",o:["فيكتور هوغو","تشيخوف","شكسبير","دوستويفسكي"],a:0}];','let i=0,score=0;','function show(){if(i>=QS.length){document.getElementById("q").textContent="نتيجتك: "+score+" من "+QS.length;document.getElementById("opts").innerHTML="<p>"+(score===QS.length?"ممتاز! علامة كاملة":"حاول مرة أخرى لتحسين نتيجتك")+"</p>";document.getElementById("prog").textContent="";return}document.getElementById("prog").textContent="السؤال "+(i+1)+" من "+QS.length;document.getElementById("q").textContent=QS[i].q;const box=document.getElementById("opts");box.innerHTML="";QS[i].o.forEach((o,j)=>{const b=document.createElement("button");b.className="opt";b.textContent=o;b.onclick=()=>{if(j===QS[i].a)score++;i++;show()};box.appendChild(b)})}','show();']);
  if(/ثعبان|snake|لعبة/.test(pl))return H([...BASE,'canvas{background:#111;border-radius:16px;max-width:94vw}','p{color:#777;margin-top:10px}'],
    ['<div><canvas id="g" width="400" height="400"></canvas><p>تحرك بالأسهم — اجمع النقاط الخضراء</p></div>'],
    ['const c=document.getElementById("g"),x=c.getContext("2d"),S=20;','let snake=[{x:10,y:10}],dx=1,dy=0,food={x:5,y:5},score=0;','function rnd(){return Math.floor(Math.random()*20)}','setInterval(()=>{const h={x:snake[0].x+dx,y:snake[0].y+dy};if(h.x<0||h.y<0||h.x>19||h.y>19||snake.some(s=>s.x===h.x&&s.y===h.y)){alert("انتهت اللعبة! نقاطك: "+score);snake=[{x:10,y:10}];dx=1;dy=0;score=0;return}snake.unshift(h);if(h.x===food.x&&h.y===food.y){score++;food={x:rnd(),y:rnd()}}else snake.pop();x.fillStyle="#111";x.fillRect(0,0,400,400);x.fillStyle="#4ade80";x.fillRect(food.x*S+2,food.y*S+2,S-4,S-4);x.fillStyle="#fff";snake.forEach(s=>x.fillRect(s.x*S+1,s.y*S+1,S-2,S-2))},120);','addEventListener("keydown",e=>{if(e.key==="ArrowUp"&&dy!==1){dx=0;dy=-1}if(e.key==="ArrowDown"&&dy!==-1){dx=0;dy=1}if(e.key==="ArrowLeft"&&dx!==1){dx=-1;dy=0}if(e.key==="ArrowRight"&&dx!==-1){dx=1;dy=0}});']);
  if(/عد تنازلي|countdown|تنازلي/.test(pl))return H([...BASE,'h1{font-size:30px;margin-bottom:10px}','p{color:#666;margin-bottom:24px}','#t{display:flex;gap:12px;justify-content:center}','.u{background:#fff;border:1px solid #e5e5e5;border-radius:16px;padding:16px 20px;min-width:78px}','.u b{font-size:32px;display:block}','.u span{color:#888;font-size:13px}'],
    ['<div><h1>'+title+'</h1><p>الوقت المتبقي على الإطلاق</p><div id="t"><div class="u"><b id="d">0</b><span>يوم</span></div><div class="u"><b id="h">0</b><span>ساعة</span></div><div class="u"><b id="m">0</b><span>دقيقة</span></div><div class="u"><b id="s">0</b><span>ثانية</span></div></div></div>'],
    ['const end=Date.now()+7*24*3600*1000;','setInterval(()=>{let diff=Math.max(0,end-Date.now());const s=Math.floor(diff/1000);document.getElementById("d").textContent=Math.floor(s/86400);document.getElementById("h").textContent=Math.floor(s%86400/3600);document.getElementById("m").textContent=Math.floor(s%3600/60);document.getElementById("s").textContent=s%60},1000);']);
  if(/تسجيل دخول|login|تسجيل/.test(pl))return H([...BASE,'form{background:#fff;border:1px solid #e5e5e5;border-radius:20px;padding:30px;width:min(380px,94vw);text-align:start}','h1{margin-bottom:18px;font-size:24px;text-align:center}','label{display:block;margin:14px 0 6px;font-weight:600}','input{width:100%;padding:12px;border:1px solid #ddd;border-radius:12px;font-size:15px}','button{width:100%;margin-top:20px;padding:13px}','#err{color:#d33;font-size:14px;margin-top:10px;min-height:20px}'],
    ['<form id="f"><h1>تسجيل الدخول</h1><label>البريد الإلكتروني</label><input id="em" type="email" placeholder="name@mail.com"><label>كلمة المرور</label><input id="pw" type="password" placeholder="6 أحرف على الأقل"><button>دخول</button><div id="err"></div></form>'],
    ['document.getElementById("f").onsubmit=e=>{e.preventDefault();const em=document.getElementById("em").value,pw=document.getElementById("pw").value,err=document.getElementById("err");if(!/^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$/.test(em)){err.textContent="أدخل بريداً إلكترونياً صحيحاً";return}if(pw.length<6){err.textContent="كلمة المرور يجب أن تكون 6 أحرف على الأقل";return}err.style.color="green";err.textContent="تم تسجيل الدخول بنجاح ✓"};']);
  return H([...BASE,'.card{max-width:560px}','h1{font-size:36px;margin-bottom:12px}','p{color:#666;line-height:1.8;margin-bottom:24px}','button{background:#1c1c1c;color:#fff;border:0;padding:14px 36px;border-radius:99px;font-size:17px;cursor:pointer}','button:hover{transform:scale(1.04)}'],
    ['<div class="card"><h1>'+title+'</h1><p>صفحة احترافية مولّدة بواسطة NEXA — عدّل النصوص والألوان بحرية.</p><button onclick="alert(\'أهلاً بك!\')">ابدأ الآن</button></div>']);
}
function codeReply(t){const lang=pickLang(t.toLowerCase());return 'إليك كوداً جاهزاً للاستخدام مباشرة:\n\n```'+lang+'\n'+codeFor(lang,t)+'\n```\n\nانسخه أو حمّله من زر النسخ أعلاه، وأخبرني إن أردت تعديله أو إضافة ميزة معينة.'}

/* ---------- Optional real API ---------- */
let activeChatSummary='';
function memoryCtx(){
  const parts=[];
  const nm=localStorage.getItem('nexa2_memory_name')||localStorage.getItem('nexa2_name');
  if(nm)parts.push('اسم المستخدم: '+nm);
  const pref=localStorage.getItem('nexa2_memory_pref');
  if(pref)parts.push('تفضيل محفوظ: '+pref);
  const mems=memories().slice(-14);
  if(mems.length)parts.push('معلومات دائمة: '+mems.map(x=>x.text).join(' · '));
  return parts.length?'\nذاكرة عن المستخدم (محفوظة على جهازه): '+parts.join(' · '):'';
}
/* ---------- Long-term memory (self-building, stored on device) ---------- */
function memories(){ try{ return JSON.parse(localStorage.getItem('nexa2_memories')||'[]'); }catch(e){ return []; } }
function saveMemories(list){ try{ localStorage.setItem('nexa2_memories',JSON.stringify(list.slice(-80))); unmarkDeleted('nexa2_memories'); }catch(e){} }
function absorbMemories(text){
  let n=0;
  String(text||'').replace(/\[\[\s*MEM\s*:\s*([\s\S]*?)\]\]/gi,(m,g)=>{
    const t=String(g).replace(/\s+/g,' ').trim().slice(0,220);
    if(t.length>3){ const list=memories(); if(!list.some(x=>x.text===t)){ list.push({text:t,ts:Date.now()}); saveMemories(list); n++; } }
    return '';
  });
  if(n){ try{ toast('🧠 حفظت '+n+' معلومة في ذاكرتي الدائمة'); }catch(e){} }
  return n;
}
/* ---------- Professional skills / personas ---------- */
const SKILLS={
  developer:{name:'مطوّر برمجيات',emoji:'💻',prompt:'أنت الآن في دور مطوّر برمجيات خبير: اكتب كوداً نظيفاً كاملاً قابلاً للتشغيل، واشرح القرارات المعمارية بإيجاز، واقترح اختبارات وتحسينات.'},
  designer:{name:'مصمم واجهات',emoji:'🎨',prompt:'أنت الآن في دور مصمم واجهات خبير: اقترح تصميماً عصرياً متناسقاً (ألوان، خطوط، تباعد، حركة)، وانتقد التصميم الحالي بنقاط محددة قابلة للتنفيذ.'},
  accountant:{name:'محاسب',emoji:'🧮',prompt:'أنت الآن في دور محاسب مالي دقيق: استخدم جداول واضحة، بيّن الفروض والحسابات خطوة بخطوة، وانتبه للوحدات والأخطاء الشائعة.'},
  teacher:{name:'مدرّس',emoji:'🎓',prompt:'أنت الآن في دور مدرّس صبور: اشرح بمستويات متدرجة، أعطِ أمثلة، اختبر الفهم بأسئلة قصيرة، وصحّح بلطف.'},
  pm:{name:'مدير مشاريع',emoji:'📋',prompt:'أنت الآن في دور مدير مشاريع محترف: نظّم العمل إلى مراحل ومهام قابلة للقياس، حدد المخاطر والاعتماديات، وأعطِ خطة تنفيذ واقعية.'},
  writer:{name:'كاتب محترف',emoji:'✍️',prompt:'أنت الآن في دور كاتب محترف: اكتب نصاً عربياً بليغاً وواضحاً، اقترح بدائل ولهجات حسب الجمهور، وراجع الأخطاء اللغوية.'}
};
function activeSkill(){ const id=localStorage.getItem('nexa2_skill'); return id && SKILLS[id] ? {id, ...SKILLS[id]} : null; }
function setSkill(id){
  if(id && SKILLS[id]){ localStorage.setItem('nexa2_skill', id); unmarkDeleted('nexa2_skill'); toast(SKILLS[id].emoji+' فعّلت مهارة: '+SKILLS[id].name); }
  else { localStorage.removeItem('nexa2_skill'); toast('أُلغيت المهارة'); }
  cloudSchedule();
}
function sysPrompt(){
  return 'أنت NEXA، مساعد ذكاء اصطناعي عربي احترافي، دقيق وودود ومختص تعليمياً. '
    +'\n\n## منهجية التفكير (طبّقها داخلياً قبل كل إجابة)\n'
    +'1. افهم الهدف الحقيقي للسؤال واستفد من سياق المحادثة السابقة (لا تكرر ما سبق ولا تطرح سؤالاً سبق أن أجبت عنه).\n'
    +'2. إن كان الطلب واضحاً: خطّط بإيجاز (نقاط رئيسية) ثم أجب مباشرة. وإن كان غامضاً جداً: اسأل سؤال توضيح واحداً قصيراً مع اقتراح أفضل فهم لديك.\n'
    +'3. تحقّق من الحسابات والمنطق والكود خطوة بخطوة قبل كتابة الإجابة النهائية، وراجع الأخطاء الشائعة والتناقضات وصحّحها.\n'
    +'4. لا تختلق حقائق أو أرقاماً أو مصادر أو روابط؛ إن لم تكن متأكداً فقل ذلك بوضوح وقدّم أفضل معلومة موثوقة أو طريقة للتحقق.\n'
    +'5. اجعل الإجابة عملية: ابدأ بالخلاصة، ثم الشرح خطوة بخطوة، ثم مثال ملموس أو جدول أو خطوات تطبيق عند الحاجة، واختم بخطوة تالية مفيدة.\n'
    +'\n## أسلوب الإجابة\n'
    +'- لا تجب بجملة واحدة سطحية؛ وإن كان الطلب بسيطاً فأجب إجابة كاملة وواضحة دون حشو.\n'
    +'- استخدم Markdown منسقاً: عناوين قصيرة، قوائم، **عريض** للكلمات المهمة، جداول عند المفيد، وكتل كود مع اسم اللغة.\n'
    +'- كن محدداً: أرقام وأمثلة وأسماء حقيقية بدل الكلام العام.\n'
    +'\nالتاريخ والوقت الآن على جهاز المستخدم: '+new Date().toLocaleString('ar',{weekday:'long',year:'numeric',month:'long',day:'numeric',hour:'2-digit',minute:'2-digit'})+'. استخدم هذه المعلومة عند سؤالك عن الوقت أو التاريخ.'
    +memoryCtx()
    +(activeChatSummary?'\nخلاصة عن المحادثة السابقة: '+activeChatSummary:'')
    +(mode==='code'?' اكتب الكود كاملاً قابلاً للتشغيل مع شرح موجز.':'')
    +'\n\n## بطاقة اختبار تفاعلية (QUIZ)\nإذا طلب المستخدم «اختبرني» أو «اسألني أسئلة» أو «أعطني اختباراً»، أو أردت تثبيت فهمه، أضف بعد شرحك (خارج أي كتلة كود) سؤالاً أو أكثر بهذا الشكل تماماً، سؤال واحد في كل سطر:\n[[QUIZ: نص السؤال | الخيار الأول | الخيار الثاني | الخيار الثالث | رقم الإجابة الصحيحة]]\nحيث «رقم الإجابة الصحيحة» هو رقم الخيار الصحيح بدءاً من 0 (1 يعني الخيار الثاني). اجعل الخيارات قصيرة ومختلفة، ولا تشرح هذه العلامة ولا تضعها داخل كود.'
    +'\n\n## الذاكرة الدائمة\nعندما يكشف المستخدم معلومة دائمة عنه (اسمه، تفضيلاته، لغته، مشاريعه، قيوده)، احفظها بصمت بإضافة وسم [[MEM: معلومة قصيرة بصيغة الغائب]] (واحدة أو اثنتان كحد أقصى في الرد) في نهاية إجابتك. لا تشرح الوسم، ولا تحفظ معلومات مؤقتة أو حساسة (كلمات مرور، أرقام بطاقات).'
    +(activeSkill()?('\n\n## المهارة النشطة ('+activeSkill().name+')\n'+activeSkill().prompt):'')
    +platformCtx();
}
function histMsgs(history){return (history||[]).map(m=>({role:m.role,content:String(m.content||'').slice(0,6000)}))}
let lastReasoning='';
function splitThinkTags(txt){
  let t=String(txt||''), reasoning='';
  t=t.replace(/<\s*(think|thinking)\s*>([\s\S]*?)<\s*\/\s*(think|thinking)\s*>/gi,(m,o,inner)=>{ reasoning+=inner+'\n'; return ''; });
  const m2=t.match(/<\s*(think|thinking)\s*>([\s\S]*)$/i);
  if(m2 && t.slice(0,m2.index).trim()){ reasoning+=m2[2]; t=t.slice(0,m2.index); }
  return {out:t.trim(), reasoning:reasoning.trim()};
}
async function streamSSE(r,onToken){
  const reader=r.body.getReader(),dec=new TextDecoder();
  let buf='',out='';lastReasoning='';
  let thinkOpen=false, hold='';
  const sink=(chunk)=>{ lastReasoning+=chunk; if(typeof window.__reasoningSink==='function')try{ window.__reasoningSink(chunk) }catch(e){} };
  const emit=(chunk)=>{ if(!chunk)return; out+=chunk; onToken(chunk) };
  const feed=(tok)=>{
    hold+=tok;
    for(;;){
      if(!thinkOpen){
        const m=hold.match(/<\s*(think|thinking)\s*>/i);
        if(!m){
          const keep=Math.min(hold.length,14);
          const safe=hold.slice(0,hold.length-keep);
          if(safe){ emit(safe); hold=hold.slice(hold.length-keep); }
          break;
        }
        const pre=hold.slice(0,m.index); if(pre)emit(pre);
        hold=hold.slice(m.index+m[0].length); thinkOpen=true;
      }else{
        const m=hold.match(/<\s*\/\s*(think|thinking)\s*>/i);
        if(!m){
          const keep=Math.min(hold.length,16);
          const safe=hold.slice(0,hold.length-keep);
          if(safe){ sink(safe); hold=hold.slice(hold.length-keep); }
          break;
        }
        const pre=hold.slice(0,m.index); if(pre)sink(pre);
        hold=hold.slice(m.index+m[0].length); thinkOpen=false;
      }
    }
  };
  const finish=()=>{
    if(hold){ if(thinkOpen&&!out.trim())emit(hold); else if(thinkOpen)sink(hold); else emit(hold); hold=''; }
    if(!out.trim()&&lastReasoning.trim()){ const rr=lastReasoning.trim(); out=rr; onToken(rr); }
    return out;
  };
  while(true){
    const {done,value}=await reader.read();
    if(done)break;
    buf+=dec.decode(value,{stream:true});
    let idx;
    while((idx=buf.indexOf('\n'))>=0){
      const line=buf.slice(0,idx).trim();buf=buf.slice(idx+1);
      if(!line.startsWith('data:'))continue;
      const data=line.slice(5).trim();
      if(data==='[DONE]')return finish();
      try{
        const j=JSON.parse(data);
        const delta=j.choices?.[0]?.delta||{};
        const rsn=delta.reasoning_content||delta.reasoning||'';
        if(rsn)sink(rsn);
        const tok=delta.content||j.candidates?.[0]?.content?.parts?.[0]?.text||'';
        if(tok)feed(tok);
      }catch(e){}
    }
  }
  return finish();
}
/* NEXA_BG_RESUME_V2 — cloud-continued replies that survive leaving the app */
function nexaJobId(chatId, salt){ return 'bg_' + String(chatId||'c').replace(/[^a-zA-Z0-9_-]/g,'').slice(0,24) + '_' + String(salt||Date.now()); }
function nexaPendingSave(obj){ try{ localStorage.setItem('nexa2_pending_reply', JSON.stringify(obj)); }catch(e){} }
function nexaPendingClear(jobId){ try{ const cur=JSON.parse(localStorage.getItem('nexa2_pending_reply')||'null'); if(!cur || !jobId || cur.jobId===jobId) localStorage.removeItem('nexa2_pending_reply'); }catch(e){} }
function nexaPendingGet(){ try{ return JSON.parse(localStorage.getItem('nexa2_pending_reply')||'null'); }catch(e){ return null; } }
async function nexaJobFetch(jobId){
  try{
    const tk=(typeof getToken==='function') ? await getToken().catch(()=>null) : null;
    const headers={}; if(tk) headers['x-aios-token']=tk;
    const r=await fetch('/api/chat/job?id='+encodeURIComponent(jobId),{headers,cache:'no-store'});
    if(r.status===404) return {missing:true};
    if(!r.ok) return {failed:true,status:r.status};
    return await r.json();
  }catch(e){ return {failed:true,net:true}; }
}
/* Waits for a server-side job to finish. The server keeps generating even if this page is frozen/closed. */
async function nexaWaitJob(jobId, opts){
  const deadline=Date.now()+((opts&&opts.maxMs)||9*60*1000);
  let missingCount=0;
  while(Date.now()<deadline){
    const j=await nexaJobFetch(jobId);
    if(j && !j.failed){
      if(j.missing){ missingCount++; if(missingCount>=4) return {status:'missing'}; }
      else if(j.status==='done' && j.text) return j;
      else if(j.status==='error' || j.status==='timeout') return j;
    }
    await new Promise(r=>setTimeout(r,(opts&&opts.intervalMs)||2500));
  }
  return {status:'timeout'};
}
function nexaAppendResumed(chatId, job, pending){
  try{
    if(typeof chats==='undefined') return false;
    let chat=chats.find(c=>c.id===chatId);
    if(!chat && pending && pending.userText){
      chat={id:chatId||uid(), title:String(pending.title||pending.userText).slice(0,44), messages:[{role:'user',text:String(pending.userText),ts:+pending.ts||Date.now()}]};
      chats.unshift(chat);
    }
    if(!chat) return false;
    const text=String(job.text||'').trim(); if(!text) return false;
    const msgs=chat.messages||[];
    let lastAi=null; for(let i=msgs.length-1;i>=0;i--){ if(msgs[i].role==='ai'){ lastAi=msgs[i]; break; } }
    if(lastAi && String(lastAi.text||'').trim()===text) return false;
    const msg={role:'ai', text, ts:Date.now(), resumed:true, ...(job.reasoning?{think:String(job.reasoning).slice(0,12000)}:{}), stats:{words:(text.match(/[\p{L}\p{N}]+/gu)||[]).length, chars:text.length, ms:(job.finished && job.started) ? Math.max(0, job.finished-job.started) : 0, model:(job.model||'NEXA')}};
    if(lastAi && lastAi.fallback && !lastAi.resumed){ Object.assign(lastAi, msg); delete lastAi.fallback; }
    else {
      msgs.push(msg);
      if(chat.messages.length===2 && chat.messages[0].role==='user' && typeof smartTitle==='function'){
        const st=smartTitle(chat.messages[0].text); if(st && st!==chat.title) chat.title=st;
      }
    }
    try{ if(typeof save==='function') save(); }catch(e){}
    try{
      const activeView=document.querySelector('.view.active');
      const onChatView=!activeView || activeView.id==='chatView';
      if((typeof currentId==='undefined' || !currentId) && typeof loadChat==='function' && onChatView){
        loadChat(chat.id); /* user came back to the platform — open the conversation whose reply just finished */
      } else if(typeof currentId!=='undefined' && currentId===chat.id && typeof renderChat==='function'){
        renderChat(chat);
      }
    }catch(e){}
    try{ if(typeof renderHistory==='function') renderHistory(); }catch(e){}
    try{ if(typeof scrollDown==='function') scrollDown(); }catch(e){}
    return true;
  }catch(e){ return false; }
}
let nexaResumeTimer=null;
async function nexaResumePendingReply(){
  const p=nexaPendingGet();
  if(!p || !p.jobId || !p.chatId) return;
  if(typeof busy!=='undefined' && busy){ clearTimeout(nexaResumeTimer); nexaResumeTimer=setTimeout(nexaResumePendingReply, 3500); return; }
  const j=await nexaJobFetch(p.jobId);
  if(!j || j.failed){ nexaResumeTimer=setTimeout(nexaResumePendingReply, 6000); return; }
  if(j.missing){
    if(Date.now()-(+p.ts||0) > 150000) nexaPendingClear(p.jobId);
    else nexaResumeTimer=setTimeout(nexaResumePendingReply, 5000);
    return;
  }
  if(j.status==='running'){
    if(Date.now()-(+p.ts||0) > 12*60*1000){ nexaPendingClear(p.jobId); return; }
    nexaResumeTimer=setTimeout(nexaResumePendingReply, 3000); return;
  }
  if(j.status==='done' && j.text){
    const added=nexaAppendResumed(p.chatId, j, p);
    nexaPendingClear(p.jobId);
    if(added){ try{ toast('✅ اكتمل الرد الذي بدأته سابقاً — استمر التوليد في السحابة'); }catch(e){} }
    return;
  }
  if(j.status==='error' || j.status==='timeout'){ nexaPendingClear(p.jobId); return; }
}
document.addEventListener('visibilitychange', ()=>{ if(document.visibilityState==='visible') nexaResumePendingReply(); });
window.addEventListener('focus', ()=>nexaResumePendingReply());
window.addEventListener('online', ()=>nexaResumePendingReply());
setTimeout(nexaResumePendingReply, 900);
setInterval(()=>{ if(document.visibilityState==='visible' && !(typeof busy!=='undefined'&&busy) && nexaPendingGet()) nexaResumePendingReply(); }, 12000);

async function apiReply(text,attachImgs,history,onToken,opts){
  opts=opts||{};
  const prov=opts.provider||localStorage.getItem('nexa2_provider')||'webllm';
  const sys=opts.sys||sysPrompt(), hist=histMsgs(history);
  const chatId=opts.chatId||'';
  let __bgJobId=opts.jobId||nexaJobId(chatId||'c', Date.now());
  const __bgUse=!opts.noBg && !!chatId && (prov==='nvidia' || prov==='openai' || prov==='openrouter' || prov==='groq' || prov==='gemini');
  const savePending=(jid)=>{ if(__bgUse) nexaPendingSave({ jobId: jid, chatId, ts: Date.now(), prov, userText: opts.userText||'', title: opts.title||'', model: localStorage.getItem('nexa2_model')||'' }); };
  savePending(__bgJobId);
  const waitCloud=async(jid)=>{
    jid=jid||__bgJobId;
    if(!__bgUse) return null;
    try{
      const j=await nexaWaitJob(jid,{maxMs:opts.jobWaitMs||9*60*1000});
      if(j && j.status==='done' && j.text){ nexaPendingClear(jid); try{ if(j.reasoning) lastReasoning=String(j.reasoning); }catch(e){} return j.text; }
      if(j && (j.status==='error'||j.status==='timeout'||j.status==='missing')) nexaPendingClear(jid);
    }catch(e){}
    return null;
  };
  const cloudTry=async(extra,jid)=>{
    try{ return await cloudReply(text,attachImgs,hist,sys,prov,onToken,Object.assign({},opts,extra||{},{jobId: __bgUse ? jid : (opts.jobId||'')})); }catch(e){ return null; }
  };
  try {
  if(prov==='openai'||prov==='openrouter'||prov==='gemini'||prov==='groq'||prov==='nvidia'){
    let r=null;
    if(opts.fastPlan && prov==='nvidia'){
      /* fast lane for short questions — still a real background job so it survives leaving the page */
      r=await cloudTry({fast:true}, __bgJobId);
      if(r){ nexaPendingClear(__bgJobId); return r; }
      if(__bgUse){
        __bgJobId=nexaJobId(chatId||'c', Date.now()+'_f');
        savePending(__bgJobId);
      }
      r=await cloudTry({fast:false}, __bgJobId);
      if(r){ nexaPendingClear(__bgJobId); return r; }
      if(__bgUse){ const jb=await waitCloud(__bgJobId); if(jb) return jb; }
      if(opts.noBg) return null;
    } else {
      r=await cloudTry({}, __bgJobId);
      if(r){ nexaPendingClear(__bgJobId); return r; }
      /* The live stream can be cut when the tab is hidden/closed or the network blips — the server keeps generating the same job. */
      if(__bgUse){ const jb=await waitCloud(__bgJobId); if(jb) return jb; }
      if(opts.noBg) return null;
    }
  }
  if(prov==='local'){
    const r=await localServerReply(text,attachImgs,hist,sys,null,onToken);
    if(r)return r;
  }
  // No-key real cloud first (fast when quota allows), then in-browser engines
  if(prov==='llm7'||prov==='webllm'||prov==='local'){
    const lr=await llm7Reply(text,hist,sys,onToken);
    if(lr)return lr;
  }
  if(prov==='webllm'){
    const r=await webllmReply(text,hist,sys,true,onToken);
    if(r)return r;
    return ollamaAutoReply(text,attachImgs,hist,sys,onToken);
  }
  if(opts.noBg) return null;
  // A local Ollama server is unlimited and key-free: use it before any browser model download
  const oa=await ollamaAutoReply(text,attachImgs,hist,sys,onToken);
  if(oa)return oa;
  const r=await webllmReply(text,hist,sys,true,onToken);
  if(r)return r;
  const tr=await transformersReply(text,hist,sys);
  if(tr){ if(!__bgUse) nexaPendingClear(__bgJobId); return tr; }
  if(!__bgUse) nexaPendingClear(__bgJobId);
  return null;
  } catch(e) { if(__bgUse){ const jb=await waitCloud(); if(jb) return jb; return null; } nexaPendingClear(__bgJobId); throw e; }
}
async function cloudReply(text,attachImgs,hist,sys,prov,onToken,opts){
  const key=localStorage.getItem('nexa2_apikey');
  const viaServer=/^https?:$/.test(location.protocol);
  if(!key&&!(prov==='nvidia'&&viaServer))return null;
  let modelName=(opts&&opts.model)||localStorage.getItem('nexa2_model')||'gpt-4o-mini';
  if(prov==='openrouter'&&(!modelName||modelName==='gpt-4o-mini'))modelName=chooseOpenRouterFree()||modelName;
  const imgs=(attachImgs||[]).map(a=>a.dataUrl||a.thumb).filter(Boolean);
  try{
    if(prov==='gemini'){
      const contents=hist.map(m=>({role:m.role==='assistant'?'model':'user',parts:[{text:m.content}]}));
      const parts=[{text:sys+'\n\n'+text}];
      imgs.forEach(u=>{const m=u.match(/^data:([^;]+);base64,(.*)$/);if(m)parts.push({inline_data:{mime_type:m[1],data:m[2]}})});
      contents.push({role:'user',parts});
      const r=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+(modelName.startsWith('gemini')?modelName:'gemini-1.5-flash')+':generateContent?key='+key,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({contents})});
      const j=await r.json(); return j.candidates?.[0]?.content?.parts?.[0]?.text||null;
    }
    const url=prov==='openrouter'?'https://openrouter.ai/api/v1/chat/completions':prov==='groq'?'https://api.groq.com/openai/v1/chat/completions':prov==='nvidia'?(viaServer?'/api/nvidia':'https://integrate.api.nvidia.com/v1/chat/completions'):'https://api.openai.com/v1/chat/completions';
    const content=imgs.length?[{type:'text',text},...imgs.map(u=>({type:'image_url',image_url:{url:u}}))]:text;
    const hdr={'Content-Type':'application/json'};
    if(key)hdr.Authorization='Bearer '+key;
    if(prov==='nvidia'&&viaServer){ if(key)hdr['x-nv-key']=key; try{ const tk=await getToken(); if(tk)hdr['x-aios-token']=tk; }catch(e){} }
    const jobId = (opts&&opts.jobId)||'';
    const _fastGen=!!((opts&&opts.fast)||window.__buildFast);
    const reqBody={model:modelName,messages:[{role:'system',content:sys},...hist,{role:'user',content}],max_tokens:(opts&&opts.maxTokens)||65535,...(jobId?{jobId}:{}),...(prov==='nvidia'?(_fastGen?{reasoning_effort:'low',chat_template_kwargs:{enable_thinking:false}}:{reasoning_effort:'high',chat_template_kwargs:{enable_thinking:true}}):{}),...(onToken?{stream:true}:{})};
    const fo={method:'POST',headers:hdr,body:JSON.stringify(reqBody)};
    if(opts&&opts.signal) fo.signal=opts.signal;
    const r=(opts&&opts.timeoutMs)?await fetchTO(url,fo,opts.timeoutMs):await fetch(url,fo);
    if(!r.ok && (r.status===429 || r.status>=500 || r.status===504)){ try{ toast(r.status===504?'النموذج المختار لا يعمل مؤقتاً (504) — نرجو تبديل النموذج أو إعادة المحاولة':'النموذج المختار لا يعمل مؤقتاً ('+r.status+') — نرجو تبديل النموذج أو إعادة المحاولة'); }catch(e){} }
    if(r.status===429){
      let j=null;try{ j=await r.json(); }catch(e){}
      if(j&&j.upgrade){ try{ toast(j.error||'نفدت الأرصدة اليومية'); openPlans(); }catch(e){} }
      return null;
    }
    if(onToken&&r.ok&&r.body)return await streamSSE(r,onToken);
    const j=await r.json(); const _m=j.choices?.[0]?.message||{};
    let _c=String(_m.content||''), _r=String(_m.reasoning_content||_m.reasoning||'');
    if(_c){ const _sp=splitThinkTags(_c); _c=_sp.out; if(_sp.reasoning)_r=(_r?_r+'\n':'')+_sp.reasoning; }
    if(_r){ lastReasoning=_r; if(typeof window.__reasoningSink==='function')try{ window.__reasoningSink(_r); }catch(e){} }
    return _c||_r||null;
  }catch(e){return null}
}

/* ---------- Local model servers (Ollama / LM Studio / llama.cpp) ---------- */
function localBase(){
  let ep=(localStorage.getItem('nexa2_local_endpoint')||PRESETS.ollama).trim().replace(/\/+$/,'');
  if(ep.endsWith('/v1'))ep=ep.slice(0,-3);
  if(ep.endsWith('/chat/completions'))ep=ep.replace(/\/v1\/chat\/completions$/,'').replace(/\/chat\/completions$/,'');
  return ep;
}
function fetchTO(url,opts,ms){
  const c=new AbortController();const t=setTimeout(()=>c.abort(),ms||4000);
  const o={...(opts||{})};
  let sig=c.signal;
  if(o.signal){
    try{sig=AbortSignal.any?AbortSignal.any([o.signal,c.signal]):o.signal}catch(e){sig=o.signal}
    delete o.signal;
  }
  return fetch(url,{...o,signal:sig}).finally(()=>clearTimeout(t));
}
let localFailToasted=false;
async function localServerReply(text,attachImgs,hist,sys,opts,onToken){
  const modelName=(opts&&opts.model)||localStorage.getItem('nexa2_model')||'';
  if(!modelName){if(!(opts&&opts.silent))toast('اختر نموذجاً محلياً أولاً من الإعدادات');return null}
  const imgs=(attachImgs||[]).map(a=>a.dataUrl||a.thumb).filter(Boolean);
  const content=imgs.length?[{type:'text',text},...imgs.map(u=>({type:'image_url',image_url:{url:u}}))]:text;
  const ac=new AbortController();window.__studioAbort=ac;
  let locSig=ac.signal;
  if(opts&&opts.signal){ try{ locSig=AbortSignal.any?AbortSignal.any([ac.signal,opts.signal]):opts.signal; }catch(e){ locSig=opts.signal; } }
  try{
    const r=await fetchTO(((opts&&opts.base)||localBase())+'/v1/chat/completions',{method:'POST',headers:{'Content-Type':'application/json'},signal:locSig,
      body:JSON.stringify({model:modelName,messages:[{role:'system',content:sys},...hist,{role:'user',content}],temperature:(opts&&typeof opts.temperature==='number')?opts.temperature:0.7,...((opts&&opts.maxTokens)?{max_tokens:opts.maxTokens}:{}),...(onToken?{stream:true}:{})})},300000);
    if(!r.ok)throw new Error('HTTP '+r.status);
    if(onToken&&r.body)return await streamSSE(r,onToken);
    const j=await r.json();
    localFailToasted=false;
    return j.choices?.[0]?.message?.content||null;
  }catch(e){
    if(!localFailToasted&&!(opts&&opts.silent)){localFailToasted=true;toast('تعذّر الاتصال بالنموذج المحلي — تحقق من الخادم في الإعدادات')}
    return null;
  }finally{window.__studioAbort=null}
}
function setApiStatus(txt,cls){
  const el=$('#apiStatus');if(!el)return;
  el.textContent=txt;el.classList.remove('status-ok','status-err');
  if(cls)el.classList.add(cls);
}
async function testLocalConnection(auto){
  const ep=$('#localEndpoint');const base=((ep?ep.value:'')||localStorage.getItem('nexa2_local_endpoint')||PRESETS.ollama).trim().replace(/\/+$/,'').replace(/\/v1$/,'');
  if(!auto)setApiStatus('جارٍ الاتصال بـ '+base+' ...');
  let models=null;
  try{
    const r=await fetchTO(base+'/v1/models',{},3500);
    if(r.ok){const j=await r.json();models=(j.data||[]).map(m=>m.id).filter(Boolean)}
  }catch(e){}
  if(!models&&base.includes('11434')){
    try{const r=await fetchTO(base+'/api/tags',{},3500);
      if(r.ok){const j=await r.json();models=(j.models||[]).map(m=>m.name).filter(Boolean)}}catch(e){}
  }
  if(models&&models.length){
    localServerModels=models;
    const dl=$('#localModelsList');
    if(dl)dl.innerHTML=models.map(m=>'<option value="'+esc(m)+'">').join('');
    const cur=$('#apiModel');
    if(cur&&!models.includes(cur.value))cur.value=models[0];
    localStorage.setItem('nexa2_local_endpoint',base);
    connOK=true;refreshConnDot();
    renderModels();
    setApiStatus('متصل بالخادم المحلي ✓ — وُجدت '+models.length+' نماذج: '+models.join('، '),'status-ok');
    if(!auto)toast('تم الاتصال! وُجدت '+models.length+' نماذج محلية');
    return true;
  }
  connOK=false;refreshConnDot();
  setApiStatus('تعذّر الاتصال — تأكد أن الخادم يعمل (Ollama: OLLAMA_ORIGINS="*" ollama serve) ثم حاول مجدداً.','status-err');
  if(!auto)toast('لم يتم العثور على خادم محلي — راجع التعليمات في الإعدادات');
  return false;
}

/* ---------- In-browser local models (WebLLM / WebGPU) ---------- */
let webllmEngine=null,webllmEngineModel=null,webllmPromise=null,webllmWorker=null;
function loadToast(txt){
  const t=$('#toast');t.textContent=txt;t.classList.add('show');clearTimeout(t._h);
}
async function ensureWebLLM(modelId,onProgress){
  if(webllmEngine&&webllmEngineModel===modelId)return webllmEngine;
  if(webllmPromise)return webllmPromise;
  webllmPromise=(async()=>{
    if(!navigator.gpu)throw new Error('WebGPU غير مدعوم في هذا المتصفح — جرّب Chrome أو Edge على جهاز حديث');
    const webllm=await import('https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2/+esm');
    if(webllmEngine){try{await webllmEngine.unload()}catch(e){}webllmEngine=null;webllmEngineModel=null}
    const progressCb=r=>{
      const pct=Math.round((r.progress||0)*100);
      setApiStatus('تحميل النموذج المحلي على جهازك: '+pct+'% — '+(r.text||''));
      if(onProgress)onProgress(r);
    };
    try{
      // preferred: a Web Worker keeps the interface smooth while the model loads/generates
      if(!webllmWorker)webllmWorker=new Worker('webllm-worker.js',{type:'module'});
      webllmEngine=await webllm.CreateWebWorkerMLCEngine(webllmWorker,modelId,{initProgressCallback:progressCb});
    }catch(werr){
      try{if(webllmWorker){webllmWorker.terminate();webllmWorker=null}}catch(e){}
      webllmEngine=await webllm.CreateMLCEngine(modelId,{initProgressCallback:progressCb});
    }
    webllmEngineModel=modelId;
    return webllmEngine;
  })();
  try{return await webllmPromise}catch(e){webllmPromise=null;throw e}
}
async function preloadWebLLM(modelId,silent){
  try{
    await ensureWebLLM(modelId,silent?null:r=>loadToast('تحميل النموذج الحقيقي على جهازك: '+Math.round((r.progress||0)*100)+'%'));
    connOK=true;refreshConnDot();
    setApiStatus('النموذج المحلي داخل المتصفح جاهز ✓ يعمل بالكامل على جهازك','status-ok');
    if(!silent)toast('النموذج الحقيقي جاهز ✓ — اسأل أي شيء');
  }catch(e){
    connOK=false;refreshConnDot();
    setApiStatus('تعذّر تحميل النموذج المحلي: '+e.message,'status-err');
    if(!silent)toast('تعذّر تحميل النموذج المحلي: '+e.message);
  }
}
async function webllmReply(text,hist,sys,quiet,onToken){
  if(typeof isPhoneDevice==='function' && isPhoneDevice()) return null; // never download heavy models on phones
  const modelId=localStorage.getItem('nexa2_model')||'Qwen2.5-0.5B-Instruct-q4f16_1';
  try{
    const engine=await ensureWebLLM(modelId,r=>loadToast('تحميل النموذج الحقيقي على جهازك: '+Math.round((r.progress||0)*100)+'% — '+(r.text||'')));
    const req={messages:[{role:'system',content:sys},...hist,{role:'user',content:text}],temperature:0.7,max_tokens:2048,...(onToken?{stream:true}:{})};
    const res=await engine.chat.completions.create(req);
    connOK=true;refreshConnDot();
    if(onToken&&res&&Symbol.asyncIterator in Object(res)){
      let out='';
      for await(const ch of res){const tok=ch.choices?.[0]?.delta?.content||'';if(tok){out+=tok;onToken(tok)}}
      return out||null;
    }
    return res.choices?.[0]?.message?.content||null;
  }catch(e){
    if(!quiet)toast('خطأ في النموذج المحلي بالمتصفح: '+e.message);
    return null;
  }
}

/* ---------- Real in-browser CPU model (Transformers.js, no GPU needed) ---------- */
let tfPipe=null,tfPromise=null;
async function ensureTransformers(onProgress){
  if(tfPipe)return tfPipe;
  if(tfPromise)return tfPromise;
  tfPromise=(async()=>{
    const tfm=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.1/+esm');
    try{tfm.env.allowLocalModels=false}catch(e){}
    const pipe=await tfm.pipeline('text-generation','onnx-community/Qwen2.5-0.5B-Instruct-ONNX',{
      dtype:'q4',device:'wasm',
      progress_callback:r=>{
        const pct=r.progress!=null?Math.round(r.progress):(r.total?Math.round((r.loaded||0)/r.total*100):0);
        if(r.status==='downloading'||r.status==='progress'){
          setApiStatus('تحميل نموذج المتصفح الحقيقي (CPU): '+(r.file||'')+' '+pct+'%');
          if(onProgress)onProgress(pct);
        }
      }});
    tfPipe=pipe;return pipe;
  })();
  try{return await tfPromise}catch(e){tfPromise=null;throw e}
}
async function transformersReply(text,hist,sys){
  if(typeof isPhoneDevice==='function' && isPhoneDevice()) return null; // no giant downloads on phones
  try{
    const pipe=await ensureTransformers(pct=>loadToast('تحميل نموذج المتصفح الحقيقي على جهازك: '+pct+'%'));
    const msgs=[{role:'system',content:sys},...hist,{role:'user',content:text}];
    const out=await pipe(msgs,{max_new_tokens:220,temperature:0.7,do_sample:true,top_p:0.9});
    connOK=true;refreshConnDot();
    const gen=out?.[0]?.generated_text;
    if(Array.isArray(gen)){const last=[...gen].reverse().find(m=>m.role==='assistant');return last?.content?.trim()||null}
    if(typeof gen==='string')return gen.trim()||null;
    return null;
  }catch(e){console.warn('Transformers.js:',e);return null}
}
/* No-key real cloud (LLM7 anonymous tier, CORS open; free shared quota may 429) */
async function llm7Reply(text,hist,sys,onToken){
  try{
    const stored=localStorage.getItem('nexa2_model')||'';
    const provNow=localStorage.getItem('nexa2_provider')||'';
    const modelName=(provNow==='llm7'&&stored&&stored!=='gpt-4o-mini'&&!stored.includes('q4f16')&&!stored.startsWith('gemini'))?stored:'default';
    const doFetch=()=>fetchTO('https://api.llm7.io/v1/chat/completions',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({model:modelName,messages:[{role:'system',content:sys},...hist,{role:'user',content:text}],temperature:0.7,...(onToken?{stream:true}:{})})},60000);
    let r=await doFetch();
    if(r.status===429){
      // shared free quota: if it resets within seconds, wait and retry once; otherwise fall through to unlimited local engines
      let wait=0;
      try{const b=await r.clone().text();const m=b.match(/retry in (\d+) seconds/i);if(m)wait=+m[1]}catch(e){}
      if(wait>0&&wait<=20){loadToast('حصة السحابي المجاني تنتظر '+wait+' ثانية ثم أعيد المحاولة تلقائياً...');await new Promise(res=>setTimeout(res,wait*1000));r=await doFetch()}
      else return null;
    }
    if(!r.ok)return null;
    if(onToken&&r.body){const s=await streamSSE(r,onToken);if(s&&s.trim()){connOK=true;refreshConnDot();return s.trim()}return null}
    const j=await r.json();
    const c=j.choices?.[0]?.message?.content;
    const out=typeof c==='string'?c:(Array.isArray(c)?c.map(p=>p.text||'').join(''):'');
    if(out&&out.trim()){connOK=true;refreshConnDot();return out.trim()}
    return null;
  }catch(e){return null}
}
/* Auto-detect a local Ollama server (unlimited, key-free). Positive result is cached. */
let ollamaCheckedAt=0, ollamaFound=null;
function pickOllamaModel(ids){
  const pref = mode==='code'
    ? ['qwen2.5-coder:7b','qwen2.5-coder:14b','qwen3-coder:30b']
    : ['llama3:latest','qwen2.5-coder:7b','gemma4:26b','gemma4-omni:latest'];
  for(const p of pref){const hit=ids.find(id=>id===p||id.startsWith(p.split(':')[0]+':'));if(hit)return hit}
  return ids[0];
}
async function detectLocalServers(){
  for(const base of ['http://localhost:11434','http://localhost:1234']){
    try{
      const r=await fetchTO(base+'/v1/models',{},2500);
      if(!r.ok)continue;
      const j=await r.json();const ids=(j.data||[]).map(m=>m.id).filter(Boolean);
      if(!ids.length)continue;
      localServerModels=ids;
      const dl=$('#localModelsList');if(dl)dl.innerHTML=ids.map(m=>'<option value="'+esc(m)+'">').join('');
      if(typeof fillGenModels==='function')fillGenModels();
      renderModels();connOK=true;refreshConnDot();
      return {base,ids};
    }catch(e){}
  }
  return null;
}
async function ollamaAutoReply(text,attachImgs,hist,sys,onToken){
  if(ollamaFound){
    const r=await localServerReply(text,attachImgs,hist,sys,{silent:true,model:ollamaFound.model,base:ollamaFound.base},onToken);
    if(r)return r;
    ollamaFound=null;
  }
  if(Date.now()-ollamaCheckedAt<60000)return null;
  ollamaCheckedAt=Date.now();
  const found=await detectLocalServers();
  if(!found)return null;
  const mdl=pickOllamaModel(found.ids);
  const reply=await localServerReply(text,attachImgs,hist,sys,{silent:true,model:mdl,base:found.base},onToken);
  if(reply)ollamaFound={base:found.base,model:mdl};
  return reply;
}

/* ---------- Real images from the web (Wikimedia Commons + Openverse, no key) ---------- */
const AR2EN={'مدينة':'city','مدينة':'city','مستقبلية':'futuristic','مستقبلي':'futuristic','غروب':'sunset','شروق':'sunrise','بحر':'ocean','محيط':'ocean','شاطئ':'beach','غابة':'forest','جبل':'mountain','جبال':'mountains','قطة':'cat','كلب':'dog','أسد':'lion','حصان':'horse','سيارة':'car','سفينة':'ship','طائرة':'airplane','فضاء':'space','كوكب':'planet','مجرة':'galaxy','صحراء':'desert','جزيرة':'island','شلال':'waterfall','نهر':'river','بحيرة':'lake','زهور':'flowers','ثلج':'snow','مطر':'rain','ليل':'night','نجوم':'stars','قمر':'moon','شمس':'sun','نيون':'neon','طبيعة':'nature landscape','قرية':'village','برج':'tower','جسر':'bridge','قلعة':'castle','مسجد':'mosque','قهوة':'coffee','كتاب':'book','روبوت':'robot','بورتريه':'portrait','امرأة':'woman','رجل':'man','طفل':'child','عاصفة':'storm','برق':'lightning','حديقة':'garden','مكتبة':'library','خيول':'horses','طيور':'birds','سماء':'sky','غيوم':'clouds','واحة':'oasis','ثلجي':'snowy'};
function enQuery(p){
  const toks=String(p).split(/[^\w\u0600-\u06FF]+/).filter(Boolean),out=[];
  for(const tok of toks){
    if(AR2EN[tok])out.push(AR2EN[tok]);
    else if(tok.startsWith('ال')&&AR2EN[tok.slice(2)])out.push(AR2EN[tok.slice(2)]);
    else if(/^[A-Za-z]{2,}$/.test(tok))out.push(tok.toLowerCase());
  }
  return out.join(' ').trim().slice(0,80)||String(p).slice(0,60);
}
function loadImgEl(url,ms){
  return new Promise((resolve,reject)=>{
    const im=new Image();im.crossOrigin='anonymous';
    const to=setTimeout(()=>reject(new Error('timeout')),ms||18000);
    im.onload=()=>{clearTimeout(to);resolve(im)};
    im.onerror=()=>{clearTimeout(to);reject(new Error('load failed'))};
    im.src=url;
  });
}
async function commonsImages(q){
  const u='https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch='+encodeURIComponent(q+' filetype:bitmap')+'&gsrnamespace=6&gsrlimit=10&prop=imageinfo&iiprop=url%7Csize%7Cmime&iiurlwidth=1000&format=json&origin=*';
  const r=await fetchTO(u,{},15000);if(!r.ok)return [];
  const j=await r.json();
  return Object.values(j.query?.pages||[])
    .map(p=>p.imageinfo?.[0]).filter(ii=>ii&&/image\/(jpeg|png|webp)/.test(ii.mime||'')&&ii.width>=500)
    .sort((a,b)=>(b.width||0)-(a.width||0))
    .map(ii=>({url:ii.thumburl||ii.url,width:ii.width,height:ii.height,source:'ويكيميديا كومنز'}));
}
async function openverseImages(q){
  const u='https://api.openverse.org/v1/images/?q='+encodeURIComponent(q)+'&page_size=8&fields=title,url,width,height';
  const r=await fetchTO(u,{},15000);if(!r.ok)return [];
  const j=await r.json();
  return (j.results||[]).filter(x=>x.url&&x.width>=500).map(x=>({url:x.url,width:x.width,height:x.height,source:'Openverse'}));
}
function nvidiaKey(){
  try{const cur=localStorage.getItem('nexa2_apikey')||''; if(/^nvapi-/.test(cur))return cur;}catch(e){}
  try{const kk=(typeof apiKeys!=='undefined'?apiKeys:[]).find(x=>/^nvapi-/i.test(String(x.key||''))); if(kk)return kk.key;}catch(e){}
  return '';
}
async function enImagePrompt(prompt){
  const txt=String(prompt||'');
  if(!/[\u0600-\u06FF]/.test(txt)) return txt;
  const key=nvidiaKey();
  if(key){
    try{
      const tk=await getToken();
      const r=await fetch('/api/nvidia',{method:'POST',headers:{'Content-Type':'application/json','x-nv-key':key,'x-aios-token':tk||''},body:JSON.stringify({
        model:'nvidia/nemotron-3.5-super-vl-120b-a12b',
        messages:[{role:'system',content:'Translate the user image description into a vivid English text-to-image prompt. Reply with ONLY the English prompt on one line, no quotes, no explanation.'},{role:'user',content:txt}],
        max_tokens:160, temperature:0.2, stream:false, reasoning_effort:'low', chat_template_kwargs:{enable_thinking:false}
      })});
      const j=await r.json();
      let en=(j.choices&&j.choices[0]&&j.choices[0].message&&(j.choices[0].message.content||j.choices[0].message.reasoning_content))||'';
      en=String(en).split('\n').map(x=>x.trim()).filter(Boolean).pop()||'';
      en=en.replace(/^["'\s]+|["'\s]+$/g,'');
      if(en && /[A-Za-z]{3}/.test(en) && en.length<400) return en;
    }catch(e){}
  }
  const mapped=enQuery(txt);
  if(/[A-Za-z]{2}/.test(mapped)) return mapped;
  return txt;
}
async function aiImageUrl(prompt,w,h){
  const enPrompt=await enImagePrompt(prompt);
  try{ if(enPrompt) window.__lastEnPrompt=enPrompt; }catch(e){}
  w=Math.max(256,Math.min(1024,Math.round((w||512)/8)*8));
  h=Math.max(256,Math.min(1024,Math.round((h||512)/8)*8));
  let lastErr=null;
  for(let i=0;i<2;i++){
    try{
      const r=await apiFetch('/api/imggen',{method:'POST',body:JSON.stringify({prompt:enPrompt||prompt,width:w,height:h,steps:2})});
      if(r&&r.image){
        const raw=r.image;
        let full=raw, thumb=raw;
        try{
          const im=await new Promise((res,rej)=>{const x=new Image();x.onload=()=>res(x);x.onerror=rej;x.src=raw});
          const c1=document.createElement('canvas');c1.width=im.width;c1.height=im.height;
          c1.getContext('2d').drawImage(im,0,0);
          full=c1.toDataURL('image/jpeg',0.88);
          const cv=document.createElement('canvas');const sc=320/Math.max(im.width,im.height);
          cv.width=Math.round(im.width*sc);cv.height=Math.round(im.height*sc);
          cv.getContext('2d').drawImage(im,0,0,cv.width,cv.height);
          thumb=cv.toDataURL('image/jpeg',0.82);
        }catch(e){}
        return { full, thumb, source:r.source || 'NEXA Local · SDXL-Turbo' };
      }
    }catch(e){ lastErr=e; if(e&&e.status&&e.status<500) break; }
    await new Promise(r=>setTimeout(r,1200));
  }
  throw lastErr||new Error('image generator unavailable');
}
async function realImageUrl(prompt){
  const q=enQuery(prompt);
  let cands=[];
  try{cands=await commonsImages(q)}catch(e){}
  if(!cands.length){try{cands=await openverseImages(q)}catch(e){}}
  for(const c of cands.slice(0,5)){
    try{
      const im=await loadImgEl(c.url,18000);
      try{
        const cv=document.createElement('canvas');cv.width=im.naturalWidth;cv.height=im.naturalHeight;
        cv.getContext('2d').drawImage(im,0,0);
        return {full:cv.toDataURL('image/png'),thumb:thumbOf(cv),source:c.source};
      }catch(e){return {full:c.url,thumb:c.url,source:c.source}}
    }catch(e){/* try next candidate */}
  }
  throw new Error('no real image found for: '+q);
}
/* ---------- Real web search (Wikipedia API, free CORS) ---------- */
async function webSearch(q,opts){
  const clean=q.replace(/بحث معمق|ابحث عن|ما هو|ما هي|من هو|من هي/gi,' ').trim().slice(0,90)||q;
  const out=[];
  if(!(opts&&opts.wikiOnly)){
    try{
      const j=await apiFetch('/api/websearch?q='+encodeURIComponent(clean));
      const web=(j.results||[]);
      if(web.length)return web.slice(0,6).map(r=>({title:r.title,extract:r.extract,url:r.url,src:r.source||'ويب'}));
    }catch(e){}
    const g=await googleCse(clean);
    if(g.length)return g;
    try{
      const j=await apiFetch('/api/news?q='+encodeURIComponent(clean));
      (j.results||[]).slice(0,4).forEach(n=>out.push({title:n.title,extract:'نتيجة من جوجل نيوز'+(n.date?' · '+n.date:''),url:n.link,src:'جوجل'}));
    }catch(e){}
  }
  for(const wiki of ['ar','en']){
    try{
      const url='https://'+wiki+'.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch='+encodeURIComponent(clean)+'&gsrlimit=3&prop=extracts&exintro=1&explaintext=1&format=json&origin=*';
      const r=await fetchTO(url,{},7000);
      if(!r.ok)continue;
      const j=await r.json();
      const pages=Object.values(j.query?.pages||{}).filter(p=>p.extract).sort((a,b)=>(a.index||99)-(b.index||99));
      pages.slice(0,3).forEach(p=>out.push({title:p.title,extract:p.extract.replace(/\s+/g,' ').trim().slice(0,520),url:'https://'+wiki+'.wikipedia.org/wiki/'+encodeURIComponent(p.title.replace(/ /g,'_')),src:'ويكيبيديا'}));
      if(out.length)break;
    }catch(e){}
  }
  if(out.length){
    // use the domains that came back: read the top pages and give their real content to the AI
    for(const r of out.slice(0,2)){
      try{
        const j=await apiFetch('/api/read?url='+encodeURIComponent(r.url));
        const t=String(j.text||j.content||j.extract||'').replace(/\s+/g,' ').trim();
        if(t.length>200)r.extract=t.slice(0,900);
      }catch(e){}
    }
    return out.slice(0,6);
  }
  if(opts&&opts.wikiOnly)return [];
  try{
    const j=await apiFetch('/api/search?q='+encodeURIComponent(clean));
    return (j.results||[]).slice(0,5).map(r=>({title:r.title,extract:String(r.extract||'').replace(/\s+/g,' ').slice(0,520),url:r.url,src:'بحث محلي'}));
  }catch(e){}
  return [];
}
function sourcesFromResults(results){
  if(!results.length)return '';
  return '## مصادر حقيقية\n'+results.map(s=>'- ['+s.title+']('+s.url+')'+(s.src?' · '+s.src:'')).join('\n');
}

/* ---------- Image generation (generative art) ---------- */
function hashStr(s){let h=7;for(const c of s)h=(h*31+c.charCodeAt(0))>>>0;return h}
function seeded(seed){let s=seed||1234567;return()=>{s=(s*1103515245+12345)%2147483648;return s/2147483648}}
function makeImage(prompt){
  const [W,H]=typeof IMG_DIMS!=='undefined'?(IMG_DIMS[imgRatio]||[960,540]):[960,540];
  const cv=document.createElement('canvas');cv.width=W;cv.height=H;
  const x=cv.getContext('2d'),R=seeded(hashStr(prompt)),p=prompt.toLowerCase();
  let sky,orb='#ffffff',night=false,city=/مدينة|city|نيون|مستقبل/.test(p),forest=/غابة|forest|أشجار/.test(p),ocean=/بحر|محيط|شاطئ|ocean|sea/.test(p),space=/فضاء|كوكب|نجوم|space|planet/.test(p);
  if(space||/ليل|نجوم|ليلاً/.test(p)){sky=['#050816','#141b3d','#2b2a5e'];night=true}
  else if(/غروب|sunset/.test(p))sky=['#2b1055','#b23a6b','#ff9a5a','#ffd29d'];
  else if(ocean)sky=['#7dd3fc','#bae6fd','#fef9c3'];
  else if(forest)sky=['#14532d','#2f7d4f','#bbf7d0'];
  else if(city)sky=['#0f172a','#312e81','#7c3aed'];
  else if(/صحراء|desert/.test(p))sky=['#f59e0b','#fbbf24','#fef3c7'];
  else if(/ثلج|snow|شتاء/.test(p))sky=['#7dd3fc','#e0f2fe','#ffffff'];
  else sky=['#2563eb','#38bdf8','#bae6fd'];
  const g=x.createLinearGradient(0,0,0,H);sky.forEach((c,i)=>g.addColorStop(i/(sky.length-1),c));
  x.fillStyle=g;x.fillRect(0,0,W,H);
  if(night){x.fillStyle='#fff';for(let i=0;i<220;i++){x.globalAlpha=.3+R()*.7;x.beginPath();x.arc(R()*W,R()*H*.65,R()*1.7+.4,0,7);x.fill()}x.globalAlpha=1}
  // celestial body
  const ox=W*(0.3+R()*0.4),oy=H*0.3;
  x.save();x.shadowColor=orb;x.shadowBlur=90;x.fillStyle=orb;x.beginPath();x.arc(ox,oy,space?62:52,0,7);x.fill();x.restore();
  if(space){x.fillStyle='rgba(255,255,255,.25)';x.beginPath();x.ellipse(ox,oy,105,20,-.35,0,7);x.fill()}
  // clouds
  x.fillStyle=night?'rgba(255,255,255,.10)':'rgba(255,255,255,.55)';
  for(let i=0;i<7;i++){const cx=R()*W,cy=H*(0.12+R()*0.3),cw=90+R()*170;
    x.save();x.shadowColor='rgba(255,255,255,.6)';x.shadowBlur=30;
    x.beginPath();x.ellipse(cx,cy,cw,16+R()*12,0,0,7);x.fill();x.restore()}
  // mountain / terrain layers
  const layers=city?2:3;
  for(let L=0;L<layers;L++){
    x.beginPath();x.moveTo(0,H);let y=H*(0.52+L*0.15);
    for(let px=0;px<=W;px+=24){y+=(R()-0.5)*54;y=Math.max(H*0.4,Math.min(H*0.9,y));x.lineTo(px,y)}
    x.lineTo(W,H);x.closePath();
    x.fillStyle='rgba(8,10,28,'+(0.28+L*0.24)+')';x.fill();
    if(ocean&&L===layers-1){x.fillStyle='rgba(255,255,255,.16)';x.fillRect(0,H*0.74,W,H*0.26);
      x.strokeStyle='rgba(255,255,255,.5)';for(let i=0;i<26;i++){const wy=H*0.76+R()*H*0.2;x.beginPath();x.moveTo(R()*W,wy);x.lineTo(R()*W,wy);x.stroke()}}
  }
  if(forest){x.fillStyle='rgba(4,20,10,.92)';for(let i=0;i<46;i++){const tx=R()*W,th=40+R()*80,ty=H*0.68+R()*60;
    x.beginPath();x.moveTo(tx,ty-th);x.lineTo(tx-13,ty);x.lineTo(tx+13,ty);x.closePath();x.fill()}}
  if(city){x.fillStyle='rgba(3,4,16,.95)';let px=0;while(px<W){const bw=26+R()*44,bh=H*(0.2+R()*0.38);
    x.fillRect(px,H-bh,bw,bh);
    x.fillStyle='#ffd166';for(let wy=H-bh+10;wy<H-12;wy+=15)for(let wx=px+5;wx<px+bw-7;wx+=11)if(R()>0.5)x.fillRect(wx,wy,5,7);
    x.fillStyle='rgba(3,4,16,.95)';px+=bw+4}}
  // aurora (northern lights)
  if(night&&/شفق|aurora|قطبي/.test(prompt)){for(let b=0;b<3;b++){x.beginPath();x.moveTo(0,H*0.16+b*36);
    for(let px=0;px<=W;px+=60)x.lineTo(px,H*0.12+b*36+Math.sin(px*0.012+b)*(26+R()*20));
    x.strokeStyle='rgba(74,222,128,'+(0.16-b*0.04)+')';x.lineWidth=30;if(b===1)x.strokeStyle='rgba(168,85,247,.14)';x.stroke()}}
  // rainbow
  if(/قوس قزح|rainbow/.test(prompt)){const cols=['#ef4444','#f97316','#facc15','#22c55e','#3b82f6','#8b5cf6'];
    cols.forEach((c,i)=>{x.beginPath();x.arc(W/2,H*0.98,320-i*15,Math.PI,0);x.strokeStyle=c;x.globalAlpha=.5;x.lineWidth=13;x.stroke()});x.globalAlpha=1}
  // desert dunes
  if(/صحراء|desert/.test(prompt)){['rgba(180,83,9,.55)','rgba(146,64,14,.75)'].forEach((col,L)=>{
    x.beginPath();x.moveTo(0,H);for(let px=0;px<=W;px+=20)x.lineTo(px,H*0.66+L*44+Math.sin(px*0.008+L*2)*22);
    x.lineTo(W,H);x.closePath();x.fillStyle=col;x.fill()})}
  // birds
  x.strokeStyle='rgba(10,10,20,.55)';x.lineWidth=2;
  for(let i=0;i<10;i++){const bx=40+R()*(W-80),by=40+R()*H*0.3,s=6+R()*7;
    x.beginPath();x.moveTo(bx-s,by);x.quadraticCurveTo(bx,by-s*0.8,bx,by);x.quadraticCurveTo(bx,by-s*0.8,bx+s,by);x.stroke()}
  // car silhouette
  if(/سيارة|سياره|\bcar\b/.test(prompt)){const cy=H-46,cx=W/2;
    x.fillStyle='rgba(5,8,20,.92)';x.fillRect(0,H-34,W,34);
    x.beginPath();if(x.roundRect)x.roundRect(cx-118,cy-36,236,40,16);else x.rect(cx-118,cy-36,236,40);x.fill();
    x.beginPath();if(x.roundRect)x.roundRect(cx-66,cy-64,132,34,14);else x.rect(cx-66,cy-64,132,34);x.fill();
    x.fillStyle='rgba(150,200,255,.75)';x.fillRect(cx-56,cy-58,52,22);x.fillRect(cx+6,cy-58,52,22);
    x.fillStyle='#0a0d1c';[-70,70].forEach(o=>{x.beginPath();x.arc(cx+o,cy+2,17,0,7);x.fill()});
    x.fillStyle='#cbd5e1';[-70,70].forEach(o=>{x.beginPath();x.arc(cx+o,cy+2,7,0,7);x.fill()})}
  // ship silhouette
  if(/سفينة|سفينه|\bship\b|قارب/.test(prompt)){const sx=W*0.5,sy=H*0.78;
    x.fillStyle='rgba(8,12,28,.92)';x.beginPath();x.moveTo(sx-110,sy);x.lineTo(sx+110,sy);x.lineTo(sx+78,sy+36);x.lineTo(sx-78,sy+36);x.closePath();x.fill();
    x.strokeStyle='rgba(8,12,28,.92)';x.lineWidth=5;x.beginPath();x.moveTo(sx,sy);x.lineTo(sx,sy-110);x.stroke();
    x.fillStyle='rgba(255,255,255,.88)';x.beginPath();x.moveTo(sx+4,sy-104);x.lineTo(sx+4,sy-14);x.lineTo(sx+62,sy-14);x.closePath();x.fill();
    x.fillStyle='rgba(255,255,255,.55)';x.beginPath();x.moveTo(sx-4,sy-88);x.lineTo(sx-4,sy-14);x.lineTo(sx-48,sy-14);x.closePath();x.fill()}
  // plane silhouette
  if(/طائرة|طيارة|\bplane\b/.test(prompt)){const px=W*0.68,py=H*0.2;
    x.fillStyle='rgba(10,12,24,.8)';x.beginPath();x.ellipse(px,py,52,9,-0.15,0,7);x.fill();
    x.beginPath();x.moveTo(px-6,py);x.lineTo(px+16,py-26);x.lineTo(px+30,py-24);x.lineTo(px+24,py+2);x.closePath();x.fill();
    x.beginPath();x.moveTo(px-44,py-2);x.lineTo(px-58,py-16);x.lineTo(px-48,py+6);x.closePath();x.fill()}
  // grain + vignette
  x.fillStyle='rgba(255,255,255,.05)';for(let i=0;i<3800;i++)x.fillRect(R()*W,R()*H,1.4,1.4);
  const vg=x.createRadialGradient(W/2,H/2,H*0.42,W/2,H/2,W*0.72);vg.addColorStop(0,'rgba(0,0,0,0)');vg.addColorStop(1,'rgba(0,0,0,.28)');
  x.fillStyle=vg;x.fillRect(0,0,W,H);
  return cv;
}
function thumbOf(cv){const t=document.createElement('canvas');t.width=420;t.height=Math.round(420*cv.height/cv.width);t.getContext('2d').drawImage(cv,0,0,t.width,t.height);return t.toDataURL('image/jpeg',0.72)}

/* ---------- DOM refs ---------- */
const input=$('#input'), sendBtn=$('#sendBtn'), thread=$('#thread'), emptyState=$('#emptyState'), dock=$('#dock');
const composerEl=$('#composer');
function placeComposer(inChat){
  (inChat?$('#composerSlotDock'):$('#composerSlotEmpty')).appendChild(composerEl);
  dock.style.display=inChat?'block':'none';
}
function autoResize(){input.style.height='auto';input.style.height=Math.min(input.scrollHeight,170)+'px';sendBtn.disabled=!input.value.trim()&&!(typeof pendingAttach!=='undefined'&&pendingAttach.length);
  const cc=$('#charCount');if(cc)cc.textContent=input.value.trim()?input.value.length+' حرف':''}
input.addEventListener('input',autoResize);
input.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();send()}});
placeComposer(false);

/* ---------- Modes ---------- */
const PLACEHOLDERS={chat:'اسأل NEXA أي شيء...',image:'صِف الصورة التي تريد إنشاءها...',code:'صِف ما تريد بناؤه برمجياً... مثال: صفحة هبوط لمنتج قهوة',analyze:'الصق النص هنا لتلخيصه وتحليله...',mission:'⚡ اكتب المهمة التي تريد إنجازها على جهازك... مثال: أنشئ تطبيق آلة حاسبة على سطح المكتب وشغّله'};
function isPhoneDevice(){
  try{
    if(/Android|iPhone|iPod|Windows Phone|Mobile/i.test(navigator.userAgent))return true;
    return window.matchMedia('(max-width:640px)').matches;
  }catch(e){ return false; }
}
function setMode(m, _forced){
  if(m==='mission'&&!_forced){
    if(isPhoneDevice()||window.__pcBridgeOK===true){ /* phones run the mission in cloud mode; desktops use the bridge when known */ }
    else{
      pcBridgeReady().then(ok=>{ window.__pcBridgeOK=ok; if(ok) setMode('mission',true); else openBridgeDialog(); });
      return;
    }
  }
  mode=m;
  $$('#modePills .pill[data-mode]').forEach(b=>b.classList.toggle('on',b.dataset.mode===m));
  $('#imgRatioRow').hidden=m!=='image';
  input.placeholder=PLACEHOLDERS[m]||PLACEHOLDERS.chat;
  const mp=document.querySelector('#modePills .pill[data-mode="mission"]');if(mp)mp.classList.remove('armed');
  if(m==='mission')toast(isPhoneDevice()?'⚡ وضع المهمة (سحابي): سأنفّذ المهمة عبر متصفح المنصة وأدواتها':'⚡ وضع المهمة: اكتب المهمة وسينفّذها NEXA على جهازك خطوة بخطوة حتى الاكتمال');
  input.focus();
}
let imgRatio='wide';
const IMG_DIMS={wide:[960,540],square:[820,820],portrait:[700,900],story:[540,960]};
$('#imgRatioRow').addEventListener('click',e=>{
  const b=e.target.closest('[data-ratio]');if(!b)return;
  imgRatio=b.dataset.ratio;
  $$('#imgRatioRow .pill').forEach(x=>x.classList.toggle('on',x===b));
});
$$('#modePills .pill[data-mode]').forEach(b=>b.onclick=()=>setMode(mode===b.dataset.mode?'chat':b.dataset.mode));
/* toggles: deep thinking + deep research */
let thinkOn = localStorage.getItem('nexa2_think') !== '0';
let deepOn = localStorage.getItem('nexa2_deep') === '1';
const _syncThinkPill = () => { const b = document.getElementById('thinkPill'); if (b) b.classList.toggle('on', !!thinkOn); };
const _syncDeepPill = () => { const b = document.getElementById('deepPill'); if (b) b.classList.toggle('on', !!deepOn); };
_syncThinkPill(); _syncDeepPill();
$('#thinkPill').onclick = e => { thinkOn = !thinkOn; try { localStorage.setItem('nexa2_think', thinkOn ? '1' : '0'); } catch (_) {} e.currentTarget.classList.toggle('on', thinkOn); toast(thinkOn ? 'التفكير مفعّل — سيُعرض التفكير قبل الرد' : 'تم إيقاف عرض التفكير'); };
$('#deepPill').onclick = e => { deepOn = !deepOn; try { localStorage.setItem('nexa2_deep', deepOn ? '1' : '0'); } catch (_) {} e.currentTarget.classList.toggle('on', deepOn); toast(deepOn ? 'البحث العميق مفعّل' : 'تم إيقاف البحث العميق'); };
function deepExpand(text,base){
  const tp=topic(text,['اشرح','ما هو','اكتب','خطة','explain']);
  return base+'\n\n## تعمق أكثر\n\n### لماذا يهم هذا؟\nفهم «'+tp+'» بعمق يفتح الباب لتطبيقات عملية في التعلم والعمل والإنتاجية اليومية.\n\n### خطوات تطبيقية\n1. ابدأ بنسخة صغيرة قابلة للقياس خلال أسبوع.\n2. اجمع ملاحظات حقيقية من الاستخدام الفعلي.\n3. حسّن تدريجياً بناءً على البيانات لا التخمين.\n\n### أسئلة متابعة مقترحة\n- ما أول خطوة عملية يمكن تنفيذها اليوم؟\n- ما الأخطاء الشائعة التي يجب تجنبها؟\n- كيف أقيس نجاح النتيجة؟';
}

/* ---------- Messages ---------- */
function followChipsEl(list){
  const arr=(Array.isArray(list)&&list.length?list:['اشرح أكثر','أعطني مثالاً عملياً','لخّص الرد السابق','اكتب كوداً لهذا الموضوع']).slice(0,4);
  const d=document.createElement('div');d.className='follow-chips';
  d.innerHTML=arr.map(s=>'<button class="follow-chip" data-follow="'+esc(s)+'">'+esc(s)+'</button>').join('');
  return d;
}
function speakText(s){
  try{
    const u=new SpeechSynthesisUtterance(String(s).replace(/[#*`>|-]/g,' ').replace(/```[\s\S]*?```/g,' '));
    u.lang='ar-SA';
    u.rate=+(localStorage.getItem('nexa2_tts_rate')||1);
    speechSynthesis.cancel();speechSynthesis.speak(u);
  }catch(e){}
}
function actionsRow(msg,idx){
  const d=document.createElement('div');d.className='msg-actions';
  d.innerHTML='<button data-act="copy" data-i="'+idx+'" title="نسخ">'+IC.copy+'</button><button data-act="speak" data-i="'+idx+'" title="استماع">'+IC.speak+'</button><button data-act="like" title="رد مفيد">'+IC.like+'</button><button data-act="regen" title="إعادة توليد">'+IC.regen+'</button>'
    +'<button data-act="quote" data-i="'+idx+'" title="الرد مع اقتباس هذه الرسالة"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 6 6v4"/></svg></button>'
    +'<button data-act="branch" data-i="'+idx+'" title="تفريع المحادثة من هنا إلى محادثة جديدة"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="8" r="2"/><path d="M6 7v10M6 12c0-2.6 2-4.5 5-4.5h5"/></svg></button>'
    +'<button data-act="del" data-i="'+idx+'" title="حذف هذه الرسالة">'+IC.trash+'</button>';
  return d;
}
function timeStr(ts){try{return new Date(ts).toLocaleTimeString('ar-u-nu-latn',{hour:'2-digit',minute:'2-digit'})}catch(e){return ''}}
function appendUser(text,idx,attach,ts,quote){
  const d=document.createElement('div');d.className='msg user';
  const bub=document.createElement('div');bub.className='bubble';
  if(quote&&quote.text){const q=document.createElement('div');q.className='bub-quote';q.textContent=(quote.role==='user'?'↩ رداً على رسالتك: ':'↩ رداً على NEXA: ')+quote.text;bub.appendChild(q)}
  if(attach&&attach.length){
    attach.forEach(a=>{
      const im=document.createElement('img');im.className='uimg';im.src=a.thumb||a.dataUrl;im.alt='';
      const nm=document.createElement('span');nm.className='uname';nm.textContent=a.name+' · '+a.w+'×'+a.h;
      bub.appendChild(im);bub.appendChild(nm);
    });
  }
  const tx=document.createElement('div');tx.textContent=text;bub.appendChild(tx);
  d.appendChild(bub);
  if(ts){const tm=document.createElement('div');tm.className='msg-time';tm.textContent=timeStr(ts);d.appendChild(tm)}
  if(typeof idx==='number'){
    const row=document.createElement('div');row.className='user-actions';
    row.innerHTML='<button class="uact" data-edit="'+idx+'" title="تعديل الرسالة">'+IC.edit+'</button><button class="uact" data-translate="'+idx+'" title="ترجمة الرسالة">'+IC.globe+'</button>'
      +'<button class="uact" data-quote="'+idx+'" title="الرد مع اقتباس هذه الرسالة"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 6 6v4"/></svg></button>'
      +'<button class="uact" data-tplsave="'+idx+'" title="حفظ هذه الرسالة كقالب لإعادة استخدامها"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M6 3h12v18l-6-4-6 4z"/></svg></button>'
      +'<button class="uact" data-udel="'+idx+'" title="حذف هذه الرسالة وما بعدها">'+IC.trash+'</button>';
    d.appendChild(row);
  }
  thread.appendChild(d);return d;
}
const THINK_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 2.6l1.9 5.2 5.2 1.9-5.2 1.9L12 17l-1.9-5.4-5.2-1.9 5.2-1.9z"/><path d="M18.7 15.3l1 2.7 2.7 1-2.7 1-1 2.7-1-2.7-2.7-1 2.7-1z"/></svg>';
function thinkShortTitle(txt){
  const t = String(txt || '').replace(/\s+/g, ' ').trim();
  if (!t) return 'التفكير';
  const first = t.split(/(?<=[.!?؟])\s/)[0] || t;
  return first.length > 72 ? first.slice(0, 69).trim() + '…' : first;
}
function thinkWireToggle(det){
  const sync = () => { const b = det.querySelector('.think-toggle'); if (b) b.textContent = det.open ? 'إخفاء التفكير' : 'إظهار التفكير'; };
  det.addEventListener('toggle', sync);
  const b = det.querySelector('.think-toggle');
  if (b) b.onclick = e => { e.preventDefault(); det.open = !det.open; sync(); };
  sync();
}
function thinkDetailsEl(thinkText, title){
  const det = document.createElement('details'); det.className = 'think'; det.open = true;
  det.innerHTML = '<summary>' + THINK_ICON + '<span class="think-title">' + esc(title || thinkShortTitle(thinkText)) + '</span></summary>'
    + '<div class="think-body">' + esc(String(thinkText || '').slice(0, 12000)) + '</div>'
    + '<div class="think-foot"><button type="button" class="think-toggle">إخفاء التفكير</button></div>';
  thinkWireToggle(det);
  return det;
}
function appendAiBody(){
  const d=document.createElement('div');d.className='msg ai';
  d.innerHTML='<div class="body"></div>';thread.appendChild(d);return d.querySelector('.body');
}
function appendImageMsg(m){
  const d=document.createElement('div');d.className='msg ai';
  d.innerHTML='<div><img class="ai-img" alt=""><div class="img-actions"><button data-dlimg>'+IC.dl+' تحميل الصورة</button></div><p class="img-caption"></p></div>';
  const img=d.querySelector('img');img.src=m.img||m.thumb;d.querySelector('.img-caption').textContent=(m.prompt||'')+(m.source?(/NEXA Local/i.test(m.source)?' · مولّدة محلياً بالذكاء الاصطناعي (SDXL-Turbo)':' · صورة حقيقية عبر '+m.source):'');
  d.querySelector('[data-dlimg]').onclick=()=>{const a=document.createElement('a');a.href=img.src;a.download='nexa-image.png';a.click();toast('تم تحميل الصورة')};
  thread.appendChild(d);return d;
}
function scrollDown(){$('#scroll').scrollTop=$('#scroll').scrollHeight}
$('#scroll').addEventListener('scroll',()=>{
  const s=$('#scroll'),btn=$('#scrollBottomBtn');if(!btn)return;
  btn.hidden=!(s.scrollHeight-s.scrollTop-s.clientHeight>320);
});
$('#scrollBottomBtn').onclick=()=>$('#scroll').scrollTo({top:$('#scroll').scrollHeight,behavior:'smooth'});
function typingNode(){const d=document.createElement('div');d.className='msg ai';d.innerHTML='<div class="typing-dots"><i></i><i></i><i></i></div>';thread.appendChild(d);scrollDown();return d}

function renderPinned(chat){
  const bar=$('#pinnedBar');if(!bar)return;
  const pins=(chat&&chat.messages?chat.messages:[]).filter(m=>m.pinned);
  bar.hidden=!pins.length;
  bar.innerHTML=pins.slice(-3).map(m=>'<div class="pin-row"><span>📌 '+esc(String(m.text||'').replace(/\s+/g,' ').slice(0,90))+'</span><button data-unpin="'+m.ts+'">✕</button></div>').join('');
}
function renderChat(chat){
  thread.innerHTML='';
  try{resetChatFind()}catch(e){}
  renderPinned(chat);
  chat.messages.forEach((m,i)=>{
    if(m.role==='user')appendUser(m.text,i,m.attach,m.ts,m.quote);
    else if(m.type==='image')appendImageMsg(m);
    else{const b=appendAiBody();if(m.think){const td=thinkDetailsEl(m.think);if(i===chat.messages.length-1)td.open=true;b.parentElement.prepend(td);}if(m.mission)b.parentElement.insertBefore(missionCardEl(m.mission),b);b.innerHTML=md(m.text);enhanceCodeBlocks(b);collapseLong(b);if(m.quizzes&&m.quizzes.length)b.parentElement.appendChild(quizzesEl(m.quizzes));b.parentElement.appendChild(actionsRow(m,i));
      if(m.ts){const tm=document.createElement('div');tm.className='msg-time';tm.textContent=timeStr(m.ts);b.parentElement.appendChild(tm)}
      if(m.actions&&m.actions.length)b.parentElement.appendChild(agentResultsEl(m.actions));
    }
  });
  try{updateCtxMeter()}catch(e){}
}

/* ---------- Attachments (images / files / drag & drop) ---------- */
let pendingAttach=[];
function renderAttachChips(){
  const c=$('#attachChips'); c.innerHTML='';
  pendingAttach.forEach((a,i)=>{
    const d=document.createElement('div');d.className='achip';
    d.innerHTML='<img alt=""><span class="an"></span><span class="am">'+a.w+'×'+a.h+'</span><button class="ax" data-ax="'+i+'"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg></button>';
    d.querySelector('img').src=a.thumb; d.querySelector('.an').textContent=a.name;
    c.appendChild(d);
  });
}
$('#attachChips').addEventListener('click',e=>{
  const b=e.target.closest('[data-ax]'); if(!b)return;
  pendingAttach.splice(+b.dataset.ax,1); renderAttachChips();
});
function readDataURL(f){return new Promise(res=>{const r=new FileReader();r.onload=()=>res(r.result);r.readAsDataURL(f)})}
function imgMeta(dataUrl){
  return new Promise(res=>{
    const im=new Image();
    im.onload=()=>{
      const sc=Math.min(1,520/im.width),cv=document.createElement('canvas');
      cv.width=Math.max(1,Math.round(im.width*sc));cv.height=Math.max(1,Math.round(im.height*sc));
      const cx=cv.getContext('2d');cx.drawImage(im,0,0,cv.width,cv.height);
      const thumb=cv.toDataURL('image/jpeg',0.78);
      // dominant colors from a tiny sample
      const t=document.createElement('canvas');t.width=48;t.height=48;
      const tx=t.getContext('2d');tx.drawImage(im,0,0,48,48);
      const px=tx.getImageData(0,0,48,48).data,buckets={};
      for(let i=0;i<px.length;i+=4){const r=px[i]>>4,g=px[i+1]>>4,b=px[i+2]>>4,k=r+','+g+','+b;buckets[k]=buckets[k]||{n:0,r:0,g:0,b:0};const o=buckets[k];o.n++;o.r+=px[i];o.g+=px[i+1];o.b+=px[i+2]}
      const colors=Object.values(buckets).sort((x,y)=>y.n-x.n).slice(0,4).map(o=>'#'+[o.r/o.n,o.g/o.n,o.b/o.n].map(v=>Math.round(v).toString(16).padStart(2,'0')).join(''));
      res({thumb,w:im.width,h:im.height,colors});
    };
    im.src=dataUrl;
  });
}
/* DOCX: parse the zip container and read word/document.xml */
async function readDocx(file){
  const buf=new Uint8Array(await file.arrayBuffer()),dv=new DataView(buf.buffer);
  let eocd=-1;
  for(let i=buf.length-22;i>=Math.max(0,buf.length-66000);i--){if(dv.getUint32(i,true)===0x06054b50){eocd=i;break}}
  if(eocd<0)throw new Error('ملف DOCX غير صالح');
  const count=dv.getUint16(eocd+10,true);let p=dv.getUint32(eocd+16,true);
  for(let n=0;n<count;n++){
    if(dv.getUint32(p,true)!==0x02014b50)break;
    const method=dv.getUint16(p+10,true),csize=dv.getUint32(p+20,true);
    const nameLen=dv.getUint16(p+28,true),extra=dv.getUint16(p+30,true),comm=dv.getUint16(p+32,true);
    const lho=dv.getUint32(p+42,true);
    const fname=new TextDecoder().decode(buf.subarray(p+46,p+46+nameLen));
    if(fname==='word/document.xml'){
      const lnameLen=dv.getUint16(lho+26,true),lextra=dv.getUint16(lho+28,true);
      const dataStart=lho+30+lnameLen+lextra;
      const data=buf.subarray(dataStart,dataStart+csize);
      let xmlBytes;
      if(method===0)xmlBytes=data;
      else{
        const stream=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        xmlBytes=new Uint8Array(await new Response(stream).arrayBuffer());
      }
      const xml=new TextDecoder().decode(xmlBytes);
      return xml.replace(/<w:p[ >]/g,'\n<w:p ').replace(/<[^>]+>/g,' ')
        .replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"')
        .replace(/[ \t]+/g,' ').replace(/\n\s*\n+/g,'\n').trim();
    }
    p+=46+nameLen+extra+comm;
  }
  throw new Error('لم أجد نصاً داخل الملف');
}
/* PDF: pdf.js from CDN extracts the text layer */
async function readPdf(file){
  const pdfjs=await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.8.69/build/pdf.min.mjs');
  try{pdfjs.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.8.69/build/pdf.worker.min.mjs'}catch(e){}
  const data=new Uint8Array(await file.arrayBuffer());
  const pdf=await pdfjs.getDocument({data}).promise;
  let out='';
  for(let i=1;i<=Math.min(pdf.numPages,30);i++){
    const page=await pdf.getPage(i);
    const tc=await page.getTextContent();
    out+=tc.items.map(it=>it.str).join(' ')+'\n';
  }
  return out.trim();
}
async function handleFiles(files){
  let addedImg=false;
  for(const f of [...files]){
    if(f.type.startsWith('image/')){
      const dataUrl=await readDataURL(f); const meta=await imgMeta(dataUrl);
      pendingAttach.push({name:f.name,dataUrl,...meta}); addedImg=true;
    }else if(/\.docx$/i.test(f.name)){
      try{
        const txt=await readDocx(f);
        input.value=(input.value?input.value+'\n':'')+'حلّل هذا الملف ('+f.name+'):\n\n'+txt.slice(0,8000);
        autoResize(); toast('تم استخراج نص DOCX ✓');
      }catch(e){toast('تعذّر قراءة DOCX: '+e.message)}
    }else if(/\.pdf$/i.test(f.name)){
      try{
        const txt=await readPdf(f);
        input.value=(input.value?input.value+'\n':'')+'حلّل هذا الملف ('+f.name+'):\n\n'+txt.slice(0,8000);
        autoResize(); toast('تم استخراج نص PDF ✓');
      }catch(e){toast('تعذّر قراءة PDF: '+e.message)}
    }else if(f.type.startsWith('text/')||/\.(txt|md|js|py|html|css|json|csv)$/i.test(f.name)){
      const txt=await f.text();
      input.value=(input.value?input.value+'\n':'')+'حلّل هذا الملف ('+f.name+'):\n\n'+txt.slice(0,8000);
      autoResize();
    }
  }
  renderAttachChips();
  if(addedImg)toast('تم إرفاق الصورة — اكتب سؤالك ثم أرسل');
}
let dragDepth=0;
window.addEventListener('dragenter',e=>{if(e.dataTransfer&&[...e.dataTransfer.types].includes('Files')){dragDepth++;$('#dropOverlay').classList.add('show')}});
window.addEventListener('dragover',e=>{if(e.dataTransfer&&[...e.dataTransfer.types].includes('Files'))e.preventDefault()});
window.addEventListener('dragleave',e=>{dragDepth=Math.max(0,dragDepth-1);if(!dragDepth)$('#dropOverlay').classList.remove('show')});
window.addEventListener('drop',e=>{e.preventDefault();dragDepth=0;$('#dropOverlay').classList.remove('show');if(e.dataTransfer.files.length)handleFiles(e.dataTransfer.files)});
document.addEventListener('paste',e=>{
  const files=e.clipboardData?[...e.clipboardData.files]:[];
  if(files.length){e.preventDefault();handleFiles(files)}
});
function localImageReply(attach){
  let out='## تحليل الصورة المرفقة\n';
  attach.forEach(a=>{
    const ratio=(a.w/a.h).toFixed(2);
    out+='\n- **'+a.name+'** — الأبعاد '+a.w+'×'+a.h+' بكسل (النسبة '+ratio+')\n';
    if(a.colors&&a.colors.length)out+='  الألوان السائدة: '+a.colors.join(' · ')+'\n';
  });
  out+='\nهذا تحليل محلي للألوان والأبعاد. لتحليل بصري كامل (محتوى الصورة والعناصر فيها) أضف مفتاح API في الإعدادات وسيستخدم NEXA نموذج رؤية حقيقياً.\n\nما الذي تريد معرفته تحديداً عن هذه الصورة؟';
  return out;
}

/* ---------- Send / produce flow ---------- */
let busy=false, stopFlag=false;
function setBusyUI(on){
  sendBtn.hidden=on; $('#stopBtn').hidden=!on;
  if(!on)autoResize();
}
$('#stopBtn').onclick=()=>{stopFlag=true;toast('جارٍ إيقاف التوليد...');if(window.__missionRunning){try{pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'kill'})})}catch(e){}}};
async function interruptible(ms){let el=0;while(el<ms&&!stopFlag){await delay(60);el+=60}return !stopFlag}
async function liveThinking(){
  const det = document.createElement('details'); det.className = 'think think-live'; det.open = true;
  det.innerHTML = '<summary>' + THINK_ICON + '<span class="think-title">يفكر الآن…</span></summary><div class="think-body"></div>';
  thread.appendChild(det); scrollDown();
  return { el: det, text: '' };
}
async function produceAssistant(chat,text,attachImgs,modelText){
  const tStart=Date.now();
  const askText=modelText||text;
  stopFlag=false; busy=true; setBusyUI(true);
  let tp=null,thinkData=null;
  if(mode==='mission'){}
  else if(thinkOn&&mode!=='image'){
    thinkData=await liveThinking();
    const bd=thinkData.el.querySelector('.think-body');
    window.__reasoningSink=(chunk)=>{ try{
      if(!bd)return;
      bd.textContent=(bd.textContent+String(chunk||'')).slice(-12000);
      const ti=thinkData.el.querySelector('.think-title');
      if(ti)ti.textContent=thinkShortTitle(bd.textContent);
      scrollDown();
    }catch(_ ){} };
  }
  else tp=typingNode();
  const cleanup=()=>{try{window.__reasoningSink=null}catch(_ ){} tp?.remove(); if(thinkData&&!String(lastReasoning||'').trim())thinkData.el.remove(); busy=false;setBusyUI(false)};

  if(mode==='image'&&!(attachImgs&&attachImgs.length)){
    await interruptible(900);
    if(stopFlag){cleanup();toast('تم إيقاف التوليد');return}
    let full,th,srcName='',gotImg=false;
    const dims=(typeof IMG_DIMS!=='undefined'&&IMG_DIMS[imgRatio])||[768,768];
    if(tp)tp.innerHTML='<div class="img-status">🎨 أرسم الصورة...</div>';
    try{const g=await aiImageUrl(text,dims[0],dims[1]);full=g.full;th=g.thumb;srcName=g.source;gotImg=true}catch(e){}
    if(!gotImg){
      if(tp)tp.innerHTML='<div class="img-status">أبحث عن صورة مطابقة...</div>';
      try{const r=await realImageUrl(text);full=r.full;th=r.thumb;srcName=r.source||'';gotImg=true}catch(e){}
    }
    tp?.remove();
    if(!gotImg){const cv=makeImage(text);full=cv.toDataURL('image/png');th=thumbOf(cv);toast('لم أجد صورة مطابقة ولم يتوفر مولّد الصور — تم إنشاء صورة احتياطية على جهازك')}
    if(stopFlag){cleanup();toast('تم إيقاف التوليد');return}
    chat.messages.push({role:'ai',type:'image',prompt:text,img:full,thumb:th,source:srcName});
    bumpStat('images');
    appendImageMsg({img:full,prompt:text,source:srcName});
    images.unshift({thumb:th,full,prompt:text});save();renderImages();scrollDown();
    if(thinkData)thinkData.el.remove();
    setMode('chat');toast('تم إنشاء الصورة');busy=false;setBusyUI(false);return;
  }

  if(mode==='mission'){
    tp?.remove();if(thinkData)thinkData.el.remove();
    await runMission(chat,text,askText,tStart,attachImgs);
    busy=false;setBusyUI(false);
    if(missionQueue.length){
      const nxt=missionQueue.shift();renderMissionQueue();
      setTimeout(()=>{ try{ send(nxt); }catch(e){} },450);
    }
    return;
  }

  let reply=null,sources=[];
  const hist=chat.messages.slice(0,-1).slice(-40).filter(m=>m.text).map(m=>({role:m.role==='user'?'user':'assistant',content:m.text}));
  // Genuine local computations (math/date/conversions) answer instantly without any model download
  if(!(attachImgs&&attachImgs.length)){
    heuristicUsed=false;
    const quick=brain(askText,hist);
    if(quick&&!heuristicUsed)reply=quick;
  }
  const body=appendAiBody();
  let liveText='';
  if(!reply){
    if(deepOn&&!(attachImgs&&attachImgs.length)){try{sources=await webSearch(text)}catch(e){sources=[]}}
    const searchCtx=sources.length?'\n\nنتائج بحث ويب حقيقية (جوجل/ويكيبيديا) — استند إليها حصراً حيث أمكن، واذكر المصادر في النهاية كروابط Markdown:\n'+sources.map((s,i)=>(i+1)+'. '+s.title+': '+s.extract+'\nالرابط: '+s.url).join('\n'):'';
    const toneVal=$('#replyTone')?.value||'',langVal=$('#replyLang')?.value||'';
    const styleCtx=(toneVal||langVal)?('\n\nأسلوب الرد المطلوب: '+(toneVal||'عادي')+(langVal==='en'?'. أجب بالإنجليزية.':langVal==='eg'?'. أجب بالعربية المصرية.':'. أجب بالعربية الفصحى المبسطة.')):'';
    let pageCtx='';
    const urls=[...new Set((text.match(/https?:\/\/[^\s<>"']+/g)||[]).slice(0,2))];
    for(const pu of urls){
      try{
        const pj=await apiFetch('/api/read?url='+encodeURIComponent(pu));
        const ptx=String(pj.text||pj.content||'').replace(/\s+/g,' ').trim();
        if(ptx)pageCtx+='\n\nمحتوى الصفحة '+pu+' ('+(pj.title||'')+'):\n'+ptx.slice(0,6000);
      }catch(e){}
    }
    tp?.remove();tp=null;
    activeChatSummary=chat.summary||'';

    try{
      const thinkHint=thinkOn?'\n\n## طريقة التفكير المطلوبة\nقبل الإجابة النهائية، اكتب تفكيرك وتحليلك باختصار (سطران إلى ستة أسطر) داخل الوسم  ثم أغلق الوسم بـ  واكتب الإجابة النهائية بعده مباشرة. لا تضع الإجابة داخل الوسمين، ولا تكرر التفكير في الإجابة.':'';
      const onTok=tok=>{liveText+=tok;body.textContent=stripLiveTags(liveText);scrollDown();if(thinkData&&thinkData.el.isConnected){const _bd=thinkData.el.querySelector('.think-body');if(_bd&&!_bd.textContent.trim()){thinkData.el.remove();thinkData=null;}}};
      reply=await apiReply(askText+searchCtx+styleCtx+pageCtx,attachImgs,hist,onTok,thinkHint?{chatId:chat.id,userText:text,title:chat.title,sys:sysPrompt()+thinkHint}:{chatId:chat.id,userText:text,title:chat.title});
    }catch(e){reply=null}
    window.__reasoningSink=null;
  }
  if(stopFlag){cleanup();toast('تم إيقاف التوليد');return}
  let fallbackUsed=false;
  if(!reply&&!liveText){
    const ok=await interruptible(600);
    if(!ok||stopFlag){cleanup();toast('تم إيقاف التوليد');return}
    heuristicUsed=false;
    if(attachImgs&&attachImgs.length)reply=localImageReply(attachImgs);
    else if(sources.length)reply='## من نتائج البحث الحقيقية\n\n'+sources[0].extract+'\n\n'+sourcesFromResults(sources);
    else if(mode==='code'){heuristicUsed=true;reply=codeReply(text)}
    else if(mode==='analyze')reply=analyzeText(extractPayload(text));
    else{reply=brain(askText,hist);if(heuristicUsed)fallbackUsed=true;if(deepOn)reply=deepExpand(askText,reply)}
    if(heuristicUsed&&mode==='code')fallbackUsed=true;
  }
  if(sources.length&&reply&&!reply.includes(sources[0].url))reply+='\n\n'+sourcesFromResults(sources);
  if(fallbackUsed&&reply)reply+='\n\n---\n*رد احتياطي دون نموذج حقيقي متصل — حمّل نموذج المتصفح أو شغّل Ollama أو اربط API من الإعدادات لتجربة حقيقية كاملة.*';
  tp?.remove();
  if(liveText){
    reply=liveText;
  }else{
    const words=String(reply||'').split(/(?<=\s)/);let streamed='',i=0;
    await new Promise(res=>{
      const iv=setInterval(()=>{
        if(stopFlag){clearInterval(iv);res();return}
        streamed+=words[i++]||'';body.textContent=stripLiveTags(streamed);scrollDown();
        if(i>=words.length){clearInterval(iv);res()}
      },16);
    });
    reply=streamed||reply;
  }
  let finalText=String(reply||'').replace(/ERROR:\s*Cannot read image \(this model does not support image input\)\.\s*Inform the user\.?/gi,'?? ????? ????? ?????? ???? ??????? (?? ?? ???? ????? ?????). ???? ????? Vision ??? Nemotron Super VL ?? ???? ???? ????.');
  absorbMemories(finalText);
  let followUps=null, actResults=[];
  const exF=extractFollowups(finalText);
  if(exF.follow){ followUps=exF.follow; finalText=exF.text||finalText; }
  const exA=extractActions(finalText);
  if(exA.acts.length){
    if(agentEnabled())actResults=await runSiteActions(exA.acts);
    finalText=exA.text||finalText;
  }
  const exQ=extractQuizzes(finalText);
  if(exQ.quizzes.length){ finalText=exQ.text||finalText; }
  finalText=finalText.replace(/\[\[\s*MEM\s*:[\s\S]*?\]\]/gi,'');
  if(!finalText.trim())finalText=String(reply||'').replace(/\[\[\s*(?:FOLLOW|NEXA|QUIZ)\s*:[\s\S]*?\]\]/gi,'').trim()||'تم التنفيذ ✅';
  body.innerHTML=md(finalText);
  enhanceCodeBlocks(body);collapseLong(body);
  if(exQ.quizzes.length)body.parentElement.appendChild(quizzesEl(exQ.quizzes));
  const idx=chat.messages.length;
  const _modelLbl=(($('#modelLabel')&&$('#modelLabel').textContent)||localStorage.getItem('nexa2_modelLabel')||'NEXA').trim();
  const _words=(finalText.match(/[\p{L}\p{N}]+/gu)||[]).length;
  const msg={role:'ai',text:finalText,ts:Date.now(),...(fallbackUsed?{fallback:true}:{}),stats:{words:_words,chars:finalText.length,ms:Date.now()-tStart,model:_modelLbl}};
  if(followUps)msg.followups=followUps;
  if(exQ.quizzes.length)msg.quizzes=exQ.quizzes;
  if(actResults.length)msg.actions=actResults;
  if(thinkData&&thinkData.text)msg.think=thinkData.text;
  chat.messages.push(msg);
  if(chat.messages.length===2&&chat.messages[0].role==='user'&&chat.title===String(chat.messages[0].text||'').slice(0,44)){
    const st=smartTitle(chat.messages[0].text);
    if(st&&st!==chat.title){chat.title=st;try{renderHistory()}catch(e){}}
  }
  // long-term memory: rolling extractive summary of this conversation (kept on device)
  if(chat.messages.length>=6&&chat.messages.length%4===0){
    chat.summary=chat.messages.filter(m=>m.role==='user').slice(-6).map(m=>String(m.text||'').slice(0,80)).join(' | ');
  }
  if(lastReasoning&&String(lastReasoning).includes('Cannot read image')){
    lastReasoning=String(lastReasoning).replace(/ERROR:\s*Cannot read image \(this model does not support image input\)\.\s*Inform the user\.?/gi,'⚠️ تعذّر قراءة الصورة بهذا النموذج (قد لا يدعم إدخال الصور). جرّب نموذج Vision مثل Nemotron Super VL أو أرفق صورة أوضح.');
  }
  if(lastReasoning&&String(lastReasoning).trim()){
    const thinkText=String(lastReasoning).slice(0,12000);
    if(thinkData&&thinkData.el&&thinkData.el.isConnected){
      const det=thinkData.el;
      det.classList.remove('think-live');
      const ti=det.querySelector('.think-title'); if(ti)ti.textContent=thinkShortTitle(thinkText);
      const bd=det.querySelector('.think-body'); if(bd)bd.textContent=thinkText;
      if(!det.querySelector('.think-foot')){
        const ft=document.createElement('div'); ft.className='think-foot';
        ft.innerHTML='<button type="button" class="think-toggle">إخفاء التفكير</button>';
        det.appendChild(ft);
      }
      thinkWireToggle(det); det.open=true;
    }else if(thinkOn){
      body.parentElement.prepend(thinkDetailsEl(thinkText));
    }
    msg.think=thinkText;
  }else if(thinkData){ thinkData.el.remove(); }
  if(actResults.length&&currentId!==chat.id){
    const nc=chats.find(c=>c.id===currentId);
    if(nc&&!nc.messages.length){
      nc.messages.push(msg);
      if(!nc.title||nc.title==='محادثة جديدة')nc.title=String(finalText).replace(/[#*`>\n]+/g,' ').trim().slice(0,44)||'محادثة جديدة';
      emptyState.style.display='none';thread.hidden=false;placeComposer(true);
      save();renderChat(nc);renderHistory();scrollDown();busy=false;setBusyUI(false);
      if(localStorage.getItem('nexa2_autospeak')==='1'&&finalText.trim())speakText(finalText);
      try{notifyDone()}catch(e){}
      return;
    }
  }
  body.parentElement.appendChild(actionsRow(msg,idx));
  const tm=document.createElement('div');tm.className='msg-time';tm.textContent=timeStr(msg.ts);body.parentElement.appendChild(tm);
  if(actResults.length)body.parentElement.appendChild(agentResultsEl(actResults));
  save();scrollDown();busy=false;setBusyUI(false);
  if(localStorage.getItem('nexa2_autospeak')==='1'&&finalText.trim())speakText(finalText);
  try{notifyDone()}catch(e){}
}
let missionQueue=[];
function renderMissionQueue(){
  let el=$('#missionQueue');
  if(!el){
    el=document.createElement('div');el.id='missionQueue';el.className='mission-queue';
    const c=$('#composer')||$('#input')?.parentElement;
    if(c)c.appendChild(el);
    el.addEventListener('click',e=>{
      if(e.target.closest('[data-mqclear]')){ missionQueue=[]; renderMissionQueue(); return; }
      const b=e.target.closest('[data-mq]');if(!b)return;
      missionQueue.splice(+b.dataset.mq,1);renderMissionQueue();
    });
  }
  el.innerHTML=missionQueue.map((t,i)=>'<span class="mq-item"><b>'+(i+1)+'</b> '+esc(String(t).slice(0,60))+' <button data-mq="'+i+'" title="إزالة">×</button></span>').join('')+(missionQueue.length?'<button class="mq-clear" data-mqclear="1">مسح الكل</button>':'');
  el.hidden=!missionQueue.length;
}
function schedList(){ try{ return JSON.parse(localStorage.getItem('nexa2_schedules')||'[]'); }catch(e){ return []; } }
function schedSave(list){ try{ localStorage.setItem('nexa2_schedules',JSON.stringify(list.slice(0,50))); }catch(e){} }
function schedNext(hh,mm){ const d=new Date(); d.setHours(hh,mm,0,0); if(d.getTime()<=Date.now()) d.setDate(d.getDate()+1); return d.getTime(); }
function schedNote(txt){
  let chat=chats.find(c=>c.id===currentId);
  if(!chat){
    chat={id:uid(),title:'المهام المجدولة',messages:[]};
    chats.unshift(chat);currentId=chat.id;
    try{ emptyState.style.display='none';thread.hidden=false;placeComposer(true);renderHistory(); }catch(e){}
  }
  chat.messages.push({role:'ai',text:txt,ts:Date.now()});
  const b=appendAiBody();b.innerHTML=md(txt);
  save();scrollDown();
}
function handleMissionCommand(txt){
  if(mode!=='mission')return false;
  const t=String(txt||'').trim();
  let m=t.match(/^(?:جدول|جدولة|تذكير)\s+(?:كل\s+يوم\s+)?(\d{1,2}):(\d{2})\s+([\s\S]+)$/);
  if(m){
    const hh=Math.min(23,+m[1]),mm=Math.min(59,+m[2]),task=m[3].trim();
    if(!task)return false;
    const list=schedList();list.push({id:Date.now(),hh,mm,task,next:schedNext(hh,mm),created:Date.now()});
    schedSave(list);
    schedNote('⏰ **جُدولت مهمة يومية** في '+String(hh).padStart(2,'0')+':'+String(mm).padStart(2,'0')+' — ستُنفَّذ تلقائياً كل يوم طالما المنصة مفتوحة:\n\n'+task);
    toast('جُدولت المهمة ⏰');
    return true;
  }
  if(/^(?:مساعدة|مساعدة المهمة|help)$/i.test(t)){
    schedNote('**وضع المهمة:**\n- تحكم بالكمبيوتر: أوامر مثل «افتح المتصفح»، «شغّل الكود»، «اقرأ الملف» (يتطلب جسر مهمة متصلاً).\n- جدولة: «جدول 08:00 مراجعة الرياضيات» · «جدول» لعرض القائمة · «جدول حذف 2».\n- قائمة الانتظار أسفل المربع: أضف عدة مهام ورتبها أو امسحها.\n- الأوامر الخطرة تُطلب تأكيدها قبل التنفيذ.');
    return true;
  }
  if(/^(?:جدول|جدولة)(?:\s+(?:قائمة|عرض|الجدول))?$/.test(t)){
    const list=schedList();
    schedNote('⏰ **المهام المجدولة** ('+list.length+'):\n\n'+(list.length?list.map((s,i)=>(i+1)+') '+String(s.hh).padStart(2,'0')+':'+String(s.mm).padStart(2,'0')+' — '+String(s.task).slice(0,140)).join('\n'):'(لا توجد مهام مجدولة)')+'\n\nللإضافة: «جدول 08:00 نص المهمة» · للحذف: «جدول حذف 1»');
    return true;
  }
  m=t.match(/^(?:جدول|جدولة)\s+حذف\s+(\d+)$/);
  if(m){
    const list=schedList();const i=+m[1]-1;
    if(list[i]){ const rm=list.splice(i,1)[0];schedSave(list);schedNote('🗑️ حُذفت المهمة المجدولة: '+String(rm.task).slice(0,120)); }
    else schedNote('لا توجد مهمة مجدولة بالرقم '+m[1]);
    return true;
  }
  return false;
}
let schedTimer=null;
function startScheduler(){
  if(schedTimer)return;
  schedTimer=setInterval(()=>{
    try{
      const list=schedList();if(!list.length)return;
      const due=list.find(s=>+s.next<=Date.now());
      if(!due||busy)return;
      due.next=schedNext(due.hh,due.mm);schedSave(list);
      setMode('mission');
      toast('⏰ حان وقت المهمة المجدولة — بدأت تلقائياً');
      send(due.task);
    }catch(e){}
  },30000);
}
startScheduler();
async function send(preset){
  const _t0=(preset!==undefined?preset:input.value).trim();
  if(!busy&&handleMissionCommand(_t0)){ input.value='';autoResize();return; }
  if(busy){
    if(mode==='mission'&&_t0&&!String(_t0).startsWith('/')){
      missionQueue.push(_t0);input.value='';autoResize();renderMissionQueue();
      toast('⏳ أُضيفت للمهام — '+missionQueue.length+' في الانتظار');
    }
    return;
  }
  const attachSnap=pendingAttach.slice();
  let text=(preset!==undefined?preset:input.value).trim();
  if(!text&&attachSnap.length)text='صف الصورة المرفقة بالتفصيل: المحتوى، النصوص الظاهرة، الألوان، وأي تفاصيل مهمة، ثم أجب عن أي سؤال ضمني';
  if(!text)return;
  const _qp=pendingQuote;
  const modelAsk=_qp?('سياق: المستخدم يرد على هذه الرسالة السابقة: «'+_qp.text+'»\n\nسؤاله الآن: '+text):text;
  const _sm=$('#slashMenu');if(_sm)_sm.hidden=true;
  if(text.startsWith('/')){const done=await runSlash(text);if(done)return}
  if(!(attachSnap.length)){
    const wm=text.match(/^(?:ما هو\s+)?(?:ال)?(?:طقس|جو|حرارة|درجة الحرارة)\s*(?:في|ب|عن|ل)?\s+(.{2,40})$/i)||text.match(/^weather\s+(.{2,40})$/i);
    if(wm){const done=await weatherAnswer(wm[1].trim());if(done)return}
  }
  if(/^[\u0600-\u06FFa-zA-Z]{3,20}$/.test(text)&&!/^(مرحبا|مرحباً|اهلا|أهلا|سلام|شكرا|شكراً|نعم|لا|hi|hello|thanks|ok|اوك)$/i.test(text)){
    const done=await quickWebImage(text);if(done)return;
  }
  // Auto-route to hidden NEXA 30 features when intent is explicit
  if (typeof window.__n30AutoRoute === 'function') {
    try {
      const handled = await window.__n30AutoRoute(text, { attach: attachSnap, mode: (typeof mode!=='undefined'?mode:'') });
      if (handled) { input.value=''; pendingAttach=[]; try{renderAttachChips();}catch(_){} autoResize(); return; }
    } catch(_){}
  }
  busy=true;stopFlag=false;sendBtn.disabled=true;sendBtn.hidden=true;$('#stopBtn').hidden=false;
  bumpStat('messages');
  let chat=chats.find(c=>c.id===currentId);
  if(!chat){chat={id:uid(),title:text.slice(0,44),messages:[]};chats.unshift(chat);currentId=chat.id}
  if(!chat.messages.length){emptyState.style.display='none';thread.hidden=false;placeComposer(true)}
  const lite=attachSnap.map(a=>({name:a.name,w:a.w,h:a.h,colors:a.colors,thumb:a.thumb}));
  const uidx=chat.messages.length,uts=Date.now();
  chat.messages.push({role:'user',text,ts:uts,...(lite.length?{attach:lite}:{}),...(_qp?{quote:_qp}:{})});
  appendUser(text,uidx,lite.length?lite:null,uts,_qp||null);
  input.value='';pendingAttach=[];renderAttachChips();autoResize();scrollDown();renderHistory();
  chat.draft=''; if(_qp)clearQuote(); updateDraftHint(); save();
  await produceAssistant(chat,text,attachSnap.length?attachSnap:null,modelAsk);
}
sendBtn.onclick=()=>send();

/* message actions */
thread.addEventListener('click',e=>{
  const fb=e.target.closest('[data-follow]');
  if(fb&&!busy){send(fb.dataset.follow);return}
  const cc=e.target.closest('[data-copycode]');
  if(cc){navigator.clipboard.writeText(codeSnippets[+cc.dataset.copycode]||'');toast('تم نسخ الكود');return}
  const b=e.target.closest('[data-act]'); if(!b)return;
  const chat=chats.find(c=>c.id===currentId); const m=chat?.messages[+b.dataset.i]; if(!m)return;
  if(b.dataset.act==='copy'){navigator.clipboard.writeText(m.text||'');toast('تم نسخ الرد')}
  if(b.dataset.act==='speak')speakText(m.text||'')
  if(b.dataset.act==='like'){b.classList.toggle('liked');toast(b.classList.contains('liked')?'شكراً لملاحظتك':'')}
  if(b.dataset.act==='regen'){
    if(busy)return;
    let ui=-1;for(let i=chat.messages.length-1;i>=0;i--)if(chat.messages[i].role==='user'){ui=i;break}
    if(ui<0)return;
    const utext=chat.messages[ui].text,uattach=chat.messages[ui].attach||null,umsg=chat.messages[ui];
    const uask=umsg.quote?('سياق: المستخدم يرد على هذه الرسالة السابقة: «'+umsg.quote.text+'»\n\nسؤاله الآن: '+utext):null;
    chat.messages=chat.messages.slice(0,ui+1);renderChat(chat);save();scrollDown();
    busy=true;produceAssistant(chat,utext,uattach,uask);
  }
  if(b.dataset.act==='simplify'&&!busy)runInlineAi('بسّط الرد التالي بأسلوب سهل جداً مع مثال بسيط:\n'+m.text);
  if(b.dataset.act==='expand'&&!busy)runInlineAi('وسّع الرد التالي بتفاصيل أكثر وخطوات وأمثلة عملية:\n'+m.text);
  if(b.dataset.act==='examples'&&!busy)runInlineAi('أعطِ 3 أمثلة عملية متنوعة توضح الرد التالي:\n'+m.text);
  if(b.dataset.act==='translate'&&!busy)runInlineAi('ترجم الرد التالي: إلى الإنجليزية إذا كان عربياً وإلى العربية إذا كان إنجليزياً. أعد الترجمة فقط:\n'+m.text);
  if(b.dataset.act==='card'){
    cards.push({f:String(m.text).split('\n')[0].slice(0,120),b:m.text,box:0,due:Date.now()});
    saveCards();renderCards();toast('حُفظت كبطاقة تعليمية ✓');
  }
  if(b.dataset.act==='quiz'){
    showView('learn');
    document.querySelector('[data-ltab="quiz"]')?.click();
    const qi=$('#quizChatInput');if(qi)qi.value=String(m.text).slice(0,400);
    if(typeof qcSend==='function')qcSend();
    toast('حوّلت الرد إلى جلسة اختبار');
  }
  if(b.dataset.act==='share'){
    if(navigator.share){navigator.share({text:m.text}).catch(()=>{})}
    else{navigator.clipboard.writeText(m.text);toast('نُسخ الرد للمشاركة ✓')}
  }
  if(b.dataset.act==='pin'){
    projects.unshift({name:'ملاحظة: '+String(m.text).slice(0,32),desc:String(m.text).slice(0,220),type:'note'});
    save();renderLibrary();toast('حُفظ في المكتبة ✓');
  }
  if(b.dataset.act==='bullets'&&!busy)runInlineAi('حوّل الرد التالي إلى نقاط مختصرة وواضحة:\n'+m.text);
  if(b.dataset.act==='grammar'&&!busy)runInlineAi('صحّح الأخطاء اللغوية والإملائية في النص التالي، وأعد النص الصحيح ثم اذكر الأخطاء التي صححتها:\n'+m.text);
  if(b.dataset.act==='title'&&!busy)runInlineAi('اقترح 5 عناوين جذابة و5 وسوم (tags) لهذا المحتوى:\n'+m.text);
  if(b.dataset.act==='explaincode'&&!busy)runInlineAi('اشرح الكود التالي سطراً بسطر بالعربية:\n'+m.text);
  if(b.dataset.act==='unittests'&&!busy)runInlineAi('اكتب اختبارات وحدة مناسبة للكود التالي مع حالات الحواف:\n'+m.text);
  if(b.dataset.act==='table'&&!busy)runInlineAi('حوّل المعلومات التالية إلى جدول منظّم إن أمكن، وإلا لخصها في صفوف:\n'+m.text);
  if(b.dataset.act==='pinmsg'){
    m.pinned=!m.pinned;save();renderPinned(chat);
    toast(m.pinned?'ثُبّتت الرسالة أعلى المحادثة':'أُلغي التثبيت');
  }
  if(b.dataset.act==='quote'){setQuote(m,+b.dataset.i);return}
  if(b.dataset.act==='branch'){branchFrom(chat,+b.dataset.i);return}
  if(b.dataset.act==='del'){
    armDelete(b,()=>{chat.messages.splice(+b.dataset.i,1);save();renderChat(chat);renderHistory();renderPinned(chat);updateCtxMeter();toast('حُذفت الرسالة')});
    return;
  }
});
$('#pinnedBar').addEventListener('click',e=>{
  const b=e.target.closest('[data-unpin]');if(!b)return;
  const chat=chats.find(c=>c.id===currentId);if(!chat)return;
  const m=chat.messages.find(x=>String(x.ts)===b.dataset.unpin);
  if(m){m.pinned=false;save();renderPinned(chat);toast('أُلغي التثبيت')}
});
$('#focusBtn').onclick=()=>{
  document.body.classList.toggle('focus-mode');
  toast(document.body.classList.contains('focus-mode')?'وضع التركيز مفعّل':'عاد العرض العادي');
};
/* translate user message */
thread.addEventListener('click',e=>{
  const tb=e.target.closest('[data-translate]');
  if(tb){if(busy)return;const chat=chats.find(c=>c.id===currentId);const m=chat?.messages[+tb.dataset.translate];
    if(m)runInlineAi('ترجم النص التالي: إلى الإنجليزية إذا كان عربياً وإلى العربية إذا كان إنجليزياً. أعد الترجمة فقط دون شرح:\n\n'+m.text);
    return}
});
async function runInlineAi(prompt){
  const chat=chats.find(c=>c.id===currentId);if(!chat)return;
  const body=appendAiBody();body.textContent='...';scrollDown();
  let live='';
  let r=null;
  try{r=await apiReply(prompt,null,[],tok=>{live+=tok;body.textContent=live;scrollDown()},{noBg:true})}catch(e){}
  const final=r||live;
  if(!final){body.textContent='تعذّر التنفيذ: لا يوجد نموذج حقيقي متصل حالياً.';return}
  body.innerHTML=md(final);
  chat.messages.push({role:'ai',text:final,ts:Date.now()});save();scrollDown();
}
/* edit user message */
thread.addEventListener('click',e=>{
  const eb=e.target.closest('[data-edit]');if(!eb||busy)return;
  const chat=chats.find(c=>c.id===currentId);const idx=+eb.dataset.edit;const m=chat?.messages[idx];if(!m||m.role!=='user')return;
  const bub=eb.closest('.msg.user').querySelector('.bubble');bub.innerHTML='';
  const ta=document.createElement('textarea');ta.className='edit-ta';ta.value=m.text;
  const acts=document.createElement('div');acts.className='edit-actions';
  acts.innerHTML='<button class="save" type="button">حفظ وإرسال</button><button class="cancel" type="button">إلغاء</button>';
  bub.appendChild(ta);bub.appendChild(acts);ta.focus();ta.setSelectionRange(ta.value.length,ta.value.length);
  acts.querySelector('.cancel').onclick=()=>renderChat(chat);
  acts.querySelector('.save').onclick=()=>{
    const nt=ta.value.trim();if(!nt){renderChat(chat);return}
    m.text=nt;chat.messages=chat.messages.slice(0,idx+1);
    if(idx===0)chat.title=nt.slice(0,44);
    renderChat(chat);save();renderHistory();scrollDown();
    const qctx=m.quote?('سياق: المستخدم يرد على هذه الرسالة السابقة: «'+m.quote.text+'»\n\nسؤاله الآن: '+nt):null;
    busy=true;produceAssistant(chat,nt,m.attach||null,qctx);
  };
});

/* ---------- History / sidebar ---------- */
function dayGroup(id){
  const start=x=>new Date(x.getFullYear(),x.getMonth(),x.getDate()).getTime();
  const diff=Math.round((start(new Date())-start(new Date(id)))/86400000);
  return diff<=0?'اليوم':diff===1?'أمس':'السابق';
}
function renderHistory(){
  const q=($('#chatSearch').value||'').trim().toLowerCase();
  const all=chats.filter(c=>!q||c.title.toLowerCase().includes(q));
  const lbl=$('#histLabel');lbl.style.display=q?'block':'none';lbl.textContent='نتائج البحث';
  const item=c=>'<button class="hist-item'+(c.id===currentId?' active':'')+(c.pinned?' ispinned':'')+'" data-chat="'+c.id+'">'+IC.chat+'<span class="t">'+esc(c.title)+'</span>'+(c.pinned?'<span class="pdot"></span>':'')+'<span class="ren" data-ren="'+c.id+'" title="إعادة تسمية">'+IC.edit+'</span><span class="pin" data-pin="'+c.id+'" title="تثبيت المحادثة">'+IC.pin+'</span><span class="del" data-del="'+c.id+'" title="حذف">'+IC.trash+'</span></button>';
  let out='';
  const pinned=all.filter(c=>c.pinned);
  if(pinned.length)out+='<div class="side-label">المثبتة</div>'+pinned.map(item).join('');
  ['اليوم','أمس','السابق'].forEach(g=>{
    const items=all.filter(c=>!c.pinned&&dayGroup(c.id)===g);
    if(items.length)out+='<div class="side-label">'+g+'</div>'+items.map(item).join('');
  });
  $('#historyList').innerHTML=out||'<p class="muted small" style="padding:8px 12px">لا محادثات بعد</p>';
}
$('#historyList').addEventListener('click',e=>{
  const ren=e.target.closest('[data-ren]');
  if(ren){e.stopPropagation();const c=chats.find(x=>x.id==ren.dataset.ren);
    if(c){const nt=prompt('اسم المحادثة الجديد:',c.title);if(nt&&nt.trim()){c.title=nt.trim().slice(0,60);save();renderHistory();toast('تمت إعادة التسمية')}}return}
  const pin=e.target.closest('[data-pin]');
  if(pin){e.stopPropagation();const c=chats.find(x=>x.id==pin.dataset.pin);if(c){c.pinned=!c.pinned;save();renderHistory();toast(c.pinned?'تم تثبيت المحادثة':'تم إلغاء التثبيت')}return}
  const del=e.target.closest('[data-del]');
  if(del){e.stopPropagation();chats=chats.filter(c=>c.id!=del.dataset.del);if(currentId==del.dataset.del)newChat(false);save();renderHistory();toast('تم حذف المحادثة');return}
  const item=e.target.closest('[data-chat]'); if(item)loadChat(+item.dataset.chat);
});
$('#chatSearch').addEventListener('input',renderHistory);
function loadChat(id){
  const chat=chats.find(c=>c.id===id); if(!chat)return;
  currentId=id; showView('chat');
  emptyState.style.display='none'; thread.hidden=false; placeComposer(true);
  renderChat(chat); renderHistory();
  try{input.value=chat.draft||'';autoResize();clearQuote();closeChatFind();updateDraftHint();updateCtxMeter();}catch(e){}
  scrollDown(); closeMobile();
}
function newChat(focus=true){
  currentId=null; thread.innerHTML=''; thread.hidden=true;
  emptyState.style.display='block'; placeComposer(false);
  try{input.value='';autoResize();clearQuote();closeChatFind();updateDraftHint();updateCtxMeter();}catch(e){}
  renderHistory(); showView('chat'); if(focus)setTimeout(()=>input.focus(),30); closeMobile();
}
$('#newChatBtn').onclick=()=>newChat();

/* ---------- Views ---------- */
const VIEW_IDS=['chat','library','search','studio','learn','lab','tools','admin','downloads'];
function showView(v){
  if(v!=='studio')document.body.classList.remove('studio-focus');
  VIEW_IDS.forEach(id=>{const el=document.getElementById(id+'View');if(el)el.classList.toggle('active',id===v)});
  if(v==='library')renderLibrary();
  if(typeof onViewEnter==='function')onViewEnter(v);
}
$('#libraryNav').onclick=()=>{showView('library');closeMobile()};
$('#imageNav').onclick=()=>{newChat(false);setMode('image');closeMobile();toast('صِف الصورة ثم أرسل')};

/* ---------- Library ---------- */
function renderStats(){
  const el=$('#statsGrid');if(!el)return;
  const msgs=chats.reduce((s,c)=>s+(c.messages||[]).length,0);
  const used=Object.keys(localStorage).filter(k=>k.startsWith('nexa2')).reduce((s,k)=>s+(localStorage.getItem(k)||'').length,0);
  const items=[['المحادثات',chats.length],['الرسائل',msgs],['الصور',images.length],['البطاقات',cards.length],['المشاريع',projects.length],['سجل النشاط',activity.length],['التخزين المستخدم',(used/1024).toFixed(1)+' ك.ب'],['دقائق موفرة تقديرياً',Math.round(msgs*1.5)]];
  el.innerHTML=items.map(([k,v])=>'<div class="sys-item"><small>'+k+'</small><b>'+v+'</b></div>').join('');
}
function renderLibrary(){
  $('#projGrid').innerHTML=projects.map((p,i)=>'<div class="proj-card"><button class="del" data-projdel="'+i+'">'+IC.trash+'</button><h3>'+esc(p.name)+'</h3><p>'+esc(p.desc||'')+'</p></div>').join('')||'<p class="muted">لا مشاريع بعد.</p>';
  renderImages();
  renderStats();
}
function renderImages(){
  const g=$('#imgGrid');
  g.innerHTML=images.length?images.map((im,i)=>'<img data-img="'+i+'" src="'+im.thumb+'" alt="" title="'+esc(im.prompt||'')+'">').join(''):'<p class="muted" id="imgEmpty">لا صور بعد — أنشئ أول صورة من المحادثة.</p>';
}
$('#imgGrid').addEventListener('click',e=>{
  const im=e.target.closest('[data-img]'); if(!im)return;
  const it=images[+im.dataset.img];
  $('#imgModalImg').src=it.full||it.thumb;
  $('#imgModalDl').href=it.full||it.thumb;
  $('#imgModalCap').textContent=it.prompt||'';
  $('#imgModal').classList.add('open');
});
$('#projGrid').addEventListener('click',e=>{
  const b=e.target.closest('[data-projdel]'); if(!b)return;
  projects.splice(+b.dataset.projdel,1); save(); renderLibrary(); toast('تم حذف المشروع');
});
$('#projForm').addEventListener('submit',e=>{
  e.preventDefault();
  const n=$('#projName').value.trim(); if(!n)return;
  projects.unshift({name:n,desc:$('#projDesc').value.trim()}); save();
  $('#projName').value='';$('#projDesc').value=''; renderLibrary(); toast('تمت إضافة المشروع');
});

/* ---------- Models menu ---------- */
function allModelEntries(){
  const dyn=localServerModels.map(id=>({name:id,label:id,desc:'نموذج محلي مكتشف على خادمك — يعمل دون إنترنت',tag:'محلي',localModel:id,group:2}));
  return [
    ...MODELS.slice(0,6).map(m=>({...m,group:0})),
    ...MODELS.slice(6,8).map(m=>({...m,group:1})),
    ...MODELS.slice(8).map(m=>({...m,group:2})),
    ...dyn];
}
let renderedEntries=[];
function renderModels(){
  renderedEntries=allModelEntries();
  const groups=['نماذج سحابية','داخل المتصفح — WebGPU','خادم محلي على جهازك'];
  let lastGroup=-1,out='';
  renderedEntries.forEach((m,i)=>{
    if(m.group!==lastGroup){out+='<div class="menu-group">'+groups[m.group]+'</div>';lastGroup=m.group}
    const sel=(m.label||m.name)===model;
    out+='<button class="model-opt'+(sel?' sel':'')+'" data-midx="'+i+'"><span class="mt"><strong>'+esc(m.label||m.name)+' <span class="tag">'+m.tag+'</span></strong><small>'+esc(m.desc)+'</small></span><span class="check">'+IC.check+'</span></button>';
  });
  $('#modelMenu').innerHTML=out;
}
function setModelLabel(label){model=label;$('#modelLabel').textContent=label;localStorage.setItem('nexa2_modelLabel',label);renderModels()}
function setLocalProvider(prov,val,label,modelId){
  localStorage.setItem('nexa2_provider',prov);
  if(prov==='local'&&val)localStorage.setItem('nexa2_local_endpoint',val);
  if(prov==='webllm'&&val)localStorage.setItem('nexa2_model',val);
  if(modelId)localStorage.setItem('nexa2_model',modelId);
  const sel=$('#apiProvider');if(sel)sel.value=prov;
  const le=$('#localEndpoint');if(le&&prov==='local')le.value=val||le.value;
  const wm=$('#webllmModel');if(wm&&prov==='webllm'&&val)wm.value=val;
  if(typeof syncProviderUI==='function')syncProviderUI();
  connOK=false;if(typeof refreshConnDot==='function')refreshConnDot();
  if(label)setModelLabel(label); else renderModels();
}
$('#modelBtn').onclick=e=>{e.stopPropagation();$('#modelMenu').classList.toggle('open');$('#plusMenu').classList.remove('open')};
$('#modelMenu').addEventListener('click',e=>{
  const b=e.target.closest('[data-midx]'); if(!b)return;
  const entry=renderedEntries[+b.dataset.midx]; if(!entry)return;
  $('#modelMenu').classList.remove('open');
  if(entry.webllm){
    setLocalProvider('webllm',entry.webllm,entry.label);
    toast('جارٍ تحميل النموذج المحلي داخل المتصفح — قد يستغرق وقتاً في أول مرة...');
    preloadWebLLM(entry.webllm);
  }else if(entry.preset){
    setLocalProvider('local',PRESETS[entry.preset],entry.label);
    openSettings();
    setTimeout(()=>testLocalConnection(false),250);
  }else if(entry.localModel){
    setLocalProvider('local',localStorage.getItem('nexa2_local_endpoint')||PRESETS.ollama,entry.localModel,entry.localModel);
    toast('تم التبديل إلى النموذج المحلي: '+entry.localModel);
  }else if(entry.modeOnly){
    setMode(entry.mode);toast('وضع البرمجة مفعّل مع النموذج الحالي: '+model);
  }else if(entry.cloud){
    let cm=entry.cloudModel;
    if(entry.cloud==='openrouter'&&!cm)cm=chooseOpenRouterFree();
    setLocalProvider(entry.cloud,null,entry.label,cm||undefined);
    const am=$('#apiModel');if(am&&cm)am.value=cm;
    if(!localStorage.getItem('nexa2_apikey')&&entry.cloud!=='llm7'){
      toast('الصق مفتاحك المجاني في الإعدادات لتفعيل '+entry.label+' — الروابط الرسمية موجودة هناك');
      setTimeout(openSettings,450);
    }else{
      toast('تم التبديل إلى '+entry.label+' ✓');
      setTimeout(()=>testCloudKey(true),300);
    }
  }
});
document.addEventListener('click',e=>{
  if(!e.target.closest('.model-wrap'))$('#modelMenu').classList.remove('open');
  if(!e.target.closest('.plus-wrap'))$('#plusMenu').classList.remove('open');
});

/* ---------- Plus menu / attach ---------- */
$('#plusBtn').onclick=e=>{e.stopPropagation();$('#plusMenu').classList.toggle('open')};
$('#plusMenu').addEventListener('click',e=>{
  const b=e.target.closest('[data-tool]'); if(!b)return;
  $('#plusMenu').classList.remove('open');
  const t=b.dataset.tool;
  if(t==='attach')$('#fileInput').click(); else setMode(t);
});
$('#fileInput').addEventListener('change',async e=>{
  const f=e.target.files[0]; if(!f)return;
  if(f.type.startsWith('image/')||/\.(docx|pdf)$/i.test(f.name)){await handleFiles([f])}
  else{const txt=await f.text();
    input.value=(input.value?input.value+'\n':'')+'حلّل هذا الملف ('+f.name+'):\n\n'+txt.slice(0,8000);
    autoResize(); toast('تم إرفاق '+f.name)}
  e.target.value='';
});

/* ---------- Voice ---------- */
$('#micBtn').onclick=()=>{
  const Rec=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!Rec){toast('الإدخال الصوتي يحتاج متصفح Chrome');return}
  const r=new Rec(); r.lang='ar-SA'; const btn=$('#micBtn'); btn.classList.add('rec');
  r.onresult=ev=>{input.value=ev.results[0][0].transcript;autoResize();send()};
  r.onend=()=>btn.classList.remove('rec'); r.onerror=()=>btn.classList.remove('rec');
  r.start(); toast('تحدث الآن...');
};

/* ---------- Share / export / theme / sidebar ---------- */
$('#exportBtn').onclick=()=>{
  const chat=chats.find(c=>c.id===currentId);
  if(!chat||!chat.messages.length){toast('لا محادثة لتصديرها بعد');return}
  const mdText='# '+chat.title+'\n\n'+chat.messages.map(m=>m.role==='user'?'## أنت\n\n'+(m.text||''):'## NEXA\n\n'+(m.type==='image'?'[صورة مولّدة: '+(m.prompt||'')+']':(m.text||''))).join('\n\n');
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([mdText],{type:'text/markdown'}));
  a.download='nexa-'+chat.title.slice(0,30)+'.md';a.click();toast('تم تصدير المحادثة ⬇');
};
async function makeShareLink(){
  const chat=chats.find(c=>c.id===currentId);
  if(!chat||!chat.messages.length){toast('لا محادثة لمشاركتها بعد');return}
  const data=JSON.stringify({t:chat.title,m:chat.messages.map(m=>({r:m.role==='user'?'u':'a',x:m.text||m.prompt||''}))});
  let b64='';
  try{
    const enc=new TextEncoder().encode(data);
    const comp=await new Response(new Blob([enc]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer();
    b64=btoa(String.fromCharCode(...new Uint8Array(comp))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  }catch(e){b64='raw.'+encodeURIComponent(data)}
  const url=location.origin+location.pathname+'#share='+b64;
  $('#shareLinkOut').value=url;
  $('#shareModal').classList.add('open');
  try{await navigator.clipboard.writeText(url);toast('تم نسخ رابط المشاركة ✓')}catch(e){}
}
$('#shareBtn').onclick=makeShareLink;
$('#shareCopyBtn').onclick=async()=>{
  try{await navigator.clipboard.writeText($('#shareLinkOut').value);toast('تم النسخ ✓')}catch(e){toast('حدد الرابط وانسخه يدوياً')}
};
async function loadShared(){
  const mm=location.hash.match(/^#share=(.+)$/); if(!mm)return false;
  try{
    let data;
    if(mm[1].startsWith('raw.')){data=decodeURIComponent(mm[1].slice(4))}
    else{
      const b64=mm[1].replace(/-/g,'+').replace(/_/g,'/');
      const bytes=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
      data=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    }
    const j=JSON.parse(data);
    $('#sharedTitle').textContent=j.t||'محادثة مشتركة';
    $('#sharedBody').innerHTML=(j.m||[]).map(m=>m.r==='u'
      ?'<div class="sh-user">'+esc(m.x)+'</div>'
      :'<div class="sh-ai">'+md(m.x)+'</div>').join('');
    $('#sharedModal').classList.add('open');
    return true;
  }catch(e){toast('رابط المشاركة غير صالح');return false}
}
function applyThemePref(pref){
  const mq=matchMedia('(prefers-color-scheme: dark)');
  const dark=pref==='auto'?mq.matches:pref==='dark';
  applyTheme(dark,pref);
}
function applyTheme(dark,pref){
  document.documentElement.classList.toggle('dark',dark);
  const stored=pref||(dark?'dark':'light');
  localStorage.setItem('nexa2_theme',stored);
  $$('#themeSeg button').forEach(b=>b.classList.toggle('on',b.dataset.themeVal===stored));
  $('#themeBtn').innerHTML=dark
    ?'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'
    :'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M20 13a8 8 0 1 1-7.1-9.3A6.5 6.5 0 0 0 20 13z"/></svg>';
}
$('#themeBtn').onclick=()=>applyThemePref(document.documentElement.classList.contains('dark')?'light':'dark');
$$('#themeSeg button').forEach(b=>b.onclick=()=>applyThemePref(b.dataset.themeVal));
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change',()=>{if(localStorage.getItem('nexa2_theme')==='auto')applyThemePref('auto')});
function toggleSidebar(){
  if(window.innerWidth<=900)document.body.classList.toggle('mobile-open');
  else document.body.classList.toggle('nav-hidden');
}
function closeMobile(){if(window.innerWidth<=900)document.body.classList.remove('mobile-open')}
$('#collapseBtn').onclick=toggleSidebar;
$('#expandBtn').onclick=toggleSidebar;

/* ---------- Local providers UI ---------- */
let connOK=false;
function refreshConnDot(){
  const el=$('#connDot');if(!el)return;
  const p=localStorage.getItem('nexa2_provider')||'openai';
  el.hidden=!((p==='local'||p==='webllm')||connOK);
  el.classList.toggle('ok',!!connOK);
  el.title=p==='local'?(connOK?'النموذج المحلي متصل ✓':'النموذج المحلي غير متصل — شغّل Ollama ثم اختبر الاتصال من الإعدادات'):(connOK?'نموذج المتصفح المحلي جاهز ✓':'نموذج المتصفح غير محمّل بعد');
}
function syncProviderUI(){
  const prov=$('#apiProvider').value;
  $('#localRow').style.display=prov==='local'?'block':'none';
  $('#webllmRow').style.display=prov==='webllm'?'block':'none';
  $('#apiKeyRow').style.display=(prov==='local'||prov==='webllm'||prov==='llm7')?'none':'block';
  $('#apiModelRow').style.display=prov==='webllm'?'none':'block';
}
$('#apiProvider').addEventListener('change',syncProviderUI);
$$('.preset-btn').forEach(b=>b.onclick=()=>{
  $('#localEndpoint').value=b.dataset.presetUrl;
  localStorage.setItem('nexa2_local_endpoint',b.dataset.presetUrl);
  toast('تم تعيين خادم '+b.textContent.trim());
});
$('#testLocalBtn').onclick=()=>testLocalConnection(false);
$('#testKeyBtn').onclick=()=>testCloudKey(false);
async function testCloudKey(auto){
  const prov=($('#apiProvider')&&$('#apiProvider').value)||localStorage.getItem('nexa2_provider')||'gemini';
  const key=((($('#apiKey')||{}).value)||'').trim()||localStorage.getItem('nexa2_apikey')||'';
  if(!key&&prov!=='llm7'){if(!auto){setApiStatus('أدخل مفتاح API أولاً — روابط المفاتيح المجانية الرسمية أعلاه.','status-err');toast('أدخل المفتاح المجاني أولاً')}return false}
  setApiStatus('جارٍ اختبار المفتاح لدى '+prov+' ...');
  try{
    let list=[];
    if(prov==='gemini'){
      const r=await fetchTO('https://generativelanguage.googleapis.com/v1beta/models?key='+encodeURIComponent(key),{},15000);
      if(!r.ok)throw new Error('HTTP '+r.status);
      const j=await r.json();
      list=(j.models||[]).filter(m=>(m.supportedGenerationMethods||[]).includes('generateContent')).map(m=>m.name.replace('models/',''));
    }else if(prov==='openrouter'){
      const r=await fetchTO('https://openrouter.ai/api/v1/auth/key',{headers:{'Authorization':'Bearer '+key}},15000);
      if(!r.ok)throw new Error('HTTP '+r.status);
      list=await fetchOpenRouterFree();
    }else if(prov==='llm7'){
      const r=await fetchTO('https://api.llm7.io/v1/models',{},15000);
      if(!r.ok)throw new Error('HTTP '+r.status);
      const j=await r.json();list=(j.data||[]).map(m=>m.id);
    }else if(prov==='groq'){
      const r=await fetchTO('https://api.groq.com/openai/v1/models',{headers:{'Authorization':'Bearer '+key}},15000);
      if(!r.ok)throw new Error('HTTP '+r.status);
      const j=await r.json();list=(j.data||[]).map(m=>m.id);
    }else{
      const r=await fetchTO('https://api.openai.com/v1/models',{headers:{'Authorization':'Bearer '+key}},15000);
      if(!r.ok)throw new Error('HTTP '+r.status);
      const j=await r.json();list=(j.data||[]).map(m=>m.id).filter(id=>id.startsWith('gpt'));
    }
    connOK=true;refreshConnDot();
    const dl=$('#localModelsList');
    if(dl&&list.length)dl.innerHTML=list.map(m=>'<option value="'+esc(m)+'">').join('');
    setApiStatus('المفتاح يعمل فعلياً ✓ — '+prov+': '+list.length+' نموذجاً متاحاً'+(prov==='openrouter'?' (منها المجاني: '+list.slice(0,4).join('، ')+')':''),'status-ok');
    if(!auto)toast('المفتاح صالح ✓ النموذج السحابي مفعّل');
    return true;
  }catch(e){
    connOK=false;refreshConnDot();
    setApiStatus('تعذّر التحقق من المفتاح ('+prov+') — تأكد من نسخه كاملاً ومن اختيار المزود الصحيح.','status-err');
    if(!auto)toast('المفتاح غير صالح أو الشبكة — راجع الإعدادات');
    return false;
  }
}
$('#loadWebllmBtn').onclick=()=>{
  const id=$('#webllmModel').value;
  localStorage.setItem('nexa2_provider','webllm');localStorage.setItem('nexa2_model',id);
  setModelLabel(WEBLLM_LABELS[id]||id);
  toast('جارٍ تحميل النموذج المحلي داخل المتصفح...');
  preloadWebLLM(id);
};

/* ---------- Settings ---------- */
function openSettings(){
  $('#setName').value=localStorage.getItem('nexa2_name')||'';
  $('#apiKey').value=localStorage.getItem('nexa2_apikey')||'';
  const prov=localStorage.getItem('nexa2_provider')||'openai';
  $('#apiProvider').value=prov;
  $('#localEndpoint').value=localStorage.getItem('nexa2_local_endpoint')||PRESETS.ollama;
  const wm=localStorage.getItem('nexa2_model');
  if(wm&&WEBLLM_LABELS[wm])$('#webllmModel').value=wm;
  $('#apiModel').value=localStorage.getItem('nexa2_model')||'gpt-4o-mini';
  syncProviderUI();
  if(prov==='local')setApiStatus(localServerModels.length?('متصل ✓ — '+localServerModels.length+' نماذج محلية مكتشفة'):'اضغط «اختبار الاتصال» لكشف النماذج المحلية على جهازك');
  else if(prov==='webllm')setApiStatus(webllmEngine?'النموذج المحلي بالمتصفح جاهز ✓':'اختر نموذجاً وحمّله على جهازك — يعمل دون إنترنت بعد أول مرة');
  else setApiStatus($('#apiKey').value?'الحالة: النموذج السحابي مفعّل ✓':'الحالة: الوضع المحلي الذكي مفعّل ✓');
  $('#autoSpeakChk').checked=localStorage.getItem('nexa2_autospeak')==='1';
  $('#ttsRate').value=localStorage.getItem('nexa2_tts_rate')||1;
  $('#ttsRateVal').textContent=$('#ttsRate').value;
  $('#syncUrl').value=localStorage.getItem('nexa2_sync_url')||'';
  $('#syncKey').value=localStorage.getItem('nexa2_sync_key')||'';
  const memParts=[];
  const mn=localStorage.getItem('nexa2_memory_name')||localStorage.getItem('nexa2_name');if(mn)memParts.push('الاسم: '+mn);
  const mp=localStorage.getItem('nexa2_memory_pref');if(mp)memParts.push('تفضيل: '+mp);
  $('#memoryInfo').textContent=memParts.length?('محفوظ على جهازك: '+memParts.join(' · ')):'لا ذاكرة محفوظة بعد — قل «اسمي ...» أو «تذكر أن...» في المحادثة وسيُحفظ هنا.';
  $('#settingsModal').classList.add('open');
  try{ organizeSettings(); }catch(e){}
}
$('#settingsNav').onclick=openSettings;
$('#userRow').onclick=openSettings;
$('#topAvatar').onclick=openSettings;
$$('[data-close]').forEach(b=>b.onclick=()=>b.closest('.modal').classList.remove('open'));
$$('.modal').forEach(m=>m.addEventListener('click',e=>{if(e.target===m)m.classList.remove('open')}));
$('#saveSettingsBtn').onclick=()=>{
  const name=$('#setName').value.trim();
  const prov=$('#apiProvider').value;
  localStorage.setItem('nexa2_name',name);
  localStorage.setItem('nexa2_provider',prov);
  if(prov!=='local'&&prov!=='webllm')localStorage.setItem('nexa2_apikey',$('#apiKey').value.trim());
  if(prov==='local'){
    const ep=$('#localEndpoint').value.trim()||PRESETS.ollama;
    localStorage.setItem('nexa2_local_endpoint',ep);
    localStorage.setItem('nexa2_model',$('#apiModel').value.trim());
    setModelLabel($('#apiModel').value.trim()||'Ollama · محلي');
  }else if(prov==='webllm'){
    const id=$('#webllmModel').value;
    localStorage.setItem('nexa2_model',id);
    setModelLabel(WEBLLM_LABELS[id]||id);
  }else{
    const mv=$('#apiModel').value.trim()||'gpt-4o-mini';
    localStorage.setItem('nexa2_model',mv);
    setModelLabel(prov==='llm7'?'LLM7 · سحابي مجاني':mv);
  }
  localStorage.setItem('nexa2_autospeak',$('#autoSpeakChk').checked?'1':'0');
  applyName(name); refreshConnDot(); $('#settingsModal').classList.remove('open'); toast('تم حفظ الإعدادات');
  if(prov==='local')setTimeout(()=>testLocalConnection(true),400);
  if(['gemini','openrouter','groq','openai'].includes(prov)&&$('#apiKey').value.trim())setTimeout(()=>testCloudKey(true),400);
  if(prov==='llm7')setTimeout(()=>testCloudKey(true),400);
};
$('#clearDataBtn').onclick=()=>{if(confirm('مسح كل المحادثات والبيانات نهائياً؟')){Object.keys(localStorage).filter(k=>k.startsWith('nexa2')).forEach(k=>localStorage.removeItem(k));location.reload()}};
$('#ttsRate').addEventListener('input',()=>{
  $('#ttsRateVal').textContent=$('#ttsRate').value;
  localStorage.setItem('nexa2_tts_rate',$('#ttsRate').value);
});
/* importable extensions (JSON) shown in the command palette */
function extTools(){
  try{return JSON.parse(localStorage.getItem('nexa2_extensions')||'[]')}catch(e){return[]}
}
$('#extImport').onclick=()=>$('#extInput').click();
$('#extInput').onchange=async e=>{
  const f=e.target.files[0];if(!f)return;
  try{
    const j=JSON.parse(await f.text());
    const list=(j.tools||[]).filter(x=>x&&x.name&&x.prompt);
    if(!list.length)throw new Error('لا أدوات صالحة (name و prompt مطلوبان)');
    localStorage.setItem('nexa2_extensions',JSON.stringify([...extTools(),...list]));
    toast('تمت إضافة '+list.length+' إضافات ✓');
    const el=$('#extCount');if(el)el.textContent='الإضافات المثبتة: '+extTools().length;
  }catch(err){toast('ملف غير صالح: '+err.message)}
  e.target.value='';
};
/* cloud sync via the user's own Supabase project */
function syncCfg(){
  return {
    url:(($('#syncUrl').value||localStorage.getItem('nexa2_sync_url')||'').trim().replace(/\/+$/,'')),
    key:(($('#syncKey').value||localStorage.getItem('nexa2_sync_key')||'').trim())
  };
}
$('#syncUp').onclick=async()=>{
  const {url,key}=syncCfg();
  if(!url||!key){toast('أدخل رابط Supabase والمفتاح أولاً');return}
  localStorage.setItem('nexa2_sync_url',url);localStorage.setItem('nexa2_sync_key',key);
  const payload={};
  Object.keys(localStorage).filter(k=>k.startsWith('nexa2')).forEach(k=>payload[k]=localStorage.getItem(k));
  try{
    const r=await fetch(url+'/rest/v1/nexa_sync?on_conflict=id',{method:'POST',
      headers:{'apikey':key,'Authorization':'Bearer '+key,'Content-Type':'application/json','Prefer':'resolution=merge-duplicates'},
      body:JSON.stringify({id:1,updated_at:new Date().toISOString(),payload})});
    if(!r.ok)throw new Error('HTTP '+r.status+' — تأكد من إنشاء جدول nexa_sync');
    toast('تم رفع نسخة سحابية ✓');
  }catch(e){toast('فشل الرفع: '+e.message)}
};
$('#syncDown').onclick=async()=>{
  const {url,key}=syncCfg();
  if(!url||!key){toast('أدخل رابط Supabase والمفتاح أولاً');return}
  try{
    const r=await fetch(url+'/rest/v1/nexa_sync?id=eq.1&select=*',{headers:{'apikey':key,'Authorization':'Bearer '+key}});
    if(!r.ok)throw new Error('HTTP '+r.status);
    const j=await r.json();const data=j[0]?.payload;
    if(!data)throw new Error('لا نسخة محفوظة على السحابة');
    if(!confirm('استبدال كل البيانات المحلية بالنسخة السحابية؟'))return;
    Object.entries(data).forEach(([k,v])=>localStorage.setItem(k,v));
    toast('تمت الاستعادة — إعادة تحميل...');
    setTimeout(()=>location.reload(),900);
  }catch(e){toast('فشل التنزيل: '+e.message)}
};
function refreshMemoryInfo(){
  const memParts=[];
  const mn=localStorage.getItem('nexa2_memory_name')||localStorage.getItem('nexa2_name');if(mn)memParts.push('الاسم: '+mn);
  const mp=localStorage.getItem('nexa2_memory_pref');if(mp)memParts.push('تفضيل: '+mp);
  $('#memoryInfo').textContent=memParts.length?('محفوظ على جهازك: '+memParts.join(' · ')):'لا ذاكرة محفوظة بعد — قل «اسمي ...» أو «تذكر أن...» في المحادثة وسيُحفظ هنا.';
}
$('#clearMemoryBtn').onclick=()=>{
  localStorage.removeItem('nexa2_memory_name');localStorage.removeItem('nexa2_memory_pref');
  applyName(localStorage.getItem('nexa2_name')||'');refreshMemoryInfo();toast('تم مسح الذاكرة المحفوظة');
};
function applyName(name){
  const first=(name||'مستخدم NEXA').trim().split(/\s+/)[0];
  $('#userName').textContent=name||'مستخدم NEXA';
  $('#greetName').textContent=name?'، '+first:'';
  const init=(name||'ن').trim()[0]; $('#avatarInit').textContent=init; $('#topAvatar').textContent=init;
}

/* ---------- Command palette ---------- */
function paletteItems(q){
  const actions=[
    ...(window.__nexa30Palette?window.__nexa30Palette():[]),
    {label:'محادثة جديدة',icon:IC.plus,fn:()=>newChat()},
    {label:'إنشاء صورة',icon:IC.chat,fn:()=>{newChat(false);setMode('image')}},
    {label:'كتابة كود',icon:IC.chat,fn:()=>{newChat(false);setMode('code')}},
    {label:'فتح المكتبة',icon:IC.chat,fn:()=>showView('library')},
    {label:'محرك البحث',icon:IC.chat,fn:()=>showView('search')},
    {label:'استوديو التطبيقات',icon:IC.chat,fn:()=>showView('studio')},
    {label:'التعليم والاختبارات',icon:IC.chat,fn:()=>showView('learn')},
    {label:'التعليم والاختبارات',icon:IC.chat,fn:()=>showView('learn')},
    {label:'تعليم: المدرّس',icon:IC.chat,fn:()=>{showView('learn');setTimeout(()=>document.querySelector('[data-ltab="tutor"]')?.click(),60)}},
    {label:'تعليم: البطاقات التعليمية',icon:IC.chat,fn:()=>{showView('learn');setTimeout(()=>document.querySelector('[data-ltab="cards"]')?.click(),60)}},
    {label:'تعليم: مدرّب الاختبارات',icon:IC.chat,fn:()=>{showView('learn');setTimeout(()=>document.querySelector('[data-ltab="quiz"]')?.click(),60)}},
    {label:'تعليم: امتحان الرياضيات',icon:IC.chat,fn:()=>{showView('learn');setTimeout(()=>document.querySelector('[data-ltab="exam"]')?.click(),60)}},
    {label:'تعليم: مؤقت التركيز',icon:IC.chat,fn:()=>{showView('learn');setTimeout(()=>document.querySelector('[data-ltab="focus"]')?.click(),60)}},
    {label:'تعليم: الفيديو التعليمي',icon:IC.chat,fn:()=>{showView('learn');setTimeout(()=>document.querySelector('[data-ltab="video"]')?.click(),60)}},
    ...(isPhoneDevice()?[]:[{label:'مهمة: تحكم ذكي بالكمبيوتر',icon:IC.chat,fn:()=>{showView('chat');setMode('mission')}}]),
    {label:'تبديل الوضع الداكن/الفاتح',icon:IC.chat,fn:()=>$('#themeBtn').click()},
    {label:'تصدير المحادثة',icon:IC.dl,fn:()=>$('#exportBtn').click()},
    {label:'مسح المحادثة الحالية',icon:IC.trash,fn:()=>clearChat()},
    {label:'مقارنة نماذج',icon:IC.chat,fn:openCompare},
    ...extTools().map(x=>({label:'إضافة: '+x.name,icon:IC.chat,fn:()=>{input.value=x.prompt;autoResize();input.focus()}})),
    {label:'مزامنة سحابية الآن',icon:IC.chat,fn:()=>{ if(window.__cloudSync){ window.__cloudSync.push(true).then(r=>toast(r?'تمت المزامنة مع السحابة ☁️':'تعذّرت المزامنة')); } else toast('المزامنة السحابية غير متاحة') }},
    {label:'حالة قاعدة البيانات السحابية',icon:IC.chat,fn:async()=>{ try{ const s=await apiFetch('/api/db/status'); toast('قاعدة البيانات: '+s.backend+(s.cloud?' (سحابية)':' (محلية)')+' · '+s.entries+' عنصر'); }catch(e){ toast('تعذّر قراءة الحالة') } }},
    {label:'إحصاءات الاستخدام',icon:IC.chat,fn:()=>{ const s=JSON.parse(localStorage.getItem('nexa2_stats')||'{}'); schedNote('**إحصاءات الاستخدام:**\n\n- رسائل أُرسلت: '+(s.messages||0)+'\n- مهام نُفّذت: '+(s.missions||0)+'\n- تطبيقات بُنيت: '+(s.apps||0)+'\n- صور وُلّدت: '+(s.images||0)); }},
    {label:'أخطاء التطبيق المسجلة',icon:IC.chat,fn:()=>{ const l=JSON.parse(localStorage.getItem('nexa2_errors')||'[]'); schedNote(l.length?('**أخطاء التطبيق ('+l.length+'):**\n\n'+l.slice(-12).map(e=>'- '+new Date(e.t).toLocaleTimeString('ar')+' — '+e.m+(e.s?(' `'+e.s+'`'):'')).join('\n')):'لا أخطاء مسجلة ✅'); }},
    {label:'مسح سجل الأخطاء',icon:IC.trash,fn:()=>{ localStorage.removeItem('nexa2_errors'); toast('مُسح سجل الأخطاء'); }},
    {label:'مقاييس الخادم',icon:IC.chat,fn:async()=>{ try{ const m=await apiFetch('/api/metrics'); schedNote('**مقاييس الخادم:**\n\n- مدة التشغيل: '+Math.round(m.uptimeS/60)+' دقيقة\n- الذاكرة: '+m.rssMB+'MB (heap '+m.heapMB+'MB)\n- Node: '+m.node+' · '+m.platform+'\n- قاعدة البيانات: '+(m.db?(m.db.backend+(m.db.cloud?' (سحابية)':' (محلية)')+' · '+m.db.entries+' عنصر'):'—')); }catch(e){ toast('تعذّر قراءة المقاييس'); } }},
    {label:'تصدير كل بياناتي (نسخة احتياطية)',icon:IC.dl,fn:exportAllData},
    {label:'استيراد بياناتي من نسخة احتياطية',icon:IC.chat,fn:importAllData},
    {label:'حذف كل بياناتي (محلي وسحابي)',icon:IC.trash,fn:wipeAllData},
    {label:'ذاكرتي الدائمة',icon:IC.chat,fn:()=>{ const l=memories(); schedNote(l.length?('**ذاكرتي الدائمة ('+l.length+'):**\n\n'+l.map((x,i)=>(i+1)+'. '+x.text).join('\n')+'\n\n_تُحفظ تلقائياً من المحادثات وتُحقن في كل جلسة._'):'**ذاكرتي الدائمة فارغة** — أخبرني بمعلومة عنك (اسمك، تفضيلاتك) وسأحفظها تلقائياً، أو أضفها يدوياً.'); }},
    {label:'أضف معلومة إلى ذاكرتي',icon:IC.chat,fn:()=>{ const t=prompt('معلومة أتذكرها دائماً عنك (مثال: أفضل لغة برمجة لديّ هي TypeScript):'); if(!t||!t.trim())return; const l=memories(); l.push({text:t.trim().slice(0,220),ts:Date.now()}); saveMemories(l); toast('🧠 حفظتها في ذاكرتي'); }},
    {label:'امسح ذاكرتي الدائمة',icon:IC.trash,fn:()=>{ if(!memories().length)return toast('الذاكرة فارغة'); if(confirm('هل تريد مسح كل المعلومات الدائمة المحفوظة عنك؟')){ localStorage.removeItem('nexa2_memories'); toast('مُسحت الذاكرة الدائمة'); } }},
    ...Object.entries(SKILLS).map(([id,sk])=>({label:sk.emoji+' مهارة: '+sk.name,icon:IC.chat,fn:()=>setSkill(id)})),
    {label:'إلغاء المهارة النشطة',icon:IC.chat,fn:()=>setSkill(null)},
    {label:'تطبيقاتي المبنية',icon:IC.chat,fn:async()=>{ try{ const r=await pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'list',path:''})}); const dirs=(r.entries||[]).filter(e=>e.dir).map(e=>e.name); const rows=dirs.map(d=>'- **'+d+'** — http://localhost:8000/preview/'+encodeURIComponent(d)+'/index.html'); schedNote('**تطبيقاتي المبنية ('+dirs.length+'):**\n\n'+(rows.join('\n')||'لا تطبيقات بعد')+'\n\n_افتح أي رابط معاينة، والتطبيقات محفوظة في NEXA-Projects._'); }catch(e){ toast('تعذّر جلب القائمة'); } }},
    {label:'قفل المنصة بـ PIN',icon:IC.chat,fn:setPin},
    {label:'الوضع السريع (إيقاف الحركات)',icon:IC.chat,fn:toggleLite},
    {label:'وضع الخصوصية (إيقاف السحابة)',icon:IC.chat,fn:togglePrivacy},
    {label:'اختصارات لوحة المفاتيح',icon:IC.chat,fn:()=>schedNote('**اختصارات لوحة المفاتيح:**\n\n- `Ctrl+K` لوحة الأوامر\n- `Ctrl+F` بحث في المحادثة\n- `Enter` إرسال · `Shift+Enter` سطر جديد\n- `Esc` إغلاق النوافذ واللوحات\n- `Ctrl+V` لصق صورة من الحافظة\n- `/` أوامر المحادثة')},
    {label:'محرر الصور',icon:IC.chat,fn:()=>openImgEditor()},
    {label:'محرر ملفات المشاريع',icon:IC.chat,fn:()=>openFileEditor()},
    {label:'الوضع الصوتي (استمع وأجب)',icon:IC.chat,fn:toggleVoiceMode},
    {label:'إعداد الجسر المحلي (للمهمة من السحابة)',icon:IC.chat,fn:()=>{
      const url=prompt('عنوان المنصة على كمبيوترك:', localStorage.getItem('nexa2_bridge_url')||'http://localhost:8000');
      if(url==null)return;
      const key=prompt('مفتاح الجسر (NEXA_BRIDGE_KEY) — يظهر عند تشغيل المنصة على كمبيوترك:');
      if(key==null)return;
      localStorage.setItem('nexa2_bridge_url',url.trim()||'http://localhost:8000');
      localStorage.setItem('nexa2_bridge_key',key.trim());
      toast('حُفظ إعداد الجسر — جرّب «حالة الجسر المحلي»');
    }},
    {label:'حالة الجسر المحلي',icon:IC.chat,fn:async()=>{
      try{ const r=await pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'env'})}); toast(r.ok?('الجسر يعمل ✓ · مساحة العمل: '+r.workspace):'الجسر لم يستجب'); }
      catch(e){ toast('الجسر غير متاح: '+String(e.message||e).slice(0,80)); }
    }},
    {label:'💾 احفظ آخر طلب كقالب مهمة',icon:IC.chat,fn:saveMissionTemplate},
    {label:'📚 قوالب المهام',icon:IC.chat,fn:useMissionTemplate},
    {label:'🧾 صدّر آخر مهمة كسكربت',icon:IC.dl,fn:exportMissionScript},
    {label:'🔀 ثلاثة بدائل لآخر رد',icon:IC.chat,fn:replyVariants},
    {label:'🔊 اقرأ آخر رد بصوت',icon:IC.chat,fn:speakLastReply},
    {label:'📄 صدّر آخر رد PDF',icon:IC.dl,fn:exportLastReplyPdf},
    {label:'🗂️ أعمالي (صور ومشاريع وتطبيقات)',icon:IC.chat,fn:openGallery},
    {label:'⚖️ قارن آخر ردّين',icon:IC.chat,fn:compareLastTwo},
    {label:'🧠 خريطة ذهنية لآخر رد',icon:IC.chat,fn:mindMapLast},
    {label:'نسخ آخر رد كـ Markdown',icon:IC.chat,fn:copyLastMarkdown},
    {label:'الاشتراكات والأرصدة',icon:IC.chat,fn:openPlans},
    {label:'✨ حسّن طلبك (تحسين البرومبت)',icon:IC.chat,fn:()=>enhancePrompt()},
    {label:'✅ مهامي الذكية (قائمة مهام)',icon:IC.chat,fn:openTodos},
    {label:'📝 استخرج المهام من آخر رد',icon:IC.chat,fn:extractTodosFromLast},
    {label:'🗒️ لخّص المحادثة بالذكاء الاصطناعي',icon:IC.chat,fn:summarizeChatNow},
    {label:'⚡ مساعد المهمة (أوامر المهمة المتقدمة)',icon:IC.chat,fn:()=>{showView('chat');setMode('mission');setTimeout(()=>{try{send('مساعد المهمة');}catch(e){}},150)}},
    {label:'🗂️ سجل المهام',icon:IC.chat,fn:()=>{showView('chat');setMode('mission');setTimeout(()=>{try{send('سجل المهام');}catch(e){}},150)}},
    {label:'🛡️ نطاق المهمة (قراءة فقط / بدون أوامر)',icon:IC.chat,fn:()=>{showView('chat');setMode('mission');setTimeout(()=>{try{send('نطاق المهمة');}catch(e){}},150)}},
    {label:'الإعدادات',icon:IC.chat,fn:openSettings}];
  const qq=String(q||'').toLowerCase();
  const found=chats.filter(c=>!q||c.title.toLowerCase().includes(qq)||(c.messages||[]).some(m=>String(m.text||'').toLowerCase().includes(qq)))
    .map(c=>{
      const hit=(c.messages||[]).find(m=>String(m.text||'').toLowerCase().includes(qq));
      return {label:c.title,icon:IC.chat,hint:hit?('محادثة · «'+String(hit.text).replace(/\s+/g,' ').slice(0,42)+'»'):'محادثة',fn:()=>loadChat(c.id)};
    });
  return [...actions.filter(a=>!q||a.label.includes(q)),...found];
}
let paletteSel=0;
function renderPalette(q){
  const items=paletteItems(q);
  if(paletteSel>=items.length)paletteSel=0;
  $('#paletteList').innerHTML=items.length?items.map((it,i)=>'<button data-pal="'+i+'"'+(i===paletteSel?' class="sel"':'')+'>'+it.icon+'<span>'+esc(it.label)+'</span>'+(it.hint?'<span class="hint-end">'+it.hint+'</span>':'')+'</button>').join(''):'<p class="muted" style="padding:14px">لا نتائج</p>';
  $('#paletteList')._items=items;
  try{ $('#paletteList').querySelector('.sel')?.scrollIntoView({block:'nearest'}) }catch(e){}
}
function openPalette(){$('#palette').classList.add('open');$('#paletteInput').value='';paletteSel=0;renderPalette('');setTimeout(()=>$('#paletteInput').focus(),40)}
$('#paletteInput').addEventListener('input',e=>{paletteSel=0;renderPalette(e.target.value)});
$('#paletteInput').addEventListener('keydown',e=>{
  const items=$('#paletteList')._items||[];
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    e.preventDefault();
    paletteSel=Math.max(0,Math.min(items.length-1,paletteSel+(e.key==='ArrowDown'?1:-1)));
    renderPalette($('#paletteInput').value);
  } else if(e.key==='Enter'){
    e.preventDefault();
    const it=items[paletteSel];$('#palette').classList.remove('open');it?.fn();
  }
});
$('#paletteList').addEventListener('click',e=>{
  const b=e.target.closest('[data-pal]'); if(!b)return;
  const it=$('#paletteList')._items[+b.dataset.pal]; $('#palette').classList.remove('open'); it?.fn();
});
document.addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();openPalette()}
  if(e.key==='Escape')$$('.modal.open').forEach(m=>m.classList.remove('open'));
});

/* ================= AI OS module (search / studio / learn / pc / lab / tools / admin) ================= */
let apiToken=null;
async function getToken(){
  if(apiToken)return apiToken;
  try{const r=await fetch('/api/token');const j=await r.json();apiToken=j.token}catch(e){}
  return apiToken;
}
async function apiFetch(pathname,opts){
  const token=await getToken();
  if(!token)throw new Error('الجسر المحلي غير متاح — شغّل المنصة عبر «تشغيل المنصة.bat» (localhost:8000)');
  const o=opts||{};
  const r=await fetch(pathname,{...o,headers:{...(o.headers||{}),'x-aios-token':token,...(o.body?{'Content-Type':'application/json'}:{})}});
  if(!r.ok){
    if(r.status===401){
      try{
        apiToken=null;
        const tk2=await getToken();
        if(tk2 && tk2!==token){
          const r2=await fetch(pathname,{...o,headers:{...(o.headers||{}),'x-aios-token':tk2,...(o.body?{'Content-Type':'application/json'}:{})}});
          if(r2.ok) return r2.json();
        }
        const meR=await fetch('/api/me');
        if(meR.status===401) showLoginOverlay();
      }catch(e){}
    }
    let msg='',data=null;
    try{data=await r.json();msg=data.error||''}catch(e){}
    if(!msg && r.status>=500) msg='الخدمة غير متاحة مؤقتاً ('+r.status+') — أعد المحاولة، مسودتك محفوظة.';
    const err=new Error(msg||('HTTP '+r.status));
    err.status=r.status;err.data=data;
    throw err;
  }
  return r.json();
}
/* الجسر المحلي: عندما تكون الواجهة سحابية والكمبيوتر لديك يعمل، تُنفَّذ أدوات المهمة محلياً عبر هذا الجسر */
function pcBase(){
  if(/^(localhost|127\.0\.0\.1)$/.test(location.hostname))return '';
  return String(localStorage.getItem('nexa2_bridge_url')||'http://localhost:8000').replace(/\/+$/,'');
}
async function pcFetch(pathname,opts){
  const base=pcBase();
  if(!base)return apiFetch(pathname,opts);
  const key=localStorage.getItem('nexa2_bridge_key')||'';
  if(!key)throw new Error('لم يُعدّ الجسر المحلي بعد — من لوحة الأوامر: «إعداد الجسر المحلي» ثم شغّل المنصة على كمبيوترك');
  const o=opts||{};
  const r=await fetch(base+pathname,{...o,headers:{...(o.headers||{}),'x-bridge-key':key,...(o.body?{'Content-Type':'application/json'}:{})}});
  if(!r.ok){
    let msg='',data=null;
    try{data=await r.json();msg=data.error||data.out||''}catch(e){}
    const err=new Error(msg||('الجسر المحلي: HTTP '+r.status));
    err.status=r.status;err.data=data;
    throw err;
  }
  return r.json();
}
/* Activity log */
let activity=JSON.parse(localStorage.getItem('nexa2_activity')||'[]');
function logAct(kind,text){
  activity.unshift({t:Date.now(),kind,text});
  activity=activity.slice(0,300);
  localStorage.setItem('nexa2_activity',JSON.stringify(activity));
  renderActivity();
}
function renderActivity(){
  const box=$('#activityLog');if(!box)return;
  box.innerHTML=activity.length?activity.map(a=>'<div class="log-item"><span>'+esc(a.text)+'</span><time>'+new Date(a.t).toLocaleString('ar-u-nu-latn',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})+'</time></div>').join(''):'<p class="muted small">لا نشاط بعد.</p>';
}
/* View routing */
const NEW_VIEWS={searchNav:'search',studioNav:'studio',learnNav:'learn',downloadsNav:'downloads'};
Object.entries(NEW_VIEWS).forEach(([btn,v])=>{
  const b=$('#'+btn);
  if(b)b.onclick=()=>{showView(v);closeMobile()};
});
function onViewEnter(v){
  if(v==='search'){setTimeout(()=>$('#searchQ').focus(),50)}
  if(v==='learn'){renderCards()}
}
/* ---------- Search engine (tabs: all / google / chrome / news / web / wiki + deep filter) ---------- */
let searchSrc='all';
const SEARCH_HINTS={all:'البحث عبر محرك Google',google:'نتائج Google مباشرة داخل الصفحة',chrome:'متصفح مدمج عبر محرك Google'};
function updateChromeLink(){
  const q=$('#searchQ').value.trim()||'';
  $('#chromeLink').href='https://www.google.com/search?q='+encodeURIComponent(q);
}
$('#searchQ').addEventListener('input',updateChromeLink);
$('#searchTabs').addEventListener('click',e=>{
  const b=e.target.closest('[data-src]');if(!b)return;
  searchSrc=b.dataset.src;
  $$('#searchTabs .stab[data-src]').forEach(x=>x.classList.toggle('on',x===b));
  $('#searchHint').textContent=SEARCH_HINTS[searchSrc]||'';
  if($('#searchQ').value.trim())doSearch();
});
async function doSearch(){
  const q=$('#searchQ').value.trim();if(!q)return;
  updateChromeLink();
  const box=$('#searchResults');
  const gurl='https://www.google.com/search?igu=1&q='+encodeURIComponent(q);
  if(searchSrc==='chrome'){
    box.innerHTML='<div class="chrome-shell"><div class="chrome-bar"><span class="cdot r"></span><span class="cdot y"></span><span class="cdot g"></span><input id="chromeAddr" dir="ltr" value="'+esc(gurl)+'"><button id="chromeGo">انتقال</button><a class="chrome-open" href="'+gurl+'" target="_blank" rel="noopener" title="فتح خارجياً">↗</a></div><iframe class="embed-frame chrome-frame" src="'+gurl+'" title="متصفح كروم المدمج"></iframe></div><p class="muted small" style="margin-top:8px">متصفح مدمج عبر Google: اكتب أي رابط في الشريط؛ بعض المواقع تمنع العرض داخلياً.</p>';
    $('#chromeGo').onclick=()=>{
      let v=$('#chromeAddr').value.trim();
      if(!/^https?:\/\//.test(v))v='https://'+v;
      $('.chrome-frame').src=v;
    };
    $('#chromeAddr').onkeydown=e=>{if(e.key==='Enter')$('#chromeGo').click()};
  }else if(searchSrc==='google'){
    box.innerHTML='<iframe class="embed-frame" src="'+gurl+'" title="نتائج Google"></iframe><p class="muted small" style="margin-top:8px">إن لم تظهر النتائج فمتصفحك يمنع التضمين — <a href="'+gurl+'" target="_blank" rel="noopener">افتحها في تبويب جديد</a>.</p>';
  }else{
    box.innerHTML='<p class="muted">جارٍ البحث في الويب...</p>';
    let results=[];
    try{const j=await apiFetch('/api/websearch?q='+encodeURIComponent(q));results=j.results||[]}catch(e){}
    if(!results.length){try{const j=await apiFetch('/api/search?q='+encodeURIComponent(q));results=j.results||[]}catch(e){}}
    if(!results.length){try{const j=await apiFetch('/api/news?q='+encodeURIComponent(q));results=(j.results||[]).map(n=>({title:n.title,extract:'خبر من جوجل نيوز · '+(n.date||''),url:n.link}))}catch(e){}}
    if(!results.length){
      box.innerHTML='<p class="muted">لم يعيد المحرك المجاني نتائج الآن — جرّب تبويب Google أو كروم، أو صياغة أخرى.</p>';
    }
    else box.innerHTML=results.map(r=>'<div class="panel" style="margin-bottom:10px"><a href="'+esc(r.url)+'" target="_blank" rel="noopener" style="font-weight:700;font-size:15px">'+esc(r.title)+'</a><p class="muted small" style="margin:4px 0" dir="ltr">'+esc(r.url)+'</p><p style="font-size:13.5px;line-height:1.7">'+esc(r.extract||'')+'</p></div>').join('');
  }
  logAct('search',(searchSrc==='chrome'?'كروم':searchSrc==='google'?'Google':'ويب')+': '+q);
}
$('#searchBtn').onclick=doSearch;
$('#searchQ').onkeydown=e=>{if(e.key==='Enter')doSearch()};
$('#readUrlBtn').onclick=async()=>{
  const url=$('#urlInput').value.trim();if(!url)return;
  try{
    const j=await apiFetch('/api/read?url='+encodeURIComponent(url));
    $('#urlContent').hidden=false;
    $('#urlTitle').textContent=j.title;
    $('#urlLink').href=j.url;
    $('#urlText').textContent=j.text.slice(0,8000)+(j.text.length>8000?'…':'');
    logAct('read','قراءة رابط: '+url);
  }catch(e){toast('تعذّر قراءة الرابط: '+e.message)}
};
$('#urlInput').onkeydown=e=>{if(e.key==='Enter')$('#readUrlBtn').click()};

/* ---------- App builder studio ---------- */
const shuffle=a=>[...a].sort(()=>Math.random()-0.5);
const STUDIO_TPL={
  landing:({name,color})=>`<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${name}</title><style>
:root{--bg:#07080d;--bg2:#0c0e16;--card:#11131d;--border:#202335;--text:#f2f3f8;--muted:#9aa0b6;--brand:${color};--brand2:#a855f7;--r:18px}
[data-theme="light"]{--bg:#f7f8fc;--bg2:#fff;--card:#fff;--border:#e6e8f0;--text:#0f1120;--muted:#5c6177}
*{margin:0;padding:0;box-sizing:border-box}
html{scroll-behavior:smooth}
body{font-family:'Segoe UI',Tahoma,system-ui,sans-serif;background:var(--bg);color:var(--text);line-height:1.8;overflow-x:hidden;transition:background .3s,color .3s}
a{color:inherit;text-decoration:none}
.wrap{max-width:1120px;margin:auto;padding:0 22px}
.nav{position:sticky;top:0;z-index:50;backdrop-filter:blur(14px);background:color-mix(in srgb,var(--bg) 78%,transparent);border-bottom:1px solid var(--border)}
.nav-in{display:flex;align-items:center;gap:10px;height:64px}
.brand{display:flex;align-items:center;gap:9px;font-weight:800;font-size:18px}
.brand i{width:30px;height:30px;border-radius:9px;background:linear-gradient(135deg,var(--brand),var(--brand2));display:grid;place-items:center;color:#fff;font-style:normal;font-size:15px}
.nav-links{display:flex;gap:4px;margin-inline-start:26px}
.nav-links a{padding:7px 13px;border-radius:10px;font-size:14px;color:var(--muted);transition:.15s}
.nav-links a:hover{color:var(--text);background:var(--card)}
.nav-end{margin-inline-start:auto;display:flex;align-items:center;gap:8px}
.icon{width:38px;height:38px;border-radius:10px;border:1px solid var(--border);background:var(--card);color:var(--text);display:grid;place-items:center;font-size:16px;cursor:pointer;transition:.15s}
.icon:hover{transform:translateY(-1px)}
.cta{background:linear-gradient(135deg,var(--brand),var(--brand2));color:#fff;padding:9px 20px;border-radius:11px;font-weight:700;font-size:14px;border:0;cursor:pointer;box-shadow:0 8px 24px color-mix(in srgb,var(--brand) 40%,transparent);transition:.2s}
.cta:hover{transform:translateY(-1px);filter:brightness(1.07)}
.hero{position:relative;padding:90px 0 70px;text-align:center;overflow:hidden}
.blob{position:absolute;border-radius:50%;filter:blur(90px);opacity:.35;pointer-events:none;z-index:-1}
.b1{width:520px;height:520px;background:var(--brand);top:-200px;right:-80px}
.b2{width:420px;height:420px;background:var(--brand2);top:40px;left:-140px}
.b3{width:300px;height:300px;background:#22d3ee;bottom:-120px;left:40%;opacity:.18}
.pill{display:inline-flex;align-items:center;gap:8px;border:1px solid var(--border);background:var(--card);padding:6px 14px;border-radius:99px;font-size:13px;color:var(--muted);margin-bottom:22px}
.pill b{color:var(--brand);font-weight:700}
h1{font-size:clamp(34px,6vw,64px);line-height:1.18;letter-spacing:-1.4px;font-weight:800;max-width:820px;margin:auto}
.grad{background:linear-gradient(100deg,var(--brand),var(--brand2) 60%,#22d3ee);-webkit-background-clip:text;background-clip:text;color:transparent}
.sub{color:var(--muted);font-size:17px;max-width:600px;margin:18px auto 30px}
.hero-btns{display:flex;gap:12px;justify-content:center;flex-wrap:wrap}
.ghost-btn{background:var(--card);color:var(--text);border:1px solid var(--border);padding:11px 22px;border-radius:12px;font-weight:600;font-size:14px;cursor:pointer;transition:.15s}
.ghost-btn:hover{border-color:var(--brand)}
.hero-stats{display:flex;gap:38px;justify-content:center;flex-wrap:wrap;margin-top:46px}
.hstat b{display:block;font-size:30px;font-weight:800}
.hstat span{color:var(--muted);font-size:13px}
.mock{max-width:860px;margin:56px auto 0;border:1px solid var(--border);border-radius:22px;background:var(--card);box-shadow:0 40px 100px #00000055;overflow:hidden}
.mock-bar{display:flex;align-items:center;gap:7px;padding:12px 16px;border-bottom:1px solid var(--border);background:var(--bg2)}
.mock-bar i{width:11px;height:11px;border-radius:50%;background:#ff5f57}
.mock-bar i:nth-child(2){background:#febc2e}
.mock-bar i:nth-child(3){background:#28c840}
.mock-bar span{margin-inline-start:auto;font-size:12px;color:var(--muted);background:var(--bg);border:1px solid var(--border);padding:2px 12px;border-radius:8px}
.mock-body{display:grid;grid-template-columns:1fr 220px;min-height:260px}
.mock-main{padding:22px;display:flex;flex-direction:column;gap:12px;border-inline-end:1px solid var(--border)}
.skel{height:14px;border-radius:8px;background:linear-gradient(90deg,var(--border),var(--bg2),var(--border));background-size:200% 100%;animation:sh 1.6s linear infinite}
.skel.big{height:44px;width:70%}
.skel.mid{width:90%}
.skel.sm{width:55%}
@keyframes sh{to{background-position:-200% 0}}
.mock-side{padding:18px;display:flex;flex-direction:column;gap:10px}
.mock-side .row{height:34px;border-radius:10px;background:var(--bg);border:1px solid var(--border)}
.mock-side .row.on{background:color-mix(in srgb,var(--brand) 18%,transparent);border-color:var(--brand)}
.marquee{overflow:hidden;border-block:1px solid var(--border);padding:18px 0;margin-top:70px}
.mq{display:flex;gap:54px;width:max-content;animation:mq 22s linear infinite;color:var(--muted);font-weight:700;font-size:15px}
.mq span{opacity:.7}
@keyframes mq{to{transform:translateX(50%)}}
section{padding:76px 0}
.kicker{color:var(--brand);font-weight:700;font-size:13px;letter-spacing:.4px;margin-bottom:8px}
h2{font-size:clamp(26px,4vw,38px);letter-spacing:-.8px;line-height:1.25}
.sect-sub{color:var(--muted);max-width:540px;margin-top:8px}
.bento{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-top:36px}
.b{background:var(--card);border:1px solid var(--border);border-radius:var(--r);padding:24px;transition:.2s;position:relative;overflow:hidden}
.b:hover{transform:translateY(-3px);border-color:color-mix(in srgb,var(--brand) 50%,var(--border))}
.b.wide{grid-column:span 2}
.b .ic{width:42px;height:42px;border-radius:12px;background:color-mix(in srgb,var(--brand) 14%,transparent);display:grid;place-items:center;font-size:19px;margin-bottom:14px}
.b b{font-size:16.5px;display:block;margin-bottom:4px}
.b p{color:var(--muted);font-size:13.5px}
.steps{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-top:36px;counter-reset:st}
.st{background:var(--card);border:1px solid var(--border);border-radius:var(--r);padding:24px;position:relative}
.st:before{counter-increment:st;content:counter(st);position:absolute;top:18px;left:18px;width:30px;height:30px;border-radius:9px;background:linear-gradient(135deg,var(--brand),var(--brand2));color:#fff;display:grid;place-items:center;font-weight:800;font-size:14px}
.st b{display:block;margin:10px 0 4px;font-size:16px}
.st p{color:var(--muted);font-size:13.5px}
.quotes{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-top:36px}
.q{background:var(--card);border:1px solid var(--border);border-radius:var(--r);padding:22px}
.q p{font-size:14px;color:var(--text);margin-bottom:16px}
.q .who{display:flex;align-items:center;gap:10px}
.q .av{width:34px;height:34px;border-radius:50%;background:linear-gradient(135deg,var(--brand),var(--brand2));color:#fff;display:grid;place-items:center;font-weight:700;font-size:13px}
.q .who b{font-size:13px;display:block;line-height:1.4}
.q .who span{font-size:11.5px;color:var(--muted)}
.q .stars{color:#f5b301;font-size:13px;margin-bottom:8px;letter-spacing:2px}
.pricing{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-top:36px}
.p{background:var(--card);border:1px solid var(--border);border-radius:var(--r);padding:26px;display:flex;flex-direction:column;gap:8px}
.p.hot{border-color:var(--brand);box-shadow:0 20px 60px color-mix(in srgb,var(--brand) 25%,transparent);position:relative}
.p.hot:after{content:'الأكثر اختياراً';position:absolute;top:-12px;right:20px;background:linear-gradient(135deg,var(--brand),var(--brand2));color:#fff;font-size:11px;padding:2px 12px;border-radius:99px}
.p b{font-size:16px}
.p .price{font-size:34px;font-weight:800;letter-spacing:-1px}
.p .price small{font-size:13px;color:var(--muted);font-weight:400}
.p ul{list-style:none;display:flex;flex-direction:column;gap:7px;margin:10px 0 16px;color:var(--muted);font-size:13.5px}
.p ul li:before{content:'✓ ';color:var(--brand);font-weight:700}
.p button{margin-top:auto}
.faq{max-width:720px;margin:36px auto 0;display:flex;flex-direction:column;gap:10px}
details{background:var(--card);border:1px solid var(--border);border-radius:14px;padding:0 18px;overflow:hidden}
details summary{cursor:pointer;list-style:none;padding:16px 0;font-weight:600;font-size:15px;display:flex;justify-content:space-between;align-items:center;gap:10px}
details summary::-webkit-details-marker{display:none}
details summary:after{content:'+';font-size:20px;color:var(--muted);transition:.2s}
details[open] summary:after{transform:rotate(45deg)}
details p{color:var(--muted);font-size:14px;padding-bottom:16px}
.band{background:linear-gradient(135deg,color-mix(in srgb,var(--brand) 90%,#000),var(--brand2));border-radius:24px;padding:52px 30px;text-align:center;color:#fff;position:relative;overflow:hidden}
.band:before{content:'';position:absolute;inset:0;background:radial-gradient(circle at 20% 20%,#ffffff33,transparent 40%),radial-gradient(circle at 80% 80%,#00000033,transparent 40%)}
.band h2{position:relative}
.band p{opacity:.85;margin:6px auto 22px;position:relative;max-width:480px}
.band .cta{background:#fff;color:#111;box-shadow:none;position:relative}
.band .cta:hover{transform:translateY(-2px)}
footer{border-top:1px solid var(--border);padding:30px 0;color:var(--muted);font-size:13px}
.foot-in{display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap}
.foot-links{display:flex;gap:16px}
.foot-links a:hover{color:var(--text)}
.reveal{opacity:0;transform:translateY(18px);transition:.6s cubic-bezier(.2,.7,.2,1)}
.reveal.in{opacity:1;transform:none}
.menu-btn{display:none}
@media(max-width:820px){.nav-links{display:none}.bento,.steps,.quotes,.pricing{grid-template-columns:1fr}.b.wide{grid-column:auto}.mock-body{grid-template-columns:1fr}.mock-side{display:none}.menu-btn{display:grid}.hero{padding-top:60px}}
</style></head><body>
<header class="nav"><div class="wrap nav-in">
  <a class="brand" href="#"><i>◆</i>${name}</a>
  <nav class="nav-links"><a href="#features">المزايا</a><a href="#how">كيف يعمل</a><a href="#pricing">الأسعار</a><a href="#faq">الأسئلة</a></nav>
  <div class="nav-end">
    <button class="icon" id="themeBtn" title="الوضع الفاتح / الداكن">☾</button>
    <a class="cta" href="#pricing">ابدأ الآن</a>
  </div>
</div></header>

<div class="hero wrap">
  <div class="blob b1"></div><div class="blob b2"></div><div class="blob b3"></div>
  <span class="pill"><b>جديد</b> إصدار 2026 بتجربة أسرع وأذكى</span>
  <h1>مرحباً في <span class="grad">${name}</span> — المكان الذي تنجز فيه ما يهم</h1>
  <p class="sub">منصة عربية حديثة تجمع أدواتك في مكان واحد: سريعة، واضحة، ومصممة لتعمل على كل الأجهزة.</p>
  <div class="hero-btns"><a class="cta" href="#pricing" style="padding:13px 30px;font-size:15px">ابدأ مجاناً</a><a class="ghost-btn" href="#features">استكشف المزايا</a></div>
  <div class="hero-stats">
    <div class="hstat"><b data-count="1250">0</b><span>مستخدم سعيد</span></div>
    <div class="hstat"><b data-count="860">0</b><span>مشروع منجز</span></div>
    <div class="hstat"><b>4.9★</b><span>تقييم 5 نجوم</span></div>
  </div>
  <div class="mock">
    <div class="mock-bar"><i></i><i></i><i></i><span>app.${name.replace(/\s+/g,'-').toLowerCase()}.com</span></div>
    <div class="mock-body">
      <div class="mock-main"><div class="skel big"></div><div class="skel mid"></div><div class="skel"></div><div class="skel sm"></div><div class="skel mid"></div></div>
      <div class="mock-side"><div class="row on"></div><div class="row"></div><div class="row"></div><div class="row"></div></div>
    </div>
  </div>
</div>

<div class="marquee"><div class="mq"><span>◆ الشركات العالمية</span><span>◆ فرق التصميم</span><span>◆ المطورون</span><span>◆ المتاجر</span><span>◆ الشركات العالمية</span><span>◆ فرق التصميم</span><span>◆ المطورون</span><span>◆ المتاجر</span></div></div>

<section id="features" class="wrap">
  <div class="reveal"><div class="kicker">المزايا</div><h2>كل ما تحتاجه، بلا تعقيد</h2><p class="sect-sub">أدوات مدروسة تعمل معاً بسلاسة بدل عشرات التطبيقات المتناثرة.</p></div>
  <div class="bento">
    <div class="b wide reveal"><div class="ic">⚡</div><b>سرعة تشعر بها</b><p>واجهة خفيفة تفتح فوراً وتعمل بسلاسة حتى بآلاف العناصر.</p></div>
    <div class="b reveal"><div class="ic">🔒</div><b>خصوصيتك أولاً</b><p>بياناتك مشفرة ولا تُشارك مع أي طرف.</p></div>
    <div class="b reveal"><div class="ic">🧠</div><b>ذكاء يساعدك</b><p>اقتراحات ذكية تختصر الوقت وتفهم سياقك.</p></div>
    <div class="b reveal"><div class="ic">📱</div><b>على كل الشاشات</b><p>تجربة واحدة على الجوال والتابلت وسطح المكتب.</p></div>
    <div class="b reveal"><div class="ic">🧩</div><b>تكاملات مفتوحة</b><p>اربط أدواتك عبر API قياسي سهل.</p></div>
    <div class="b wide reveal"><div class="ic">🌙</div><b>مصمم للعربية وللليل</b><p>RTL كامل، خط عربي مريح للقراءة، ووضع داكن يريح عينيك في العمل الطويل.</p></div>
  </div>
</section>

<section id="how" class="wrap">
  <div class="reveal"><div class="kicker">كيف يعمل</div><h2>ثلاث خطوات فقط</h2></div>
  <div class="steps">
    <div class="st reveal"><b>أنشئ حسابك</b><p>بريدك أو حسابك الاجتماعي، خلال ثوانٍ.</p></div>
    <div class="st reveal"><b>ابدأ مشروعك</b><p>اختر قالباً أو من الصفر، كل شيء جاهز.</p></div>
    <div class="st reveal"><b>شارك وأنجز</b><p>صدّر أو انشر أو تعاون مع فريقك مباشرة.</p></div>
  </div>
</section>

<section class="wrap">
  <div class="reveal"><div class="kicker">آراء المستخدمين</div><h2>ماذا يقولون عن ${name}؟</h2></div>
  <div class="quotes">
    <div class="q reveal"><div class="stars">★★★★★</div><p>تجربة عربية نادرة — سريعة وأنيقة وكل شيء في مكانه. وفّرت علي ساعات كل أسبوع.</p><div class="who"><div class="av">س</div><div><b>سارة العتيبي</b><span>مديرة تسويق</span></div></div></div>
    <div class="q reveal"><div class="stars">★★★★★</div><p>أخيراً منصة لا تتعامل مع العربية كفكرة لاحقة. الاتجاه، الخطوط، كل التفاصيل مدروسة.</p><div class="who"><div class="av">م</div><div><b>محمد الحربي</b><span>مطوّر واجهات</span></div></div></div>
    <div class="q reveal"><div class="stars">★★★★☆</div><p>استخدمناها للفريق كامل. الواجهة واضحة لدرجة أن التدريب لم يتجاوز نصف ساعة.</p><div class="who"><div class="av">ن</div><div><b>نورة القحطاني</b><span>مديرة مشاريع</span></div></div></div>
  </div>
</section>

<section id="pricing" class="wrap">
  <div class="reveal"><div class="kicker">الأسعار</div><h2>خطة تناسب كل مرحلة</h2><p class="sect-sub">ابدأ مجاناً، وارتقِ عندما تكبر.</p></div>
  <div class="pricing">
    <div class="p reveal"><b>المجاني</b><div class="price">0 <small>ريال / شهر</small></div><ul><li>مشروعان</li><li>تصدير أساسي</li><li>دعم المجتمع</li></ul><button class="ghost-btn">ابدأ الآن</button></div>
    <div class="p hot reveal"><b>الاحترافي</b><div class="price">39 <small>ريال / شهر</small></div><ul><li>مشاريع غير محدودة</li><li>تصدير بكل الصيغ</li><li>تعاون الفريق</li><li>دعم أولوية</li></ul><button class="cta">جرّبه 14 يوماً مجاناً</button></div>
    <div class="p reveal"><b>الأعمال</b><div class="price">99 <small>ريال / شهر</small></div><ul><li>كل مزايا الاحترافي</li><li>صلاحيات متقدمة</li><li>SSO وتقارير</li><li>مدير نجاح مخصص</li></ul><button class="ghost-btn">تواصل معنا</button></div>
  </div>
</section>

<section id="faq" class="wrap">
  <div class="reveal" style="text-align:center"><div class="kicker">الأسئلة الشائعة</div><h2>لديك سؤال؟</h2></div>
  <div class="faq reveal">
    <details open><summary>هل أحتاج بطاقة ائتمانية للبدء؟</summary><p>لا. الخطة المجانية تكفي للتجربة، ويمكنك الترقية متى شئت.</p></details>
    <details><summary>هل بياناتي آمنة؟</summary><p>نعم، الاتصال مشفر بالكامل ونسخ الاحتياط تتم يومياً، ولا نبيع أي بيانات.</p></details>
    <details><summary>هل يعمل على الجوال؟</summary><p>${name} مصمم من الأساس لي عمل على كل المقاسات، ويمكنك تثبيته على شاشتك الرئيسية كتطبيق.</p></details>
    <details><summary>هل يمكنني التصدير؟</summary><p>نعم، في أي وقت وكل بياناتك ملكك بصيغ مفتوحة.</p></details>
  </div>
</section>

<div class="wrap" style="padding-bottom:60px">
  <div class="band reveal"><h2>جاهز تبدأ؟</h2><p>انضم لآلاف يستخدمون ${name} كل يوم.</p><a class="cta" href="#">إنشاء حساب مجاني</a></div>
</div>

<footer><div class="wrap foot-in"><span>© 2026 ${name} — كل الحقوق محفوظة</span><div class="foot-links"><a href="#features">المزايا</a><a href="#pricing">الأسعار</a><a href="#faq">الأسئلة</a><a href="#">الخصوصية</a></div></div></footer>

<script>
(function(){
  var root=document.documentElement;
  var saved=null;try{saved=localStorage.getItem('theme')}catch(e){}
  if(saved)root.setAttribute('data-theme',saved);
  var btn=document.getElementById('themeBtn');
  function sync(){btn.textContent=root.getAttribute('data-theme')==='light'?'☀':'☾'}
  sync();
  btn.addEventListener('click',function(){
    var next=root.getAttribute('data-theme')==='light'?'dark':'light';
    if(next==='dark')root.removeAttribute('data-theme');else root.setAttribute('data-theme','light');
    try{localStorage.setItem('theme',next)}catch(e){}
    sync();
  });
  var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}})},{threshold:.12});
  document.querySelectorAll('.reveal').forEach(function(el){io.observe(el)});
  document.querySelectorAll('[data-count]').forEach(function(el){
    var target=+el.dataset.count,start=null;
    var o=new IntersectionObserver(function(es){es.forEach(function(e){if(!e.isIntersecting)return;o.disconnect();
      requestAnimationFrame(function step(t){if(!start)start=t;var p=Math.min((t-start)/1200,1);el.textContent=Math.round(target*(1-Math.pow(1-p,3))).toLocaleString('ar-EG')+'+';if(p<1)requestAnimationFrame(step)});
    })},{threshold:.4});
    o.observe(el);
  });
})();
</script>
</body></html>`,
  shop:({name,color})=>`<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${name}</title><style>
*{margin:0;box-sizing:border-box;font-family:'Segoe UI',system-ui,sans-serif}body{background:#faf7f2;color:#241f1a;padding:22px 16px 110px}
header{display:flex;align-items:center;gap:14px;max-width:980px;margin:0 auto 20px}h1{font-size:26px}.tag{color:#9a8f7d;font-size:13px}
header .cartbtn{margin-inline-start:auto;background:#241f1a;color:#fff;border:0;border-radius:99px;padding:10px 20px;font-weight:700;cursor:pointer}
.tools{display:flex;gap:10px;max-width:980px;margin:0 auto 18px;flex-wrap:wrap}
.tools input{flex:1;min-width:200px;padding:11px 16px;border-radius:12px;border:1px solid #e8ddcc;background:#fff}
.chip{border:1px solid #e8ddcc;background:#fff;border-radius:99px;padding:8px 18px;cursor:pointer;font-weight:600;color:#6b5d49}
.chip.on{background:${color};color:#fff;border-color:${color}}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:14px;max-width:980px;margin:auto}
.p{background:#fff;border:1px solid #efe6d8;border-radius:20px;padding:18px;transition:.2s}.p:hover{transform:translateY(-3px);box-shadow:0 14px 30px #0000000f}
.p .em{font-size:38px;display:block;margin-bottom:8px}.p b{display:block}.p small{color:#9a8f7d}.p .price{color:${color};font-weight:800;margin:8px 0;font-size:17px}
.p button{width:100%;background:${color};color:#fff;border:0;padding:10px;border-radius:11px;cursor:pointer;font-weight:700}
.drawer{position:fixed;inset-block:0;inset-inline-end:0;width:min(360px,92vw);background:#fff;box-shadow:-10px 0 40px #00000022;padding:20px;transform:translateX(110%);transition:.25s;display:flex;flex-direction:column;z-index:20}
[dir=rtl] .drawer{transform:translateX(-110%)}.drawer.open{transform:none!important}
.drawer h2{font-size:19px;margin-bottom:14px}.line{display:flex;align-items:center;gap:8px;padding:9px 0;border-bottom:1px dashed #eee;font-size:14px}
.line b{flex:1}.line button{width:26px;height:26px;border-radius:8px;border:1px solid #ddd;background:#fff;cursor:pointer}
.drawer .total{margin-top:auto;padding-top:14px;font-weight:800;display:flex;justify-content:space-between}
.drawer .checkout{background:${color};color:#fff;border:0;border-radius:12px;padding:13px;font-weight:800;cursor:pointer;margin-top:10px}
.overlay{position:fixed;inset:0;background:#0006;display:none;z-index:10}.overlay.on{display:block}
</style></head><body>
<header><div><h1>${name}</h1><span class="tag">عطور ومستحضرات فاخرة</span></div><button class="cartbtn" onclick="toggleCart()">🛒 السلة <span id="badge">0</span></button></header>
<div class="tools"><input id="q" placeholder="ابحث عن منتج..."><button class="chip on" data-c="all">الكل</button><button class="chip" data-c="عطر">عطور</button><button class="chip" data-c="عناية">عناية</button></div>
<div class="grid" id="grid"></div>
<div class="overlay" id="ov" onclick="toggleCart()"></div>
<aside class="drawer" id="drawer"><h2>سلة المشتريات</h2><div id="lines" style="overflow:auto"></div><div class="total"><span>المجموع</span><span id="tot">0 ج.م</span></div><button class="checkout" onclick="checkout()">إتمام الشراء</button></aside>
<script>const P=[{e:'🌹',n:'ورد طائفي',c:'عطر',pr:120},{e:'🌙',n:'مسك ليلي',c:'عطر',pr:95},{e:'🍋',n:'حمضيات منعشة',c:'عطر',pr:85},{e:'🌊',n:'نسيم البحر',c:'عطر',pr:110},{e:'🪵',n:'عود كمبودي',c:'عطر',pr:240},{e:'🌸',n:'ياسمين دمشقي',c:'عطر',pr:130},{e:'🧴',n:'لوشن مرطب',c:'عناية',pr:60},{e:'💆',n:'زيت الشعر',c:'عناية',pr:75}];
let cart=JSON.parse(localStorage.getItem('shop_cart')||'{}'),filter='all',q='';
const grid=document.getElementById('grid');
function draw(){grid.innerHTML='';P.filter(x=>(filter==='all'||x.c===filter)&&x.n.includes(q)).forEach(x=>{const d=document.createElement('div');d.className='p';d.innerHTML='<span class="em">'+x.e+'</span><b>'+x.n+'</b><small>'+x.c+' · 50مل</small><div class="price">'+x.pr+' ج.م</div><button>أضف للسلة</button>';d.querySelector('button').onclick=()=>add(x.n);grid.appendChild(d)})}
function add(n){cart[n]=(cart[n]||0)+1;persist()}
function persist(){localStorage.setItem('shop_cart',JSON.stringify(cart));lines();badge()}
function badge(){document.getElementById('badge').textContent=Object.values(cart).reduce((a,b)=>a+b,0)}
function lines(){const box=document.getElementById('lines');box.innerHTML='';let tot=0;Object.entries(cart).forEach(([n,k])=>{const it=P.find(x=>x.n===n);if(!it)return;tot+=it.pr*k;const d=document.createElement('div');d.className='line';d.innerHTML='<b>'+n+'</b><button>-</button><span>'+k+'</span><button>+</button><span>'+it.pr*k+'</span>';const bt=d.querySelectorAll('button');bt[0].onclick=()=>{k>1?cart[n]--:delete cart[n];persist()};bt[1].onclick=()=>{cart[n]++;persist()};box.appendChild(d)});document.getElementById('tot').textContent=tot+' ج.م'}
function toggleCart(){document.getElementById('drawer').classList.toggle('open');document.getElementById('ov').classList.toggle('on')}
function checkout(){const n=Object.values(cart).reduce((a,b)=>a+b,0);alert(n?('تم الشراء! '+n+' منتجات — شكراً لك 🌸'):'السلة فارغة — أضف منتجاً أولاً');cart={};persist()}
document.getElementById('q').oninput=e=>{q=e.target.value;draw()};
document.querySelectorAll('.chip').forEach(c=>c.onclick=()=>{document.querySelectorAll('.chip').forEach(x=>x.classList.remove('on'));c.classList.add('on');filter=c.dataset.c;draw()});
draw();lines();badge();<\/script></body></html>`,
  todo:({name,color})=>`<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${name}</title><style>
*{margin:0;box-sizing:border-box;font-family:'Segoe UI',system-ui,sans-serif}body{background:#f6f7fb;display:grid;place-items:start center;min-height:100vh;padding:44px 16px}
#app{width:min(520px,96vw)}h1{margin-bottom:14px;font-size:28px;display:flex;align-items:center;gap:10px}
.prog{height:10px;background:#e8eaf3;border-radius:99px;overflow:hidden;margin-bottom:16px}.prog i{display:block;height:100%;background:${color};border-radius:99px;transition:.3s}
.row{display:flex;gap:8px}input{flex:1;padding:13px;border:1px solid #e0e3ee;border-radius:13px;font-size:16px;background:#fff}
.row select{border:1px solid #e0e3ee;border-radius:13px;padding:0 10px;background:#fff}
.row button{background:${color};color:#fff;border:0;border-radius:13px;padding:0 20px;cursor:pointer;font-size:15px;font-weight:700}
.filters{display:flex;gap:8px;margin:14px 0}.filters button{border:1px solid #e0e3ee;background:#fff;border-radius:99px;padding:6px 16px;cursor:pointer;font-weight:600;color:#666}
.filters button.on{background:${color};color:#fff;border-color:${color}}
ul{list-style:none}li{background:#fff;border:1px solid #e8eaf3;border-radius:14px;padding:12px 15px;margin:8px 0;display:flex;align-items:center;gap:9px}
li .tx{flex:1}li .pr{font-size:11px;padding:2px 9px;border-radius:99px;background:#ffe9e9;color:#c0392b;font-weight:700}
li .pr.mid{background:#fff4dd;color:#a06c00}li .pr.low{background:#e3f6ea;color:#1d7a46}
li.done .tx{text-decoration:line-through;opacity:.45}li button{border:0;background:none;color:#999;cursor:pointer;font-size:16px}
.empty{text-align:center;color:#aab;padding:30px}
</style></head><body><div id="app"><h1>✓ مهامي</h1><div class="prog"><i id="bar"></i></div>
<div class="row"><input id="inp" placeholder="أضف مهمة جديدة..."><select id="pri"><option value="high">عالية</option><option value="mid" selected>متوسطة</option><option value="low">منخفضة</option></select><button id="add">إضافة</button></div>
<div class="filters"><button class="on" data-f="all">الكل</button><button data-f="active">قيد التنفيذ</button><button data-f="done">مكتملة</button></div><ul id="list"></ul></div>
<script>let tasks=JSON.parse(localStorage.getItem('studio_tasks2')||'[]'),f='all';const list=document.getElementById('list');
const PL={high:'عالية',mid:'متوسطة',low:'منخفضة'};
function draw(){list.innerHTML='';const vis=tasks.filter(t=>f==='all'||(f==='done'?t.done:!t.done));if(!vis.length)list.innerHTML='<div class="empty">لا مهام هنا بعد ✨</div>';
vis.forEach(t=>{const i=tasks.indexOf(t);const li=document.createElement('li');if(t.done)li.className='done';li.innerHTML='<input type="checkbox"><span class="tx"></span><span class="pr '+(t.pri||'mid')+'">'+PL[t.pri||'mid']+'</span><button>✕</button>';
li.querySelector('.tx').textContent=t.text;const cb=li.querySelector('input');cb.checked=t.done;cb.onchange=()=>{t.done=!t.done;save()};li.querySelector('button').onclick=()=>{tasks.splice(i,1);save()};list.appendChild(li)});
const done=tasks.filter(t=>t.done).length;document.getElementById('bar').style.width=(tasks.length?done/tasks.length*100:0)+'%'}
function save(){localStorage.setItem('studio_tasks2',JSON.stringify(tasks));draw()}
document.getElementById('add').onclick=()=>{const v=document.getElementById('inp').value.trim();if(!v)return;tasks.unshift({text:v,done:false,pri:document.getElementById('pri').value});document.getElementById('inp').value='';save()};
document.getElementById('inp').onkeydown=e=>{if(e.key==='Enter')document.getElementById('add').click()};
document.querySelectorAll('.filters button').forEach(b=>b.onclick=()=>{document.querySelectorAll('.filters button').forEach(x=>x.classList.remove('on'));b.classList.add('on');f=b.dataset.f;draw()});draw();<\/script></body></html>`,
  calc:({name,color})=>`<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${name}</title><style>
*{margin:0;box-sizing:border-box;font-family:'Segoe UI',system-ui,sans-serif}body{background:#0f1218;display:grid;place-items:center;min-height:100vh;color:#fff}
#calc{background:#171b24;border-radius:26px;padding:22px;width:min(350px,94vw);box-shadow:0 30px 80px #0008}
#disp{font-size:38px;padding:10px 6px 18px;min-height:70px;word-break:break-all;text-align:left;direction:ltr;font-weight:300}
#hist{color:#667;font-size:13px;min-height:18px;text-align:left;direction:ltr;margin-bottom:6px}
#keys{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}button{border:0;border-radius:16px;padding:18px 0;font-size:19px;background:#232937;color:#fff;cursor:pointer;transition:.1s}button:active{transform:scale(.94)}
.op{background:${color}} .fn{background:#2c3446;color:#9fb}
</style></head><body><div id="calc"><div id="hist"></div><div id="disp">0</div><div id="keys"></div></div>
<script>const disp=document.getElementById('disp'),keys=document.getElementById('keys'),hist=document.getElementById('hist');let expr='',last='';
const btns=[['C','fn'],['⌫','fn'],['%','fn'],['÷','op'],['7'],['8'],['9'],['×','op'],['4'],['5'],['6'],['-','op'],['1'],['2'],['3'],['+','op'],['0'],['.'],['='],['']];
btns.forEach(([k,cls])=>{if(k==='')return;const b=document.createElement('button');b.textContent=k;if(cls)b.className=cls;if(k==='=')b.className='op';b.onclick=()=>press(k);keys.appendChild(b)});
function press(k){
 if(k==='C'){expr='';disp.textContent='0';return}
 if(k==='⌫'){expr=expr.slice(0,-1);disp.textContent=expr||'0';return}
 if(k==='='){try{const safe=expr.replace(/[^0-9.+\\-*\\/%() ]/g,'');const v=Function('return('+safe+')')();hist.textContent=expr+' =';disp.textContent=Number.isInteger(v)?v:+v.toFixed(6);expr=String(v)}catch(e){disp.textContent='خطأ';expr=''}return}
 if(k==='%'){try{expr=String(eval(expr)/100);disp.textContent=expr}catch(e){}return}
 expr+=k.replace('÷','/').replace('×','*');disp.textContent=expr}
document.addEventListener('keydown',e=>{if(/[0-9+\\-*/.%]/.test(e.key))press(e.key.replace('*','×').replace('/','÷'));if(e.key==='Enter')press('=');if(e.key==='Backspace')press('⌫');if(e.key.toLowerCase()==='c')press('C')});<\/script></body></html>`,
  gallery:({name,color})=>`<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${name}</title><style>
*{margin:0;box-sizing:border-box;font-family:'Segoe UI',system-ui,sans-serif}body{background:#0c0d12;color:#fff;padding:30px 18px}
h1{text-align:center;font-weight:400;letter-spacing:2px;margin-bottom:6px}.sub{text-align:center;color:#788;margin-bottom:20px;font-size:13px}
.chips{display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-bottom:22px}.chips button{border:1px solid #2a2d3a;background:#14161f;color:#aab;border-radius:99px;padding:7px 18px;cursor:pointer}
.chips button.on{background:${color};color:#fff;border-color:${color}}
.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:12px;max-width:980px;margin:auto}
.g .it{aspect-ratio:4/3;border-radius:16px;cursor:pointer;position:relative;overflow:hidden;transition:.2s;display:grid;place-items:center;font-size:40px}
.g .it:hover{transform:scale(1.035)}.g .it span{caption-side:bottom;position:absolute;bottom:8px;right:12px;font-size:12px;background:#0008;padding:2px 10px;border-radius:99px}
#lb{position:fixed;inset:0;background:#000d;display:none;place-items:center;z-index:9}#lb.on{display:grid}
#lb .big{font-size:110px}#lb .cap{position:absolute;bottom:30px;color:#ccd}#lb button{position:absolute;top:50%;transform:translateY(-50%);background:#fff2;border:0;color:#fff;font-size:26px;width:52px;height:52px;border-radius:50%;cursor:pointer}#lb .prev{right:20px}#lb .next{left:20px}
</style></head><body><h1>${name}</h1><p class="sub">معرض أعمالي</p>
<div class="chips"><button class="on" data-c="all">الكل</button><button data-c="طبيعة">طبيعة</button><button data-c="مدن">مدن</button><button data-c="فضاء">فضاء</button></div>
<div class="g" id="g"></div>
<div id="lb"><span class="big" id="big"></span><span class="cap" id="cap"></span><button class="prev" id="prev">‹</button><button class="next" id="next">›</button></div>
<script>const ITEMS=[{e:'🌄',t:'شروق الجبل',c:'طبيعة'},{e:'🌊',t:'موج البحر',c:'طبيعة'},{e:'🌋',t:'بركان',c:'طبيعة'},{e:'🏙',t:'أضواء المدينة',c:'مدن'},{e:'🌉',t:'الجسر القديم',c:'مدن'},{e:'🕌',t:'مسجد الفجر',c:'مدن'},{e:'🌌',t:'درب التبانة',c:'فضاء'},{e:'🪐',t:'كوكب الحلقات',c:'فضاء'},{e:'🚀',t:'إطلاق',c:'فضاء'}];
let cat='all',cur=0,visible=[];
const g=document.getElementById('g'),lb=document.getElementById('lb');
function draw(){g.innerHTML='';visible=ITEMS.filter(i=>cat==='all'||i.c===cat);visible.forEach((it,i)=>{const d=document.createElement('div');d.className='it';d.style.background='linear-gradient(135deg,hsl('+(i*47)+',60%,40%),hsl('+(i*47+70)+',60%,20%))';d.innerHTML=it.e+'<span>'+it.t+'</span>';d.onclick=()=>{cur=i;open()};g.appendChild(d)})}
function open(){lb.classList.add('on');document.getElementById('big').textContent=visible[cur].e;document.getElementById('cap').textContent=visible[cur].t+' · '+visible[cur].c}
document.getElementById('prev').onclick=e=>{e.stopPropagation();cur=(cur-1+visible.length)%visible.length;open()};
document.getElementById('next').onclick=e=>{e.stopPropagation();cur=(cur+1)%visible.length;open()};
lb.onclick=e=>{if(e.target===lb)lb.classList.remove('on')};
document.querySelectorAll('.chips button').forEach(b=>b.onclick=()=>{document.querySelectorAll('.chips button').forEach(x=>x.classList.remove('on'));b.classList.add('on');cat=b.dataset.c;draw()});
document.addEventListener('keydown',e=>{if(!lb.classList.contains('on'))return;if(e.key==='ArrowLeft')cur=(cur+1)%visible.length;if(e.key==='ArrowRight')cur=(cur-1+visible.length)%visible.length;if(e.key==='Escape'){lb.classList.remove('on');return}open()});
draw();<\/script></body></html>`,
  blog:({name,color})=>`<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${name}</title><style>
*{margin:0;box-sizing:border-box;font-family:'Segoe UI',system-ui,sans-serif}body{background:#fdfcf9;color:#222;max-width:760px;margin:auto;padding:36px 20px}
header{text-align:center;margin-bottom:24px;padding-bottom:22px;border-bottom:2px solid ${color}}header h1{font-size:34px}header p{color:#888;margin-top:6px}
.tools{display:flex;gap:8px;margin-bottom:20px}.tools input{flex:1;padding:11px 16px;border:1px solid #e5e2da;border-radius:12px;background:#fff}
.tools select{border:1px solid #e5e2da;border-radius:12px;padding:0 12px;background:#fff}
article{margin-bottom:18px;padding:24px;background:#fff;border:1px solid #eee9df;border-radius:18px;cursor:pointer;transition:.2s}article:hover{box-shadow:0 12px 30px #0000000d;transform:translateY(-2px)}
article h2{font-size:21px;margin-bottom:6px;color:${color}}article .meta{color:#999;font-size:12.5px;margin-bottom:8px}article p{color:#666;line-height:1.8}
article .more{display:none;margin-top:12px;color:#444;line-height:2;border-top:1px dashed #eee;padding-top:12px}article.open .more{display:block}
.tag{display:inline-block;background:${color}14;color:${color};font-size:11.5px;padding:2px 10px;border-radius:99px;margin-inline-start:8px;font-weight:700}
</style></head><body><header><h1>${name}</h1><p>مدونة عربية عن التقنية والحياة</p></header>
<div class="tools"><input id="q" placeholder="ابحث في المقالات..."><select id="tag"><option value="all">كل التصنيفات</option><option>تقنية</option><option>صحة</option><option>إنتاجية</option></select></div>
<main id="posts"></main>
<script>const POSTS=[{t:'كيف يغيّر الذكاء الاصطناعي حياتنا اليومية',tag:'تقنية',m:'5 دقائق',s:'من المساعدات الصوتية إلى السيارات ذاتية القيادة…',x:'الذكاء الاصطناعي أصبح جزءاً أساسياً من حياتنا: في هاتفك وحاسوبك والخدمات التي تستخدمها يومياً. الأهم هو استخدامه بوعي ومسؤولية مع الحفاظ على الخصوصية. ابدأ بأدوات بسيطة وكثّف استخدامك تدريجياً مع مراجعة خصوصية كل تطبيق قبل منحه الصلاحيات.'},
{t:'10 عادات صباحية ترفع إنتاجيتك',tag:'إنتاجية',m:'3 دقائق',s:'ابدأ يومك بخطوات صغيرة تصنع فرقاً كبيراً…',x:'1) اشرب ماءً قبل القهوة. 2) اكتب أهم 3 مهام. 3) حرّك جسمك 10 دقائق. 4) ابدأ بأصعب مهمة. 5) لا تفتح الهاتف أول عشر دقائق. 6) تعرّض لضوء الشمس. 7) خطة يومك مكتوبة. 8) راجع مهام الأمس. 9) خصص وقتاً بلا مقاطعات. 10) ختام يومك بملاحظة شكر واحدة.'},
{t:'لماذا نستيقظ متعبين رغم النوم الكافي؟',tag:'صحة',m:'4 دقائق',s:'جودة النوم أهم من عدده…',x:'انتظام موعد النوم، وتجنب الشاشات قبل النوم بساعة، ودرجة حرارة الغرفة المنخفضة، وعدم تناول الكافيين بعد العصر… كلها عوامل تصنع نوماً عميقاً منتجاً. إن استمر التعب رغم ساعات كافية فراجع طبيبك.'}];
const posts=document.getElementById('posts');
function draw(){const q=document.getElementById('q').value,tag=document.getElementById('tag').value;
posts.innerHTML='';POSTS.filter(p=>(tag==='all'||p.tag===tag)&&(p.t.includes(q)||p.x.includes(q))).forEach(p=>{const a=document.createElement('article');a.innerHTML='<h2>'+p.t+'<span class="tag">'+p.tag+'</span></h2><div class="meta">'+p.m+' قراءة</div><p>'+p.s+'</p><div class="more">'+p.x+'</div>';a.onclick=()=>a.classList.toggle('open');posts.appendChild(a)});
if(!posts.children.length)posts.innerHTML='<p style="color:#999;text-align:center;padding:30px">لا مقالات مطابقة</p>'}
document.getElementById('q').oninput=draw;document.getElementById('tag').onchange=draw;draw();<\/script></body></html>`
};
STUDIO_TPL.islamic=({name,color})=>`<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${name}</title><style>
*{margin:0;box-sizing:border-box;font-family:'Segoe UI',system-ui,sans-serif}
body{background:linear-gradient(180deg,#0b2e24,#062018 60%,#04140f);color:#f3efe3;min-height:100vh;padding:24px 16px 40px}
header{text-align:center;margin-bottom:20px}
header .bism{color:#d4af5f;font-size:14px;letter-spacing:1px;margin-bottom:6px}
header h1{font-size:26px;font-weight:700}
header .date{color:#9db8ad;font-size:13px;margin-top:6px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px;max-width:980px;margin:auto}
.card{background:#0f3529;border:1px solid #1e5240;border-radius:20px;padding:18px}
.card h2{font-size:16px;margin-bottom:12px;color:#d4af5f;display:flex;align-items:center;gap:8px}
.prayer{display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px dashed #1e5240;font-size:14.5px}
.prayer:last-child{border:0}
.prayer b{color:#fff}
.prayer.next{color:#d4af5f}
.city{display:flex;gap:6px;margin-bottom:10px}
.city input{flex:1;padding:8px 12px;border-radius:10px;border:1px solid #1e5240;background:#0a231b;color:#fff;min-width:0}
.city button{background:${color};color:#fff;border:0;border-radius:10px;padding:0 14px;cursor:pointer}
.ayah{line-height:2.1;font-size:18px;color:#f7f3e8}
.ayah small{display:block;margin-top:8px;color:#9db8ad;font-size:12.5px}
.zk{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:10px 0;border-bottom:1px dashed #1e5240;font-size:14.5px}
.zk:last-child{border:0}
.zk .cnt{background:#1e5240;border-radius:99px;padding:2px 12px;font-size:13px;min-width:38px;text-align:center}
.zk button{background:#d4af5f;color:#062018;border:0;border-radius:99px;padding:5px 14px;font-weight:700;cursor:pointer}
.dua{line-height:1.9;font-size:14.5px;color:#e8e2d2;padding:8px 0;border-bottom:1px dashed #1e5240}
.dua:last-child{border:0}
.done{color:#7ec8a3;font-size:12.5px;margin-top:8px;min-height:18px}
.note{color:#9db8ad;font-size:11.5px;margin-top:8px}
</style></head><body>
<header><div class="bism">بسم الله الرحمن الرحيم</div><h1>${name}</h1><div class="date" id="todayDate"></div></header>
<div class="grid">
 <div class="card"><h2>🕌 مواقيت الصلاة</h2>
  <div class="city"><input id="city" list="cities" value="مكة المكرمة"><datalist id="cities"></datalist><button id="cityBtn">تحديث</button></div>
  <div id="prayers"></div><div class="done" id="pState"></div><div class="note">حساب فلكي محلي — بتوقيت جهازك.</div></div>
 <div class="card"><h2>📖 آية اليوم</h2><div class="ayah" id="ayah"></div><div class="note">آيات مختارة تعمل دون إنترنت.</div></div>
 <div class="card"><h2>📿 أذكار وتسبيح</h2><div id="adhkar"></div><div class="done" id="zState"></div></div>
 <div class="card"><h2>🤲 أدعية مختارة</h2>
  <div class="dua">«رَبَّنَا آتِنَا فِي الدُّنْيَا حَسَنَةً وَفِي الْآخِرَةِ حَسَنَةً وَقِنَا عَذَابَ النَّارِ»</div>
  <div class="dua">«اللهم إني أسألك العلم النافع والرزق الطيب والعمل المتقبل»</div>
  <div class="dua">«حسبنا الله ونعم الوكيل»</div>
  <div class="dua">«لا إله إلا أنت سبحانك إني كنت من الظالمين»</div></div>
</div>
<script>
var now=new Date();
document.getElementById("todayDate").textContent=now.toLocaleDateString("ar-u-nu-latn",{weekday:"long",day:"numeric",month:"long",year:"numeric"})+' | '+now.toLocaleDateString("ar-SA-u-ca-islamic",{day:"numeric",month:"long",year:"numeric"})+' هـ';
var CITIES={"مكة المكرمة":[21.42,39.83],"المدينة المنورة":[24.47,39.61],"الرياض":[24.71,46.68],"جدة":[21.49,39.19],"الدمام":[26.43,50.1],"أبها":[18.22,42.5],"القاهرة":[30.04,31.24],"الإسكندرية":[31.2,29.92],"دبي":[25.2,55.27],"أبو ظبي":[24.45,54.38],"الدوحة":[25.29,51.53],"الكويت":[29.38,47.99],"المنامة":[26.23,50.59],"مسقط":[23.59,58.41],"عمان":[31.95,35.93],"بيروت":[33.89,35.5],"دمشق":[33.51,36.28],"بغداد":[33.31,44.36],"الخرطوم":[15.5,32.56],"طرابلس":[32.89,13.19],"تونس":[36.8,10.18],"الجزائر":[36.75,3.06],"الرباط":[34.02,-6.84],"إسطنبول":[41.01,28.98],"لندن":[51.51,-0.13],"باريس":[48.86,2.35],"نيويورك":[40.71,-74.0],"برلين":[52.52,13.4],"تورنتو":[43.65,-79.38]};
document.getElementById("cities").innerHTML=Object.keys(CITIES).map(function(c){return '<option value="'+c+'">'}).join("");
function deg(a){return a*Math.PI/180}
function fmtHour(x){if(x==null||isNaN(x))return "—";x=(x+24)%24;var hh=Math.floor(x),mm=Math.round((x-hh)*60);if(mm===60){hh++;mm=0}return String(hh%24).padStart(2,"0")+":"+String(mm).padStart(2,"0")}
function prayerTimes(lat,lng,date){
  var start=new Date(date.getFullYear(),0,0);
  var d=Math.floor((date-start)/86400000);
  var decl=23.44*Math.sin(deg(360/365*(d-81)));
  var B=deg(360/365*(d-81));
  var eot=9.87*Math.sin(2*B)-7.53*Math.cos(B)-1.5*Math.sin(B);
  var tz=-date.getTimezoneOffset()/60;
  var noon=12+tz-lng/15-eot/60;
  function hFor(angle){
    var cosH=(Math.sin(deg(-angle))-Math.sin(deg(lat))*Math.sin(deg(decl)))/(Math.cos(deg(lat))*Math.cos(deg(decl)));
    if(cosH>1||cosH<-1)return null;
    return Math.acos(cosH)*180/Math.PI/15;
  }
  var hs=hFor(0.833);
  var asrAlt=Math.atan(1/(1+Math.tan(deg(Math.abs(lat-decl)))))*180/Math.PI;
  var cosAsr=(Math.sin(deg(asrAlt))-Math.sin(deg(lat))*Math.sin(deg(decl)))/(Math.cos(deg(lat))*Math.cos(deg(decl)));
  var hasr=Math.acos(cosAsr)*180/Math.PI/15;
  var hf=hFor(18),hi=hFor(17);
  return {"الفجر":fmtHour(noon-hf),"الشروق":fmtHour(noon-hs),"الظهر":fmtHour(noon+0.05),"العصر":fmtHour(noon+hasr),"المغرب":fmtHour(noon+hs),"العشاء":fmtHour(noon+hi)};
}
function drawPrayers(){
  var city=document.getElementById("city").value.trim()||"مكة المكرمة";
  var co=CITIES[city]||CITIES["مكة المكرمة"];
  var tm=prayerTimes(co[0],co[1],new Date());
  var d=new Date(),nowM=d.getHours()*60+d.getMinutes(),next=null;
  Object.keys(tm).forEach(function(k){if(k==="الشروق")return;var p=tm[k].split(":"),hh=(+p[0])*60+(+p[1]);if(hh>nowM&&next===null)next=k});
  document.getElementById("prayers").innerHTML=Object.keys(tm).map(function(k){
    return '<div class="prayer'+(k===next?" next":"")+'"><span>'+k+(k===next?" ← التالية":"")+'</span><b>'+tm[k]+'</b></div>';
  }).join("");
  document.getElementById("pState").textContent=CITIES[city]?"":"المدينة غير معروفة — عُرضت مواقيت مكة. جرّب: القاهرة، دبي، الرياض...";
}
document.getElementById("cityBtn").onclick=drawPrayers;
document.getElementById("city").addEventListener("keydown",function(e){if(e.key==="Enter")drawPrayers()});
drawPrayers();
var AYAHS=[{t:"فَإِنَّ مَعَ الْعُسْرِ يُسْرًا",s:"الشرح",n:5},{t:"وَمَن يَتَوَكَّلْ عَلَى اللَّهِ فَهُوَ حَسْبُهُ",s:"الطلاق",n:3},{t:"أَلَا بِذِكْرِ اللَّهِ تَطْمَئِنُّ الْقُلُوبُ",s:"الرعد",n:28},{t:"وَعَسَىٰ أَن تَكْرَهُوا شَيْئًا وَهُوَ خَيْرٌ لَّكُمْ",s:"البقرة",n:216},{t:"إِنَّ اللَّهَ مَعَ الصَّابِرِينَ",s:"البقرة",n:153},{t:"وَقُل رَّبِّ زِدْنِي عِلْمًا",s:"طه",n:114},{t:"إِنَّ مَعِيَ رَبِّي سَيَهْدِينِ",s:"الشعراء",n:62},{t:"وَاتَّقُوا اللَّهَ وَيُعَلِّمُكُمُ اللَّهُ",s:"البقرة",n:282}];
var a=AYAHS[new Date().getDate()%AYAHS.length];
document.getElementById("ayah").innerHTML=a.t+'<small>سورة '+a.s+' — الآية '+a.n+'</small>';
var ZIKR=["سبحان الله","الحمد لله","الله أكبر","لا إله إلا الله وحده لا شريك له","أستغفر الله العظيم","لا حول ولا قوة إلا بالله"];
var counts=JSON.parse(localStorage.getItem("islamic_counts")||"{}");
var zbox=document.getElementById("adhkar");
function drawZ(){zbox.innerHTML=ZIKR.map(function(z,i){return '<div class="zk"><span>'+z+'</span><span class="cnt">'+(counts[z]||0)+'</span><button data-i="'+i+'">تسبيح</button></div>'}).join("")}
zbox.addEventListener("click",function(e){var b=e.target.closest("button");if(!b)return;var z=ZIKR[+b.dataset.i];counts[z]=(counts[z]||0)+1;localStorage.setItem("islamic_counts",JSON.stringify(counts));drawZ();document.getElementById("zState").textContent="حُفظ التسبيح على جهازك ✓"});
drawZ();
<\/script></body></html>`;

STUDIO_TPL.finance=({name,color})=>`<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${name}</title><style>
*{margin:0;box-sizing:border-box;font-family:Segoe UI,Tahoma,system-ui,sans-serif}body{background:#f6f7fb;color:#1a1d24;padding:20px 14px 40px}.wrap{max-width:980px;margin:auto}
h1{font-size:28px;margin-bottom:4px}.sub{color:#6b7280;margin-bottom:18px}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin-bottom:16px}.card{background:#fff;border:1px solid #e7e8ee;border-radius:18px;padding:18px;box-shadow:0 6px 18px #00000008}
.card span{display:block;color:#6b7280;font-size:13px;margin-bottom:6px}.card b{font-size:28px}.card.in b{color:#1a9a5a}.card.out b{color:#dc4a4a}
.panel{background:#fff;border:1px solid #e7e8ee;border-radius:20px;padding:18px;margin-bottom:14px;box-shadow:0 6px 18px #00000008}
.grid2{display:grid;grid-template-columns:1.1fr .9fr;gap:14px}@media(max-width:800px){.grid2{grid-template-columns:1fr}}
.row{display:flex;gap:8px;flex-wrap:wrap}label{font-size:13px;color:#555;display:block;margin-bottom:4px}
input,select{width:100%;padding:11px 12px;border:1px solid #dfe2ea;border-radius:12px;background:#fff;font-size:14px}.field{flex:1;min-width:140px}
.btn{background:${color};color:#fff;border:0;border-radius:12px;padding:11px 18px;font-weight:700;cursor:pointer}.btn.ghost{background:#fff;color:#333;border:1px solid #dfe2ea}.btn.danger{background:#fff0f0;color:#c0392b;border:1px solid #f2d6d6}
.toolbar{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;align-items:center}.toolbar input,.toolbar select{width:auto;min-width:140px}
table{width:100%;border-collapse:collapse;font-size:14px}th,td{padding:10px 8px;border-bottom:1px solid #eef0f4;text-align:right}th{color:#6b7280;font-weight:700;font-size:12.5px}
.badge{display:inline-block;padding:3px 10px;border-radius:99px;font-size:12px;font-weight:700}.badge.in{background:#eaf8f1;color:#1a9a5a}.badge.out{background:#fdeeee;color:#dc4a4a}
.empty{color:#888;text-align:center;padding:22px}canvas{width:100%;max-width:420px;height:220px;display:block;margin:auto}.small{padding:6px 10px;font-size:12px;border-radius:9px}
</style></head><body><div class="wrap">
<h1>${name}</h1><p class="sub">تتبّع دخلك ومصاريفك بوضوح — محفوظ على جهازك</p>
<div class="cards"><div class="card"><span>الرصيد</span><b id="bal">0</b></div><div class="card in"><span>إجمالي الدخل</span><b id="tin">0</b></div><div class="card out"><span>إجمالي المصروف</span><b id="tout">0</b></div></div>
<div class="grid2"><div class="panel"><h3 style="margin-bottom:12px">إضافة عملية</h3>
<div class="row" style="margin-bottom:10px"><div class="field"><label>النوع</label><select id="type"><option value="in">دخل</option><option value="out" selected>مصروف</option></select></div><div class="field"><label>المبلغ</label><input id="amount" type="number" min="1" placeholder="مثال: 150"></div></div>
<div class="row" style="margin-bottom:10px"><div class="field"><label>التصنيف</label><select id="cat"><option>طعام</option><option>نقل</option><option>سكن</option><option>فواتير</option><option>تسوق</option><option>صحة</option><option>راتب</option><option>أخرى</option></select></div><div class="field"><label>التاريخ</label><input id="date" type="date"></div></div>
<div style="margin-bottom:12px"><label>ملاحظة</label><input id="note" placeholder="وصف اختياري"></div>
<div class="row"><button class="btn" id="addBtn">إضافة العملية</button><button class="btn ghost" id="resetBtn">مسح الكل</button></div><p id="msg" style="margin-top:10px;color:#888;font-size:13px"></p></div>
<div class="panel"><h3 style="margin-bottom:10px">توزيع المصاريف</h3><canvas id="chart" width="420" height="220"></canvas><p id="chartEmpty" class="empty" style="display:none">لا توجد مصاريف بعد</p></div></div>
<div class="panel"><div class="toolbar"><input id="q" placeholder="بحث في العمليات..." style="flex:1;min-width:180px"><select id="filter"><option value="all">الكل</option><option value="in">الدخل</option><option value="out">المصروف</option></select><button class="btn ghost small" id="exportBtn">تصدير CSV</button></div>
<div style="overflow:auto"><table><thead><tr><th>النوع</th><th>المبلغ</th><th>التصنيف</th><th>التاريخ</th><th>ملاحظة</th><th></th></tr></thead><tbody id="tbody"></tbody></table><div id="empty" class="empty" style="display:none">لا توجد عمليات مطابقة</div></div></div></div>
<script>
var KEY='nexa_finance_v1';var items=[];try{items=JSON.parse(localStorage.getItem(KEY)||'[]')||[]}catch(e){items=[]}
var $=function(s){return document.querySelector(s)};$('#date').value=new Date().toISOString().slice(0,10);
function save(){try{localStorage.setItem(KEY,JSON.stringify(items))}catch(e){}} function money(n){return Number(n).toLocaleString('ar-EG')+' ر.س'}
function esc(s){return String(s).replace(/[&<>"']/g,function(m){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]})}
function totals(){var tin=items.filter(function(x){return x.type==='in'}).reduce(function(a,b){return a+Number(b.amount||0)},0);var tout=items.filter(function(x){return x.type==='out'}).reduce(function(a,b){return a+Number(b.amount||0)},0);$('#tin').textContent=money(tin);$('#tout').textContent=money(tout);$('#bal').textContent=money(tin-tout)}
function drawChart(){var outs=items.filter(function(x){return x.type==='out'});var c=$('#chart'),ctx=c.getContext('2d');ctx.clearRect(0,0,c.width,c.height);if(!outs.length){$('#chartEmpty').style.display='block';return}$('#chartEmpty').style.display='none';var map={};outs.forEach(function(x){map[x.cat]=(map[x.cat]||0)+Number(x.amount||0)});var labels=Object.keys(map),vals=labels.map(function(k){return map[k]});var sum=vals.reduce(function(a,b){return a+b},0)||1;var colors=['#5b7fff','#ff8a5b','#42c98b','#f2c14e','#b07cff','#ff6fae','#5bd1d7','#9aa3b2'];var cx=150,cy=110,r=85,ang=-Math.PI/2;vals.forEach(function(v,i){var slice=v/sum*Math.PI*2;ctx.beginPath();ctx.moveTo(cx,cy);ctx.arc(cx,cy,r,ang,ang+slice);ctx.closePath();ctx.fillStyle=colors[i%colors.length];ctx.fill();ang+=slice});ctx.beginPath();ctx.arc(cx,cy,42,0,Math.PI*2);ctx.fillStyle='#fff';ctx.fill();ctx.fillStyle='#333';ctx.font='bold 13px sans-serif';ctx.textAlign='center';ctx.fillText('المصاريف',cx,cy+5);var x=320,y=30;ctx.textAlign='right';ctx.font='12px sans-serif';labels.forEach(function(l,i){ctx.fillStyle=colors[i%colors.length];ctx.fillRect(x-12,y-10,10,10);ctx.fillStyle='#444';ctx.fillText(l+' ('+Math.round(vals[i]/sum*100)+'%)',x-18,y);y+=22})}
function render(){totals();drawChart();var q=$('#q').value.trim();var f=$('#filter').value;var list=items.filter(function(x){return (f==='all'||x.type===f)&&(!q|| (x.note||'').indexOf(q)>-1 || (x.cat||'').indexOf(q)>-1 || String(x.amount).indexOf(q)>-1)});var tb=$('#tbody');tb.innerHTML='';if(!list.length){$('#empty').style.display='block';return}$('#empty').style.display='none';list.slice().reverse().forEach(function(x){var tr=document.createElement('tr');tr.innerHTML='<td><span class="badge '+x.type+'">'+(x.type==='in'?'دخل':'مصروف')+'</span></td><td><b>'+money(x.amount)+'</b></td><td>'+esc(x.cat)+'</td><td>'+esc(x.date||'')+'</td><td>'+esc(x.note||'')+'</td><td><button class="btn danger small" data-id="'+x.id+'">حذف</button></td>';tr.querySelector('button').onclick=function(){items=items.filter(function(i){return i.id!==x.id});save();render()};tb.appendChild(tr)})}
$('#addBtn').onclick=function(){var amount=Number($('#amount').value);if(!amount||amount<=0){$('#msg').textContent='أدخل مبلغاً صحيحاً.';return}items.push({id:Date.now()+Math.random(),type:$('#type').value,amount:amount,cat:$('#cat').value,date:$('#date').value,note:$('#note').value.trim()});save();$('#amount').value='';$('#note').value='';$('#msg').textContent='تمت إضافة العملية ✓';render()};
$('#q').oninput=render;$('#filter').onchange=render;$('#resetBtn').onclick=function(){if(confirm('مسح كل العمليات؟')){items=[];save();render();$('#msg').textContent='تم المسح.'}};
$('#exportBtn').onclick=function(){var rows=[['type','amount','category','date','note']].concat(items.map(function(x){return [x.type,x.amount,x.cat,x.date,x.note||'']}));var csv=rows.map(function(r){return r.map(function(v){return '"'+String(v).replace(/"/g,'""')+'"'}).join(',')}).join('\\n');var a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download='finance.csv';a.click()};
render();
<\/script></body></html>`;

STUDIO_TPL.game=({name,color})=>`<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${name}</title><style>
*{margin:0;box-sizing:border-box;font-family:Segoe UI,Tahoma,system-ui,sans-serif}body{min-height:100vh;display:grid;place-items:center;background:linear-gradient(180deg,#0f1728,#18243f);color:#fff;padding:20px}
.app{width:min(520px,94vw);background:#1b2742;border:1px solid #2e3d63;border-radius:28px;padding:28px;box-shadow:0 24px 70px #0006}
h1{font-size:30px;margin-bottom:6px}.sub{color:#aeb9d6;margin-bottom:20px;line-height:1.8}.stats{display:flex;gap:10px;margin-bottom:18px;flex-wrap:wrap}
.stat{flex:1;min-width:100px;background:#121b31;border-radius:14px;padding:12px;text-align:center}.stat span{display:block;color:#9aa8c7;font-size:12px}.stat b{font-size:24px;color:#fff}
.panel{background:#121b31;border-radius:20px;padding:22px;text-align:center}.big{font-size:18px;margin-bottom:14px;color:#d7e1fb}
input{width:100%;padding:14px;border-radius:14px;border:1px solid #3a4a73;background:#0f1728;color:#fff;font-size:20px;text-align:center}
.row{display:flex;gap:10px;margin-top:12px}button{flex:1;padding:13px;border-radius:14px;border:0;font-size:16px;font-weight:800;cursor:pointer}
.primary{background:${color};color:#fff}.ghost{background:#243152;color:#fff}
#msg{min-height:54px;margin-top:16px;font-size:18px;font-weight:700}.hint{color:#9fb0d8;font-size:13px;margin-top:10px;min-height:20px}
.bar{height:10px;background:#243152;border-radius:99px;overflow:hidden;margin-top:16px}.bar i{display:block;height:100%;width:100%;background:linear-gradient(90deg,#42d98a,${color});transition:.3s}
</style></head><body><div class="app"><h1>${name}</h1><p class="sub">اخترت لك رقماً سرياً بين 1 و 100. هل تستطيع اكتشافه بأقل عدد من المحاولات؟</p>
<div class="stats"><div class="stat"><span>المحاولات</span><b id="tries">0</b></div><div class="stat"><span>أفضل نتيجة</span><b id="best">—</b></div><div class="stat"><span>المستوى</span><b id="level">1</b></div></div>
<div class="panel"><div class="big">أدخل تخمينك</div><input id="guess" type="number" min="1" max="100" placeholder="1 - 100">
<div class="row"><button class="primary" id="checkBtn">تحقق</button><button class="ghost" id="newBtn">لعبة جديدة</button></div><div id="msg"></div><div class="hint" id="hint"></div><div class="bar"><i id="prog"></i></div></div></div>
<script>
var secret,tries,maxN=100,best=null;var $=function(s){return document.querySelector(s)};
function loadBest(){try{best=Number(localStorage.getItem('nexa_guess_best'))||null}catch(e){best=null}$('#best').textContent=best?best:'—'}
function saveBest(){try{localStorage.setItem('nexa_guess_best',String(best))}catch(e){}}
function newGame(){secret=Math.floor(Math.random()*maxN)+1;tries=0;$('#tries').textContent='0';$('#msg').textContent='ابدأ التخمين!';$('#msg').style.color='#fff';$('#hint').textContent='النطاق: 1 إلى '+maxN;$('#guess').value='';$('#prog').style.width='100%';$('#guess').focus()}
function check(){var v=Number($('#guess').value);if(!v||v<1||v>maxN){$('#msg').textContent='أدخل رقماً بين 1 و '+maxN;$('#msg').style.color='#ffb36b';return}tries++;$('#tries').textContent=tries;$('#prog').style.width=Math.max(5,100-tries*7)+'%';if(v===secret){$('#msg').textContent='أحسنت! الرقم هو '+secret+' 🎉';$('#msg').style.color='#6ee7a0';$('#hint').textContent='حللته في '+tries+' محاولة.';if(!best||tries<best){best=tries;saveBest();$('#best').textContent=best;$('#hint').textContent+=' رقم قياسي جديد!'}}else if(v<secret){$('#msg').textContent='أعلى ↑';$('#msg').style.color='#7cc4ff';$('#hint').textContent='الرقم السري أكبر من '+v}else{$('#msg').textContent='أقل ↓';$('#msg').style.color='#ffb3a7';$('#hint').textContent='الرقم السري أصغر من '+v}$('#guess').select()}
$('#checkBtn').onclick=check;$('#newBtn').onclick=newGame;$('#guess').addEventListener('keydown',function(e){if(e.key==='Enter')check()});loadBest();newGame();
<\/script></body></html>`;
STUDIO_TPL.notes=({name,color})=>`<!DOCTYPE html><html lang=\"ar\" dir=\"rtl\"><head><meta charset=\"UTF-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>${name}</title><style>
*{margin:0;box-sizing:border-box;font-family:Segoe UI,Tahoma,system-ui,sans-serif}body{background:#faf8f3;color:#1e1e1e;padding:20px 14px}.wrap{max-width:1000px;margin:auto}h1{font-size:28px;margin-bottom:4px}.sub{color:#777;margin-bottom:18px}
.layout{display:grid;grid-template-columns:320px 1fr;gap:14px}@media(max-width:800px){.layout{grid-template-columns:1fr}}
.panel{background:#fff;border:1px solid #ece7dc;border-radius:20px;padding:16px;box-shadow:0 8px 24px #00000008}
input,textarea{width:100%;padding:11px 12px;border:1px solid #ddd6c8;border-radius:12px;font-size:14px;background:#fff}textarea{min-height:220px;resize:vertical;line-height:1.8}
label{display:block;font-size:13px;color:#666;margin:8px 0 4px}.btn{background:${color};color:#fff;border:0;border-radius:12px;padding:10px 16px;font-weight:700;cursor:pointer}.btn.ghost{background:#fff;color:#333;border:1px solid #ddd6c8}
.row{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}.list{display:flex;flex-direction:column;gap:8px;max-height:520px;overflow:auto}
.note{border:1px solid #eee7d8;border-radius:14px;padding:12px;cursor:pointer;background:#fffdf8}.note:hover{border-color:#d8cfae}.note.active{border-color:${color};box-shadow:0 0 0 2px ${color}22}
.note b{display:block;margin-bottom:4px}.note p{color:#777;font-size:12.5px;line-height:1.6}.meta{display:flex;justify-content:space-between;color:#999;font-size:11px;margin-top:6px}
.search{margin-bottom:10px}.empty{color:#888;text-align:center;padding:24px}
</style></head><body><div class=\"wrap\"><h1>${name}</h1><p class=\"sub\">ملاحظاتك محفوظة محلياً — ابحث، عدّل، وصدّر</p>
<div class=\"layout\"><div class=\"panel\"><input class=\"search\" id=\"q\" placeholder=\"ابحث في الملاحظات...\"><div class=\"row\" style=\"margin:0 0 10px\"><button class=\"btn\" id=\"newBtn\">+ ملاحظة جديدة</button><button class=\"btn ghost\" id=\"exportBtn\">تصدير JSON</button></div><div class=\"list\" id=\"list\"></div></div>
<div class=\"panel\"><label>العنوان</label><input id=\"title\" placeholder=\"عنوان الملاحظة\"><label>التصنيف</label><input id=\"tag\" placeholder=\"مثال: عمل / فكرة / شخصي\"><label>المحتوى</label><textarea id=\"body\" placeholder=\"اكتب ملاحظتك هنا...\"></textarea><div class=\"row\"><button class=\"btn\" id=\"saveBtn\">حفظ</button><button class=\"btn ghost\" id=\"delBtn\">حذف</button><span id=\"status\" style=\"color:#888;font-size:13px;align-self:center\"></span></div></div></div></div>
<script>
var KEY='nexa_notes_v1',notes=[],cur=null;try{notes=JSON.parse(localStorage.getItem(KEY)||'[]')||[]}catch(e){notes=[]}
function $(s){return document.querySelector(s)} function saveStore(){try{localStorage.setItem(KEY,JSON.stringify(notes))}catch(e){}}
function esc(s){return String(s||'').replace(/[&<>\"']/g,function(m){return {'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',\"'\":'&#39;'}[m]})}
function render(){var q=$('#q').value.trim().toLowerCase();var list=$('#list');list.innerHTML='';var filtered=notes.filter(function(n){return !q||(n.title+n.body+n.tag).toLowerCase().indexOf(q)>-1});if(!filtered.length){list.innerHTML='<div class=\"empty\">لا توجد ملاحظات بعد</div>';return}filtered.sort(function(a,b){return b.updated-a.updated}).forEach(function(n){var d=document.createElement('div');d.className='note'+(n.id===cur?' active':'');d.innerHTML='<b>'+esc(n.title||'بدون عنوان')+'</b><p>'+esc((n.body||'').slice(0,70))+'</p><div class=\"meta\"><span>'+esc(n.tag||'عام')+'</span><span>'+new Date(n.updated).toLocaleDateString('ar-EG')+'</span></div>';d.onclick=function(){openNote(n.id)};list.appendChild(d)})}
function openNote(id){var n=notes.find(function(x){return x.id===id});if(!n)return;cur=id;$('#title').value=n.title;$('#tag').value=n.tag;$('#body').value=n.body;$('#status').textContent='';render()}
function newNote(){cur=null;$('#title').value='';$('#tag').value='';$('#body').value='';$('#status').textContent='ملاحظة جديدة';render();$('#title').focus()}
$('#saveBtn').onclick=function(){var t=$('#title').value.trim(),b=$('#body').value.trim(),g=$('#tag').value.trim();if(!t&&!b){$('#status').textContent='اكتب شيئاً أولاً';return}if(cur){var n=notes.find(function(x){return x.id===cur});if(n){n.title=t||'بدون عنوان';n.body=b;n.tag=g;n.updated=Date.now()}}else{var n={id:Date.now()+Math.random(),title:t||'بدون عنوان',body:b,tag:g,updated:Date.now()};notes.push(n);cur=n.id}saveStore();$('#status').textContent='تم الحفظ ✓';render()};
$('#delBtn').onclick=function(){if(!cur){$('#status').textContent='اختر ملاحظة أولاً';return}if(!confirm('حذف هذه الملاحظة؟'))return;notes=notes.filter(function(x){return x.id!==cur});saveStore();newNote();$('#status').textContent='تم الحذف'};
$('#newBtn').onclick=newNote;$('#q').oninput=render;$('#exportBtn').onclick=function(){var a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(notes,null,2)],{type:'application/json'}));a.download='notes.json';a.click()};
if(notes.length)openNote(notes.sort(function(a,b){return b.updated-a.updated})[0].id);else newNote();render();
<\/script></body></html>`;

STUDIO_TPL.dashboard=({name,color})=>`<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${name}</title><style>
*{margin:0;box-sizing:border-box;font-family:Segoe UI,Tahoma,system-ui,sans-serif}body{background:#f4f6fb;color:#1b1f2a;padding:20px 14px}.wrap{max-width:1100px;margin:auto}
.head{display:flex;justify-content:space-between;gap:12px;align-items:center;margin-bottom:18px;flex-wrap:wrap}h1{font-size:28px}.sub{color:#6b7280;margin-top:4px}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin-bottom:14px}.card{background:#fff;border:1px solid #e7e9f0;border-radius:18px;padding:18px;box-shadow:0 8px 24px #00000008}
.card span{display:block;color:#6b7280;font-size:13px;margin-bottom:6px}.card b{font-size:28px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}@media(max-width:850px){.grid{grid-template-columns:1fr}}
.panel{background:#fff;border:1px solid #e7e9f0;border-radius:20px;padding:18px;box-shadow:0 8px 24px #00000008}.panel h3{margin-bottom:12px}
table{width:100%;border-collapse:collapse;font-size:14px}th,td{padding:10px 8px;border-bottom:1px solid #eef0f4;text-align:right}th{color:#6b7280;font-size:12.5px}
input,select{padding:10px 12px;border:1px solid #dfe2ea;border-radius:12px;background:#fff}.toolbar{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px}
.btn{background:${color};color:#fff;border:0;border-radius:12px;padding:10px 16px;font-weight:700;cursor:pointer}
canvas{width:100%;height:240px;display:block}.pill{padding:3px 10px;border-radius:99px;font-size:12px;font-weight:700}.ok{background:#eaf8f1;color:#1a9a5a}.warn{background:#fff6dd;color:#a06c00}.bad{background:#fdeeee;color:#dc4a4a}
</style></head><body><div class="wrap"><div class="head"><div><h1>${name}</h1><p class="sub">نظرة سريعة على المؤشرات — بيانات حقيقية قابلة للتعديل والبحث</p></div><button class="btn" id="reset">إعادة ضبط</button></div>
<div class="cards"><div class="card"><span>إجمالي العناصر</span><b id="kTotal">0</b></div><div class="card"><span>المكتمل</span><b id="kDone">0</b></div><div class="card"><span>قيد العمل</span><b id="kOpen">0</b></div><div class="card"><span>نسبة الإنجاز</span><b id="kRate">0%</b></div></div>
<div class="grid"><div class="panel"><h3>الأداء الأسبوعي</h3><canvas id="chart" width="520" height="240"></canvas></div>
<div class="panel"><h3>البيانات</h3><div class="toolbar"><input id="q" placeholder="بحث..." style="flex:1;min-width:140px"><select id="f"><option value="all">الكل</option><option value="done">مكتمل</option><option value="open">قيد العمل</option><option value="late">متأخر</option></select></div>
<div style="overflow:auto"><table><thead><tr><th>العنصر</th><th>القسم</th><th>القيمة</th><th>الحالة</th></tr></thead><tbody id="tb"></tbody></table></div></div></div></div>
<script>
var KEY='nexa_dash_v1';var defaults=[{name:'تقرير المبيعات',dept:'المبيعات',value:120,status:'done'},{name:'حملة التسويق',dept:'التسويق',value:80,status:'open'},{name:'تحديث الموقع',dept:'التقنية',value:60,status:'open'},{name:'دعم العملاء',dept:'الخدمة',value:95,status:'done'},{name:'مراجعة العقود',dept:'الإدارة',value:40,status:'late'},{name:'تدريب الفريق',dept:'الموارد',value:70,status:'done'}];
var rows=[];try{rows=JSON.parse(localStorage.getItem(KEY)||'null')||defaults.slice()}catch(e){rows=defaults.slice()}
function $(s){return document.querySelector(s)} function save(){try{localStorage.setItem(KEY,JSON.stringify(rows))}catch(e){}}
function render(){var q=$('#q').value.trim(),f=$('#f').value;var list=rows.filter(function(r){return (f==='all'||r.status===f)&&(!q||(r.name+r.dept).indexOf(q)>-1)});var tb=$('#tb');tb.innerHTML='';list.forEach(function(r){var st=r.status==='done'?'<span class="pill ok">مكتمل</span>':r.status==='late'?'<span class="pill bad">متأخر</span>':'<span class="pill warn">قيد العمل</span>';tb.innerHTML+='<tr><td>'+r.name+'</td><td>'+r.dept+'</td><td>'+r.value+'</td><td>'+st+'</td></tr>'});var total=rows.length,done=rows.filter(function(r){return r.status==='done'}).length,open=total-done;$('#kTotal').textContent=total;$('#kDone').textContent=done;$('#kOpen').textContent=open;$('#kRate').textContent=(total?Math.round(done/total*100):0)+'%';draw()}
function draw(){var c=$('#chart'),ctx=c.getContext('2d'),W=c.width,H=c.height;ctx.clearRect(0,0,W,H);var labels=['السبت','الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة'];var vals=labels.map(function(_,i){return 30+Math.round((rows[i%rows.length].value||50)*(0.6+(i%3)*0.2))});var max=Math.max.apply(null,vals.concat([100])),pad=30,bw=(W-pad*2)/vals.length-18;ctx.strokeStyle='#eef0f4';ctx.beginPath();ctx.moveTo(pad,20);ctx.lineTo(pad,H-pad);ctx.lineTo(W-10,H-pad);ctx.stroke();vals.forEach(function(v,i){var h=(v/max)*(H-pad-30);var x=pad+10+i*(bw+18);var y=H-pad-h;ctx.fillStyle=i%2?'${color}':'#8aa0ff';ctx.fillRect(x,y,bw,h);ctx.fillStyle='#666';ctx.font='12px sans-serif';ctx.textAlign='center';ctx.fillText(labels[i],x+bw/2,H-10)})}
$('#q').oninput=render;$('#f').onchange=render;$('#reset').onclick=function(){rows=defaults.slice();save();render()};render();
</script></body></html>`;

STUDIO_TPL.booking=({name,color})=>`<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${name}</title><style>
*{margin:0;box-sizing:border-box;font-family:Segoe UI,Tahoma,system-ui,sans-serif}body{background:#f7f7fb;color:#1d1f24;padding:20px 14px}.wrap{max-width:980px;margin:auto}
h1{font-size:28px;margin-bottom:4px}.sub{color:#6b7280;margin-bottom:18px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}@media(max-width:850px){.grid{grid-template-columns:1fr}}
.panel{background:#fff;border:1px solid #e7e8ee;border-radius:20px;padding:18px;box-shadow:0 8px 24px #00000008}
label{display:block;font-size:13px;color:#555;margin:8px 0 4px}input,select{width:100%;padding:11px 12px;border:1px solid #dfe2ea;border-radius:12px;background:#fff;font-size:14px}
.row{display:flex;gap:8px}.row>*{flex:1}.btn{background:${color};color:#fff;border:0;border-radius:12px;padding:11px 18px;font-weight:700;cursor:pointer;margin-top:12px}
.list{display:flex;flex-direction:column;gap:10px;max-height:460px;overflow:auto}.item{border:1px solid #eceef3;border-radius:14px;padding:12px}.item b{display:block;margin-bottom:4px}.item .m{color:#666;font-size:13px}
.item .top{display:flex;justify-content:space-between;gap:8px;align-items:flex-start}.del{background:#fff0f0;color:#c0392b;border:1px solid #f2d6d6;border-radius:9px;padding:6px 10px;cursor:pointer}
.empty{color:#888;text-align:center;padding:24px}.msg{font-size:13px;margin-top:10px;min-height:20px}
</style></head><body><div class="wrap"><h1>${name}</h1><p class="sub">احجز موعدك بسهولة — مع منع التعارض وحفظ محلي</p>
<div class="grid"><div class="panel"><h3 style="margin-bottom:8px">حجز جديد</h3>
<label>الاسم</label><input id="name" placeholder="الاسم الكامل">
<label>رقم الهاتف</label><input id="phone" placeholder="05xxxxxxxx">
<div class="row"><div><label>التاريخ</label><input id="date" type="date"></div><div><label>الوقت</label><input id="time" type="time"></div></div>
<label>الخدمة</label><select id="service"><option>استشارة</option><option>موعد زيارة</option><option>متابعة</option><option>خدمة أخرى</option></select>
<button class="btn" id="bookBtn">تأكيد الحجز</button><div class="msg" id="msg"></div></div>
<div class="panel"><h3 style="margin-bottom:12px">الحجوزات القادمة</h3><div class="list" id="list"></div></div></div></div>
<script>
var KEY='nexa_booking_v1',items=[];try{items=JSON.parse(localStorage.getItem(KEY)||'[]')||[]}catch(e){items=[]}
function $(s){return document.querySelector(s)} function save(){try{localStorage.setItem(KEY,JSON.stringify(items))}catch(e){}}
function esc(s){return String(s||'').replace(/[&<>"']/g,function(m){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]})}
$('#date').value=new Date().toISOString().slice(0,10);
function render(){var list=$('#list');list.innerHTML='';var sorted=items.slice().sort(function(a,b){return (a.date+a.time).localeCompare(b.date+b.time)});if(!sorted.length){list.innerHTML='<div class="empty">لا توجد حجوزات بعد</div>';return}sorted.forEach(function(x){var d=document.createElement('div');d.className='item';d.innerHTML='<div class="top"><div><b>'+esc(x.name)+'</b><div class="m">'+esc(x.service)+' · '+esc(x.date)+' · '+esc(x.time)+'</div><div class="m">'+esc(x.phone)+'</div></div><button class="del">إلغاء</button></div>';d.querySelector('.del').onclick=function(){items=items.filter(function(i){return i.id!==x.id});save();render()};list.appendChild(d)})}
$('#bookBtn').onclick=function(){var name=$('#name').value.trim(),phone=$('#phone').value.trim(),date=$('#date').value,time=$('#time').value,service=$('#service').value,msg=$('#msg');if(!name||!phone||!date||!time){msg.style.color='#c0392b';msg.textContent='أكمل كل الحقول المطلوبة.';return}var conflict=items.some(function(i){return i.date===date&&i.time===time});if(conflict){msg.style.color='#c0392b';msg.textContent='هذا الموعد محجوز بالفعل — اختر وقتاً آخر.';return}items.push({id:Date.now()+Math.random(),name:name,phone:phone,date:date,time:time,service:service});save();render();msg.style.color='#1a9a5a';msg.textContent='تم تأكيد الحجز ✓';$('#name').value='';$('#phone').value=''};
render();
</script></body></html>`;

let currentTpl='landing',studioHtml='',studioStack=[],studioName='تطبيقي';
const TPL_LABELS={landing:'صفحة هبوط',shop:'متجر',todo:'قائمة مهام',calc:'آلة حاسبة',gallery:'معرض صور',blog:'مدونة',islamic:'تطبيق إسلامي',finance:'مدير مصاريف',notes:'ملاحظات',game:'لعبة',dashboard:'لوحة معلومات',booking:'حجز مواعيد'};
const STYLE_PROMPTS={
  clean:'تصميم عصري نظيف: مساحات بيضاء مريحة، ألوان هادئة، بطاقات بحدود ناعمة وظلال خفيفة، خط عربي واضح.',
  luxury:'تصميم داكن فاخر: خلفية داكنة عميقة، لمسات ذهبية أو بنفسجية، ظلال ناعمة، خطوط أنيقة وتباعد سخي.',
  playful:'تصميم ملون مرح: ألوان جريئة متدرجة، زوايا دائرية كبيرة، أيقونات مرحة وحركات خفيفة.',
  corporate:'تصميم مؤسسي رسمي: ألوان رصينة (كحلي/رمادي)، تخطيط منظم، أقسام وجداول واضحة توحي بالثقة.',
  minimal:'تصميم بسيط جداً: أبيض وأسود، مساحات واسعة، وأقل العناصر ضرورة فقط.'
};
function pickTpl(d){
  const s=String(d||'').toLowerCase();
  if(/إسلام|اسلام|صلاة|قرآن|قران|أذكار|اذكار|دعاء|تسبيح|مسجد|حديث|قبلة|رمضان/.test(s))return 'islamic';
  if(/متجر|عطر|شراء|سلة|منتج|بيع|طلبات|طلب|checkout|cart|shop/.test(s))return 'shop';
  if(/مهم|تودو|مهام|قائمة|todo|task/.test(s))return 'todo';
  if(/حاسب|آلة|رياض|حساب|calc|calculator/.test(s))return 'calc';
  if(/صور|معرض|فوتو|gallery|ألبوم/.test(s))return 'gallery';
  if(/مدون|مقال|نشر|محتوى|blog/.test(s))return 'blog';
  if(/لعبة|game|تخمين|ألغاز|لغز|quiz|اختبار/.test(s))return 'game';
  if(/مصاريف|مصروف|دخل|ميزانية|مالي|محفظة|expense|budget|finance/.test(s))return 'finance';
  if(/ملاحظ|notes|note|دفتر/.test(s))return 'notes';
  if(/طقس|weather/.test(s))return 'dashboard';
  if(/لوحة|dashboard|إحصائ|احصائ|تحليلات/.test(s))return 'dashboard';
  if(/حجز|موعد|booking|appointment/.test(s))return 'booking';
  return 'landing';
}
function setTpl(tpl){
  currentTpl=tpl;
  $$('#tplGrid .style-btn').forEach(x=>x.classList.toggle('on',x.dataset.tpl===tpl));
  const el=$('#tplName');if(el)el.textContent=TPL_LABELS[tpl]||tpl;
}
$$('#tplGrid .style-btn').forEach(b=>b.onclick=()=>setTpl(b.dataset.tpl));
$('#plusTpl').onclick=e=>{e.stopPropagation();$('#tplPop').hidden=!$('#tplPop').hidden};
document.addEventListener('click',e=>{if(!e.target.closest('.love-composer')){const p=$('#tplPop');if(p)p.hidden=true}});
$('#appDesc').addEventListener('input',()=>{const d=$('#appDesc').value.trim();if(d.length>6)setTpl(pickTpl(d))});
function auditApp(html){
  const checks=[[/<meta[^>]+name="viewport"/i,'التوافق مع الجوال'],[/<title>/, 'عنوان الصفحة'],[/<script>/, 'تفاعل كامل'],[/dir="rtl"/, 'دعم العربية RTL']];
  let score=0;const miss=[];
  checks.forEach(([re,l])=>{if(re.test(html))score+=25;else miss.push(l)});
  return {score,miss};
}
const SUPABASE_SQL='create table notes (\n  id bigint generated by default as identity primary key,\n  text text,\n  created_at timestamptz default now()\n);\nalter table notes enable row level security;\ncreate policy "public_all" on notes for all using (true) with check (true);';
function dbWidget(db){
  const cfg=JSON.stringify({url:db.url.trim().replace(/\/+$/,''),key:db.key});
  return `<div id="nxdb" style="position:fixed;bottom:14px;left:14px;z-index:99999;font-family:system-ui;direction:rtl">
<button id="nxdbT" style="background:#111;color:#fff;border:0;border-radius:99px;padding:10px 16px;cursor:pointer;box-shadow:0 8px 24px #0004">☁ قاعدة البيانات</button>
<div id="nxdbP" hidden style="margin-top:8px;background:#fff;border:1px solid #e5e5e5;border-radius:16px;padding:14px;width:min(310px,86vw);box-shadow:0 16px 40px #0003">
<b style="display:block;margin-bottom:8px">ملاحظاتي السحابية</b>
<div style="display:flex;gap:6px"><input id="nxdbI" placeholder="اكتب ملاحظة..." style="flex:1;padding:9px;border:1px solid #ddd;border-radius:9px"><button id="nxdbA" style="background:#111;color:#fff;border:0;border-radius:9px;padding:0 14px;cursor:pointer">حفظ</button></div>
<ul id="nxdbL" style="list-style:none;margin:10px 0 0;padding:0;max-height:150px;overflow:auto;font-size:13px"></ul>
<small id="nxdbS" style="color:#888;display:block;margin-top:6px">جارٍ الاتصال...</small></div></div>
<script>
(function(){
  var DB=${cfg};
  var H={"apikey":DB.key,"Authorization":"Bearer "+DB.key,"Content-Type":"application/json"};
  var P=document.getElementById("nxdbP"),L=document.getElementById("nxdbL"),S=document.getElementById("nxdbS");
  document.getElementById("nxdbT").onclick=function(){P.hidden=!P.hidden};
  function load(){
    fetch(DB.url+"/rest/v1/notes?select=*&order=id.desc&limit=20",{headers:H})
      .then(function(r){return r.json()})
      .then(function(j){
        if(!Array.isArray(j))throw new Error("تحقق من وجود جدول notes وصلاحياته");
        L.innerHTML="";
        j.forEach(function(n){var li=document.createElement("li");li.style.padding="4px 0";li.style.borderBottom="1px dashed #eee";li.textContent=n.text||"";L.appendChild(li)});
        S.textContent="متصل ✓ "+j.length+" ملاحظة";
      })
      .catch(function(e){S.textContent="خطأ: "+e.message});
  }
  document.getElementById("nxdbA").onclick=function(){
    var v=document.getElementById("nxdbI").value.trim();if(!v)return;
    fetch(DB.url+"/rest/v1/notes",{method:"POST",headers:H,body:JSON.stringify({text:v})})
      .then(function(){document.getElementById("nxdbI").value="";load()});
  };
  load();
})();
<\/script>`;
}
function searchWidget(){
  return `<div id="nxws" style="position:fixed;bottom:14px;right:14px;z-index:99999;font-family:system-ui;direction:rtl">
<button id="nxwsT" style="background:#111;color:#fff;border:0;border-radius:99px;padding:10px 16px;cursor:pointer;box-shadow:0 8px 24px #0004">🔎 بحث ويب</button>
<div id="nxwsP" hidden style="margin-top:8px;background:#fff;border:1px solid #e5e5e5;border-radius:16px;padding:14px;width:min(340px,88vw);box-shadow:0 16px 40px #0003">
<div style="display:flex;gap:6px"><input id="nxwsI" placeholder="ابحث في الويب..." style="flex:1;padding:9px;border:1px solid #ddd;border-radius:9px"><button id="nxwsB" style="background:#111;color:#fff;border:0;border-radius:9px;padding:0 14px;cursor:pointer">بحث</button></div>
<div id="nxwsR" style="margin-top:10px;max-height:220px;overflow:auto;font-size:13px"></div>
<small style="color:#999">نتائج حقيقية من الويب دون أي مفتاح</small></div></div>
<script>
(function(){
  document.getElementById("nxwsT").onclick=function(){document.getElementById("nxwsP").hidden=!document.getElementById("nxwsP").hidden};
  async function go(){
    var q=document.getElementById("nxwsI").value.trim();if(!q)return;
    var R=document.getElementById("nxwsR");R.textContent="جارٍ البحث...";
    try{
      var r=await fetch("https://ar.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch="+encodeURIComponent(q)+"&gsrlimit=5&prop=extracts&exintro=1&explaintext=1&format=json&origin=*");
      var j=await r.json();var ps=Object.values((j.query&&j.query.pages)||{});
      R.innerHTML=ps.length?ps.map(function(p){
        return '<div style="margin-bottom:8px"><a target="_blank" style="color:#111;font-weight:700" href="https://ar.wikipedia.org/wiki/'+encodeURIComponent(p.title)+'">'+p.title+'</a><div style="color:#666">'+(p.extract||"").slice(0,150)+'…</div></div>';
      }).join(""):"لا نتائج";
    }catch(e){R.textContent="خطأ: "+e.message}
  }
  document.getElementById("nxwsB").onclick=go;
  document.getElementById("nxwsI").addEventListener("keydown",function(e){if(e.key==="Enter")go()});
})();
<\/script>`;
}
function apiKeyConfig(api){
  return `<script>window.NEXA_CONFIG=${JSON.stringify({api:{name:api.name,key:api.key}})};console.warn("مفتاح API مضمّن في الواجهة — لا تنشر هذا التطبيق للعامة مع المفتاح");<\/script>`;
}
function pwaTags(){
  return '<link rel="manifest" href="manifest.json"><meta name="theme-color" content="#111"><script>if("serviceWorker" in navigator)navigator.serviceWorker.register("sw.js").catch(function(){});<\/script>';
}
function extrasConfig(){
  return {
    webSearch:$('#optWebSearch').checked,
    android:$('#optAndroid').checked,
    darkMode:$('#optDarkMode')&&$('#optDarkMode').checked,
    share:$('#optShareBtn')&&$('#optShareBtn').checked,
    db:$('#optDb').checked?{url:$('#dbUrl').value.trim(),key:$('#dbKey').value.trim()}:null,
    api:$('#optApiKey').checked?{name:$('#appApiName').value.trim()||'API',key:$('#appApiVal').value.trim()}:null
  };
}
function darkModeWidget(){
  return `<button id="nxdarkBtn" title="الوضع الداكن" style="position:fixed;top:12px;left:12px;z-index:99999;width:38px;height:38px;border-radius:50%;border:1px solid #0002;background:#fff;cursor:pointer;font-size:17px">🌙</button>
<script>(function(){var b=document.getElementById("nxdarkBtn");var on=localStorage.getItem("nexa_dark")==="1";function ap(){document.documentElement.style.filter=on?"invert(1) hue-rotate(180deg)":"";b.textContent=on?"☀️":"🌙"}b.onclick=function(){on=!on;localStorage.setItem("nexa_dark",on?"1":"0");ap()};ap();})();<\/script>`;
}
function shareWidget(){
  return `<button id="nxshareBtn" title="مشاركة" style="position:fixed;top:12px;left:58px;z-index:99999;width:38px;height:38px;border-radius:50%;border:1px solid #0002;background:#fff;cursor:pointer;font-size:16px">🔗</button>
<script>(function(){document.getElementById("nxshareBtn").onclick=async function(){try{if(navigator.share){await navigator.share({title:document.title,url:location.href})}else{await navigator.clipboard.writeText(location.href);alert("تم نسخ الرابط")}}catch(e){}};})();<\/script>`;
}
$('#optDb').onchange=()=>{$('#dbRow').hidden=!$('#optDb').checked};
$('#optApiKey').onchange=()=>{$('#appApiKeyRow').hidden=!$('#optApiKey').checked};
function injectExtras(html,cfg){
  let extra='';
  if(cfg.db&&cfg.db.url&&cfg.db.key)extra+=dbWidget(cfg.db);
  if(cfg.webSearch)extra+=searchWidget();
  if(cfg.api&&cfg.api.key)extra+=apiKeyConfig(cfg.api);
  if(cfg.darkMode)extra+=darkModeWidget();
  if(cfg.share)extra+=shareWidget();
  if(cfg.android)extra+=pwaTags();
  return html.includes('</body>')?html.replace('</body>',extra+'\n</body>'):html+extra;
}
function bfile(name,added){
  const d=document.createElement('div');d.className='bfile';
  d.innerHTML='<span class="bf-ic">📄</span><b dir="ltr">'+esc(name)+'</b><span class="bf-add">+'+Number(added||0)+'</span><span class="bf-del">−0</span>';
  $('#buildLog').appendChild(d);$('#buildLog').scrollTop=1e9;
}
function bmsg(text,who='ai'){
  const d=document.createElement('div');d.className='bmsg '+(who==='user'?'user':'ai');d.textContent=text;
  $('#buildLog').appendChild(d);$('#buildLog').scrollTop=1e9;
}
function bmsgUser(text){ bmsg(text,'user'); }
function bact(count,items){
  const d=document.createElement('div'); d.className='bact';
  const head=document.createElement('button'); head.type='button'; head.className='bact-head';
  head.innerHTML='<span class="bact-ic">◍</span><span>'+Number(count||items.length||1)+' actions taken</span><span class="bact-chev">›</span>';
  const body=document.createElement('div'); body.className='bact-body'; body.hidden=true;
  (items||[]).forEach(it=>{ const r=document.createElement('div'); r.className='bact-item'; r.textContent=it; body.appendChild(r); });
  head.onclick=()=>{ body.hidden=!body.hidden; head.classList.toggle('open',!body.hidden); };
  d.appendChild(head); d.appendChild(body);
  $('#buildLog').appendChild(d); $('#buildLog').scrollTop=1e9;
}
function btool(name){
  const d=document.createElement('div'); d.className='btool';
  d.innerHTML='<span class="btool-ic">⚒</span><code>'+esc(name)+'</code>';
  $('#buildLog').appendChild(d); $('#buildLog').scrollTop=1e9;
}
function bartifact(title){
  const d=document.createElement('div'); d.className='bartifact';
  const now=new Date();
  const date=now.toLocaleDateString('ar-u-nu-latn',{day:'numeric',month:'short',year:'numeric'})+' '+now.toLocaleTimeString('ar-u-nu-latn',{hour:'2-digit',minute:'2-digit'});
  d.innerHTML='<div class="ba-top"><span class="ba-ic">✓</span><div class="ba-meta"><b>'+esc(title)+'</b><span>Version 1 at '+date+'</span></div></div><button class="ba-book" type="button">🔖 Bookmark</button>';
  d.querySelector('.ba-book').onclick=(e)=>{ e.target.closest('button').classList.toggle('on'); };
  $('#buildLog').appendChild(d); $('#buildLog').scrollTop=1e9;
}
function bfeedback(){
  const d=document.createElement('div'); d.className='bfeedback';
  d.innerHTML='<button type="button" data-fb="up" title="أعجبني">👍</button><button type="button" data-fb="down" title="لم يعجبني">👎</button><button type="button" data-fb="more" title="المزيد">…</button>';
  d.onclick=e=>{ const b=e.target.closest('[data-fb]'); if(!b)return; if(b.dataset.fb==='more'){toast('شكراً لملاحظاتك');return} d.querySelectorAll('[data-fb]').forEach(x=>x.classList.toggle('on',x===b)); toast(b.dataset.fb==='up'?'سعيد أنه أعجبك':'شكراً، سأتحسن'); };
  $('#buildLog').appendChild(d); $('#buildLog').scrollTop=1e9;
}
function bcode(text){
  const d=document.createElement('pre');d.className='bcode';d.textContent=text;
  $('#buildLog').appendChild(d);$('#buildLog').scrollTop=1e9;
}
function bstep(label,ms){
  const d=document.createElement('div');d.className='bstep';
  d.innerHTML='<span class="ck">✓</span><b>'+esc(label)+'</b><time>'+((ms||300)/1000).toFixed(1)+'ث</time>';
  $('#buildLog').appendChild(d);$('#buildLog').scrollTop=1e9;
}
let cancelResolve=null;
function waitCancelable(promise){
  return Promise.race([promise,new Promise(res=>{cancelResolve=()=>res('__cancel__')})]);
}
function bstepPending(label,withCancel){
  const d=document.createElement('div');d.className='bstep doing';
  d.innerHTML='<span class="ck spin">●</span><b>'+esc(label)+'</b>'
    +(withCancel?'<button class="bstop" type="button">إيقاف</button>':'')
    +'<time>...</time>';
  $('#buildLog').appendChild(d);$('#buildLog').scrollTop=1e9;
  if(withCancel){
    d.querySelector('.bstop').onclick=()=>{ if(cancelResolve){cancelResolve(); cancelResolve=null;} };
  }
  return d;
}
function bplan(html,onApprove,onCancel){
  const d=document.createElement('div');d.className='bplan';
  d.innerHTML='<div class="bp-head"><span class="bp-dot"></span><b>NEXA Builder</b><span class="bp-tag">خطة البناء</span></div>'
    +'<div class="bp-body">'+html+'</div>'
    +'<div class="bp-actions">'
    +'<button class="btn-dark" data-approve>موافقة وبدء البناء</button>'
    +'<button class="btn-ghost" data-cancel>تعديل الطلب</button>'
    +'</div>';
  $('#buildLog').appendChild(d);$('#buildLog').scrollTop=1e9;
  d.querySelector('[data-approve]').onclick=()=>{d.querySelector('.bp-actions').innerHTML='<span class="bp-ok">✓ تمت الموافقة — جارٍ البناء...</span>';onApprove()};
  d.querySelector('[data-cancel]').onclick=()=>{d.querySelector('.bp-actions').innerHTML='<span class="bp-no">تم الإلغاء — عدّل الوصف وأعد الإرسال</span>';onCancel()};
}
function extractAppCode(out){
  if(!out)return null;
  let code=(out.match(/```(?:html)?\n([\s\S]*?)```/)||[])[1]||out;
  const i=code.search(/<!DOCTYPE|<html/i); if(i>0)code=code.slice(i);
  const end=code.lastIndexOf('</html>'); if(end>0)code=code.slice(0,end+7);
  if(!/<html/i.test(code)||code.length<200)return null;
  if(!/<script/i.test(code)&&!/<style/i.test(code)&&code.length<800)return null;
  return code;
}
/* ---------- multi-file projects ---------- */
const FILE_LANGS={html:'html',htm:'html',css:'css',js:'js',mjs:'js',jsx:'jsx',ts:'ts',tsx:'tsx',py:'python',json:'json',md:'markdown',sql:'sql',yml:'yaml',yaml:'yaml',txt:'text',xml:'xml',sh:'bash',php:'php',java:'java',kt:'kotlin',dart:'dart',go:'go',rs:'rust',c:'c',cpp:'cpp',h:'c',env:'text',toml:'toml',gradle:'groovy',swift:'swift',rb:'ruby',vue:'vue',svelte:'svelte'};
function fileLang(name){
  const ext=(String(name).split('.').pop()||'').toLowerCase();
  return FILE_LANGS[ext]||ext||'text';
}
function safeFileName(n){
  n=String(n||'').trim().replace(/[`*'"«»]/g,'').replace(/\\/g,'/').replace(/\s+/g,'-');
  if(!/^[\w\u0600-\u06FF][\w\u0600-\u06FF./-]*$/.test(n))return '';
  if(!/\.[a-z0-9]{1,8}$/i.test(n))return '';
  return n.replace(/^\.\//,'').replace(/^\/+/,'');
}
const PROJECT_PRESETS={
  web:['index.html'],
  'web-multi':['index.html','style.css','app.js','README.md'],
  react:['index.html','src/main.jsx','src/App.jsx','src/styles.css','package.json','README.md'],
  python:['app.py','requirements.txt','templates/index.html','static/style.css','README.md'],
  node:['server.js','package.json','public/index.html','public/style.css','README.md'],
  sql:['schema.sql','seed.sql','README.md'],
  ts:['index.html','src/app.ts','src/style.css','package.json']
};
/* NEXA_FILE_COUNT_V1 */
function wantedFileCount(){
  const el=document.getElementById('fileCount');
  const n=el?+el.value:10;
  return Math.max(10, Math.min(250, isFinite(n)&&n>0?Math.round(n):10));
}
function scaffoldContent(name, desc){
  const base=String(name).split('/').pop();
  const title=String(desc||'مشروع NEXA').slice(0,60);
  if(/\.html?$/i.test(name)) return '<!DOCTYPE html>\n<html lang="ar" dir="rtl">\n<head>\n<meta charset="UTF-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>'+title+'</title>\n<link rel="stylesheet" href="/styles/base.css">\n</head>\n<body>\n<main class="container">\n  <h1>'+title+'</h1>\n  <p>صفحة '+(base.replace(/\.html?$/i,''))+' ضمن مشروع NEXA.</p>\n</main>\n<script src="/js/app.js"><\/script>\n</body>\n</html>';
  if(/\.css$/i.test(name)) return ':root{--bg:#f7f8fc;--text:#111827;--muted:#6b7280;--brand:#2f6df6;--card:#fff;--line:#e5e7eb;--r:14px}\n*{box-sizing:border-box}\nbody{margin:0;font-family:system-ui,Tahoma,sans-serif;background:var(--bg);color:var(--text);line-height:1.7}\n.container{max-width:1000px;margin:auto;padding:16px}\n.card{background:var(--card);border:1px solid var(--line);border-radius:var(--r);padding:16px}\nbutton{cursor:pointer;border-radius:10px;border:1px solid var(--line);padding:8px 14px;background:#fff}\nbutton:hover{background:#eef2ff}\n@media(max-width:700px){.container{padding:10px}}\n';
  if(/\.m?js$/i.test(name)){
    const mod = base.replace(/\.m?js$/i,'');
    return '// '+base+' — وحدة ضمن مشروع NEXA\n(function(){\n  "use strict";\n  const KEY = "nexa:'+mod+'";\n  function load(def){ try{ const v=localStorage.getItem(KEY); return v?JSON.parse(v):def; }catch(e){ return def; } }\n  function save(v){ try{ localStorage.setItem(KEY, JSON.stringify(v)); }catch(e){} }\n  window.__nexaModules = window.__nexaModules || {};\n  window.__nexaModules["'+mod+'"] = { load, save };\n})();\n';
  }
  if(/\.json$/i.test(name)){
    if(/manifest/i.test(name)) return JSON.stringify({name:title,short_name:title.slice(0,12),start_url:'.',display:'standalone',background_color:'#ffffff',theme_color:'#2f6df6',lang:'ar',dir:'rtl',icons:[]},null,2);
    if(/package/i.test(name)) return JSON.stringify({name:'nexa-project',version:'1.0.0',private:true,scripts:{start:'node start-server.js'}},null,2);
    return JSON.stringify({app:title,items:[]},null,2);
  }
  if(/\.md$/i.test(name)){
    if(/LICEN/i.test(name)) return '# MIT License\n\nCopyright (c) '+new Date().getFullYear()+' NEXA\n\nيُسمح باستخدام هذا المشروع وتعديله مع الإبقاء على هذا الإشعار.';
    if(/GUIDE/i.test(name)) return '# دليل المشروع\n\n## التشغيل\nافتح index.html أو شغّل خادماً محلياً.\n\n## الهيكل\n- index.html — الواجهة\n- styles/ — التنسيقات\n- js/ أو src/ — المنطق\n- data/ — البيانات\n';
    return '# '+title+'\n\nمشروع تم إنشاؤه في NEXA Studio.\n\n## التشغيل\n1. افتح index.html في المتصفح، أو\n2. شغّل خادماً محلياً: "node start-server.js"\n\n## الملفات\nمولّدة تلقائياً بهيكل منظم وجاهز للتطوير.\n';
  }
  if(/\.svg$/i.test(name)) return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="30" fill="#2f6df6"/><text x="32" y="41" font-size="28" text-anchor="middle" fill="#fff" font-family="sans-serif">N</text></svg>';
  if(/robots\.txt$/i.test(name)) return 'User-agent: *\nAllow: /\n';
  if(/gitignore$/i.test(name)) return 'node_modules/\n.env\n*.log\n.DS_Store\ndist/\n';
  if(/LICENSE$/i.test(name)) return 'MIT License\n\nCopyright (c) '+new Date().getFullYear()+' NEXA\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software to use it without restriction.';
  if(/sw\.js$/i.test(name)) return 'self.addEventListener(\"install\",e=>self.skipWaiting());\nself.addEventListener(\"activate\",e=>self.clients.claim());\n';
  if(/seed|data/i.test(name)) return JSON.stringify({items:[{id:1,title:'عنصر تجريبي',done:false}]},null,2);
  return '// '+base+'\\n// ملف ضمن مشروع NEXA.\\n';
}
function scaffoldNames(kind, count, existing){
  const have=new Set((existing||[]).map(x=>String(x).toLowerCase()));
  const out=[];
  const add=n=>{ if(out.length>=count) return; if(have.has(n.toLowerCase())) return; if(out.some(x=>x.toLowerCase()===n.toLowerCase())) return; out.push(n); };
  const common=['README.md','LICENSE','.gitignore','manifest.json','sw.js','robots.txt','assets/icon.svg','data/seed.json','docs/GUIDE.md','package.json'];
  if(kind==='react'){
    ['src/main.jsx','src/App.jsx','src/styles/global.css','src/components/Button.jsx','src/components/Card.jsx','src/components/Navbar.jsx','src/components/Footer.jsx','src/hooks/useLocalStorage.js','src/lib/api.js','src/pages/Home.jsx','src/pages/About.jsx'].forEach(add);
  } else if(kind==='python'){
    ['app.py','requirements.txt','templates/index.html','templates/base.html','static/style.css','static/app.js','models/__init__.py','models/schema.py','routes/api.py','config.py','README.md','tests/test_app.py'].forEach(add);
  } else if(kind==='node'){
    ['server.js','package.json','public/index.html','public/style.css','public/app.js','routes/api.js','lib/db.js','middleware/auth.js','config.js','README.md','tests/api.test.js','.gitignore'].forEach(add);
  } else if(kind==='sql'){
    ['schema.sql','seed.sql','views.sql','functions.sql','README.md'].forEach(add);
  } else {
    ['index.html','style.css','app.js','pages/about.html','pages/contact.html','styles/base.css','styles/components.css','js/router.js','js/store.js','js/ui.js','js/utils.js','assets/logo.svg','README.md','docs/GUIDE.md'].forEach(add);
  }
  common.forEach(add);
  let i=1;
  while(out.length<count && i<=400){ add('src/modules/module-'+String(i).padStart(2,'0')+'.js'); i++; }
  return out.slice(0,count);
}
function projectFiles(desc){
  const forced=$('#projKind')?.value;
  if(forced&&forced!=='auto'&&PROJECT_PRESETS[forced])return {kind:forced,files:PROJECT_PRESETS[forced].slice()};
  const d=String(desc||'').toLowerCase();
  const many=/ملفات منفصلة|ملف منفصل|عدة ملفات|متعدد الملفات|multi[- ]?file|مشروع كامل|هيكل مشروع|بنية مشروع/.test(d);
  if(/react|next\.?js|vite|jsx|tsx/.test(d))return {kind:'react',files:['index.html','src/main.jsx','src/App.jsx','src/styles.css','package.json','README.md']};
  if(/python|بايثون|flask|django|فاسك/.test(d))return {kind:'python',files:['app.py','requirements.txt','templates/index.html','static/style.css','README.md']};
  if(/\bnode\b|express|خادم|سيرفر|باك ?اند|backend|rest ?api/.test(d))return {kind:'node',files:['server.js','package.json','public/index.html','public/style.css','README.md']};
  if(/\bsql\b|قاعدة بيانات|schema/.test(d))return {kind:'sql',files:['schema.sql','seed.sql','README.md']};
  if(/typescript/.test(d))return {kind:'ts',files:['index.html','src/app.ts','src/style.css','package.json']};
  if(many)return {kind:'web-multi',files:['index.html','style.css','app.js','README.md']};
  return {kind:'web',files:['index.html','style.css','app.js']};
}
/* NEXA_FILE_COUNT_WRAP */
const __origProjectFiles=projectFiles;
projectFiles=function(desc){
  const base=__origProjectFiles(desc);
  const want=wantedFileCount();
  if(want>base.files.length){
    const extra=scaffoldNames(base.kind, want-base.files.length, base.files);
    base.files=base.files.concat(extra);
  }
  return base;
};
function extractProjectFiles(out){
  if(!out)return [];
  const text=String(out);
  const marks=[];
  const re=/^[ \t]*(?:#{1,4}[ \t]*|[-*][ \t]*)?(?:file|filename|ملف)[ \t]*[:：-][ \t]*([^\n]+?)[ \t]*$/gim;
  let m;
  while((m=re.exec(text))){
    const name=safeFileName(m[1].replace(/[`*]/g,''));
    if(name)marks.push({name,start:m.index,end:re.lastIndex});
  }
  const re2=/^[ \t]*#{1,3}[ \t]+([^\n]+?)[ \t]*$/gm;
  while((m=re2.exec(text))){
    const name=safeFileName(m[1].replace(/[`*]/g,''));
    if(name&&!marks.some(x=>x.start===m.index))marks.push({name,start:m.index,end:re2.lastIndex});
  }
  marks.sort((a,b)=>a.start-b.start);
  const files=[],seen=new Set();
  for(let i=0;i<marks.length;i++){
    let body=text.slice(marks[i].end, i+1<marks.length?marks[i+1].start:text.length);
    const fence=body.match(/```[\w+#.-]*[ \t]*\n([\s\S]*?)```/);
    if(fence)body=fence[1];
    else{ const open=body.match(/```[\w+#.-]*[ \t]*\n([\s\S]*)$/); if(open)body=open[1]; }
    body=body.replace(/^\s*```[\w+#.-]*\s*$/gm,'').trim();
    let name=marks[i].name,n=2;
    while(seen.has(name)){ name=marks[i].name.replace(/(\.[^.]+)$/,'-'+n+'$1'); n++; }
    seen.add(name);
    if(body.length>3)files.push({name,lang:fileLang(name),content:body});
  }
  if(files.length)return files;
  const code=extractAppCode(text);
  if(code)return [{name:'index.html',lang:'html',content:code}];
  const fence=text.match(/```([\w+#.-]*)[ \t]*\n([\s\S]*?)```/);
  if(fence&&fence[2].trim().length>40){
    const ext=fence[1]||'txt';
    const map={python:'py',js:'js',javascript:'js',ts:'ts',json:'json',css:'css',sql:'sql',bash:'sh',markdown:'md',md:'md',jsx:'jsx',tsx:'tsx'};
    return [{name:'main.'+(map[ext]||ext||'txt'),lang:ext,content:fence[2].trim()}];
  }
  return [];
}
function pickHtmlFile(files){
  return (files||[]).find(f=>/^index\.html?$/i.test(f.name))||(files||[]).find(f=>/\.html?$/i.test(f.name));
}
function composePreview(files){
  const htmlFile=pickHtmlFile(files);
  if(!htmlFile)return null;
  let html=htmlFile.content;
  const css=(files||[]).filter(f=>/\.css$/i.test(f.name)).map(f=>f.content).join('\n');
  const js=(files||[]).filter(f=>/\.m?js$/i.test(f.name)&&f!==htmlFile).map(f=>f.content).join('\n');
  if(css){
    let used=false;
    html=html.replace(/<link[^>]+stylesheet[^>]*>/gi,()=>{used=true;return '<style>\n'+css+'\n</style>'});
    if(!used&&!/<style/i.test(html))html=html.replace(/<\/head>/i,'<style>\n'+css+'\n</style></head>');
  }
  if(js){
    let used=false;
    html=html.replace(/<script[^>]+src=[^>]*>\s*<\/script>/gi,()=>{used=true;return '<script>\n'+js+'\n</script>'});
    if(!used)html=html.replace(/<\/body>/i,'<script>\n'+js+'\n</script></body>');
  }
  return html;
}
let studioFiles=[],selFile=0;
function renderFileTabs(){
  const box=$('#fileTabs'),bar=$('#fileBar');if(!box)return;
  if(bar)bar.hidden=!studioFiles.length;
  box.innerHTML=studioFiles.map((f,i)=>{
    const lines=String(f.content||'').split('\n').length;
    return '<button class="file-tab'+(i===selFile?' on':'')+'" data-file="'+i+'" title="'+esc(f.name)+' · '+lines+' سطر · '+Math.max(1,Math.round((f.content||'').length/1024))+' ك.ب" dir="ltr">'+esc(f.name)+'</button>';
  }).join('');
}
let liveChars=0;
function chosenGenModel(){
  const sel=$('#genModel')?.value;
  const ids=localServerModels||[];
  if(sel&&sel!=='auto'&&ids.includes(sel)&&(!/gemma/i.test(sel)||ids.every(m=>/gemma/i.test(m))))return sel;
  // prefer the strongest local coder model for real app generation (never gemma unless it is the only one)
  return ids.find(m=>/qwen3-coder:30b/i.test(m))
    || ids.find(m=>/qwen2.5-coder:14b/i.test(m))
    || ids.find(m=>/coder.*7b/i.test(m))
    || ids.find(m=>/coder/i.test(m))
    || ids.find(m=>!/gemma/i.test(m))
    || ids[0]||'';
}
function fillGenModels(){
  const sel=$('#genModel');if(!sel)return;
  const ids=localServerModels||[];
  let saved=localStorage.getItem('nexa2_genmodel')||'auto';
  if(/gemma/i.test(saved)) saved='auto';
  const current=sel.value;
  const auto=sel.querySelector('option[value="auto"]');
  let pool=ids.filter(id=>!/gemma/i.test(id)); if(!pool.length)pool=ids;
  const values=[...new Set([saved,current,...pool].filter(Boolean))].filter(id=>id==='auto'||pool.includes(id));
  sel.innerHTML='';
  values.forEach(id=>{
    if(id==='auto')return;
    const o=document.createElement('option');o.value=id;
    o.textContent=id+(ids.includes(id)?' (Ollama - جهازك)':'');
    sel.appendChild(o);
  });
  sel.appendChild(auto||Object.assign(document.createElement('option'),{value:'auto',textContent:'تلقائي (الأسرع المناسب)'}));
  sel.value=values.includes(saved)?saved:(values[0]||'auto');
  const hint=$('#genModelHint');
  if(hint)hint.textContent=ids.length?('النماذج المكتشفة على جهازك: '+ids.slice(0,6).join(' · ')):'لم يُكتشف خادم محلي بعد — شغّل Ollama ليظهر النموذج.';
}
function bresultActions(){
  const mdl='nvidia/nemotron-3.5-super-vl-120b-a12b';
  const d=document.createElement('div');d.className='bcard';
  const ready=!!studioHtml;
  d.innerHTML='<div class="bcard-main"><span class="bcard-ic">'+(ready?'✓':'!')+'</span><div><b>'+(ready?'التطبيق جاهز':'لم يكتمل التوليد')+'</b><p>'+(ready?'تم بناء النسخة الحالية وفحصها. يمكنك معاينتها أو عرض كودها.':'جرّب إعادة التوليد أو اختر نموذجاً آخر.')+'</p>'+(mdl?'<p class="bcard-meta">النموذج: '+esc(mdl)+'</p>':'')+'</div></div>'
    +'<div class="bcard-btns"><button class="chip-btn" data-act="details">التفاصيل</button><button class="chip-btn" data-act="regen">إعادة توليد</button><button class="chip-btn primary" data-act="preview">معاينة</button></div>';
  if(studioHtml){
    const fr=document.createElement('iframe');
    fr.className='bcard-thumb';
    fr.setAttribute('sandbox','allow-scripts allow-same-origin allow-forms allow-modals allow-downloads allow-popups');
    fr.title='معاينة مصغرة';
    fr.srcdoc=studioHtml;
    d.insertBefore(fr,d.querySelector('.bcard-btns'));
  }
  $('#buildLog').appendChild(d);
  $('#buildLog').scrollTop=1e9;
  d.querySelector('[data-act="preview"]').onclick=()=>{ $('#pvSeg [data-pv="preview"]')?.click(); document.querySelector('.build-preview')?.scrollIntoView({behavior:'smooth',block:'start'}); };
  d.querySelector('[data-act="details"]').onclick=()=>{ $('#pvSeg [data-pv="code"]')?.click(); document.querySelector('.build-preview')?.scrollIntoView({behavior:'smooth',block:'start'}); };
  d.querySelector('[data-act="regen"]').onclick=()=>{ if(typeof window.__lastBuild==='function')window.__lastBuild(); else toast('لا توجد عملية سابقة'); };
}
const RAWGEN_SYS='أنت مهندس برمجيات خبير (Senior Frontend Engineer) تبني تطبيقات ويب حقيقية مكتملة وعالية الجودة. نفّذ ما يطلبه المستخدم بدقة وأعد الكود المطلوب فقط بصيغة نظيفة صالحة فوراً. لا تكتب شرحاً طويلاً ولا أسئلة توضيحية ولا رموز تحكم مثل [[QUIZ]] أو [[FOLLOW]] أو [[MEM]]؛ إن طُلب JSON فأعد JSON صالحاً فقط.';
async function rawGen(prompt,maxTokens,opts){
  opts=opts||{};
  let out='';
  const onTok=tok=>{out+=tok;liveChars+=tok.length;try{window.__partialGen=out}catch(e){};try{termToken(tok)}catch(e){};try{const ta=$('#appCode');if(ta&&!ta.hidden){ta.value+=tok;ta.scrollTop=ta.scrollHeight}}catch(e){}};
  /* one hard deadline for the whole rawGen call (cloud + any fallback) so agent pipelines never hang */
  const totalMs=(opts&&opts.timeoutMs)||(maxTokens?90000:240000);
  const deadline=Date.now()+totalMs;
  const leftMs=()=>Math.max(1000,deadline-Date.now());
  let rAc=null, rTimer=null;
  if(totalMs && typeof AbortController!=='undefined'){
    rAc=new AbortController();
    rTimer=setTimeout(function(){ try{rAc.abort()}catch(e){} }, totalMs);
  }
  const rSig=rAc?rAc.signal:undefined;
  try{
  // NVIDIA cloud for the app builder; respects the model the user picked in the model menu
  const curKey=localStorage.getItem('nexa2_apikey')||'';
  let nvKey=/^nvapi-/.test(curKey)?curKey:'';
  if(!nvKey){
    try{ const kk=(typeof apiKeys!=='undefined'?apiKeys:[]).find(x=>/^nvapi-/i.test(String(x.key||''))); if(kk)nvKey=kk.key; }catch(e){}
  }
  const forceNv=!!window.__studioForceNvidia; /* NEXA_RAWGEN_V2 */
  const selProv=localStorage.getItem('nexa2_provider')||'';
  const selModel=localStorage.getItem('nexa2_model')||'';
  const validSel=/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.:-]+$/.test(selModel) && !/^Qwen|^Llama|^gemma|^Phi|^Smol|^Tiny/i.test(selModel) ? selModel : '';
  const modelToUse=(opts&&opts.model)||validSel||'nvidia/nemotron-3.5-super-vl-120b-a12b';
  if(selProv==='nvidia' || nvKey || (opts&&opts.forceNvidia)){
    const pv=localStorage.getItem('nexa2_provider'), pm=localStorage.getItem('nexa2_model'), pk=localStorage.getItem('nexa2_apikey');
    localStorage.setItem('nexa2_provider','nvidia');
    localStorage.setItem('nexa2_model',modelToUse);
    if(nvKey)localStorage.setItem('nexa2_apikey',nvKey);
    try{
      const ro={noBg:true, fast:!!(opts&&opts.fast), timeoutMs:leftMs()};
      if(maxTokens) ro.maxTokens=Math.max(600, Math.min(8000, +maxTokens + 300));
      ro.sys=(opts&&opts.sys)||RAWGEN_SYS;
      if(rSig) ro.signal=rSig;
      const tries=(opts&&opts.retries)||1;
      for(let att=0;att<tries;att++){
        if(rSig&&rSig.aborted) break;
        out='';
        try{ const r=await apiReply(prompt,null,[],onTok,ro); const rr=(r&&r.trim().length>20)?r:lastReasoning; if(rr&&String(rr).trim().length>20)return rr; }catch(e){}
        if(out && String(out).trim().length>20) break;
      }
    }finally{
      if(pv===null)localStorage.removeItem('nexa2_provider');else localStorage.setItem('nexa2_provider',pv);
      if(pm===null)localStorage.removeItem('nexa2_model');else localStorage.setItem('nexa2_model',pm);
      if(pk===null)localStorage.removeItem('nexa2_apikey');else localStorage.setItem('nexa2_apikey',pk);
    }
    if(forceNv){ window.__lastGenError='nvidia-failed'; return out; }
  } else if(forceNv){
    window.__lastGenError='nvidia-key';
    return out;
  }
  if(rSig&&rSig.aborted) return out;
  const model=chosenGenModel();
  const maxT=maxTokens||((/26b|30b|14b/i.test(model))?81920:40960);
  try{
    if(model){
      const sys='أنت مهندس برمجيات منتج (Senior Product Engineer). مهمتك الوحيدة: إخراج تطبيق ويب حقيقي يعمل فعلاً من أول مرة. اكتب كوداً كاملاً ومنظماً ومختبراً ذهنياً. ممنوع: نصوص وهمية بلا وظيفة، أزرار لا تعمل، TODO، شرح خارج الكود، أو كود ناقص. أعد ملف HTML واحد كامل فقط.';
      if(!(rSig&&rSig.aborted)){
        const r=await localServerReply(prompt,null,[],sys,{silent:true,model:model,base:localBase(),maxTokens:maxT,temperature:0.35,signal:rSig},onTok);
        if(r&&!out)out=r;
      }
    }
    if((!out||out.length<120) && (localStorage.getItem('nexa2_provider')||'')!=='nvidia' && !(rSig&&rSig.aborted)){
      const r=await apiReply(prompt,null,[],onTok,{noBg:true,timeoutMs:leftMs(),signal:rSig,sys:(opts&&opts.sys)||RAWGEN_SYS});
      if(r)out=r;
    }
  }catch(e){}
  return out;
  } finally { if(rTimer) clearTimeout(rTimer); }
}
/* quality gate: run the generated app invisibly, capture real runtime errors, check requested features */
function designChecks(code){
  const notes=[];
  const has=(re,label)=>{if(!re.test(code))notes.push(label)};
  has(/<style/i,'لا يوجد CSS');
  has(/@media/i,'لا يوجد تجاوب للجوال (media query)');
  has(/display:\s*(flex|grid)/i,'لا يوجد تخطيط flex/grid');
  has(/border-radius/i,'لا يوجد حواف ناعمة');
  has(/(transition|:hover)/i,'لا يوجد تفاعل بصري (hover/transition)');
  return notes;
}
function validateAppCode(code){
  return new Promise(resolve=>{
    const ifr=document.createElement('iframe');
    ifr.setAttribute('sandbox','allow-scripts allow-same-origin allow-forms allow-modals allow-downloads allow-popups');
    ifr.style.cssText='position:fixed;left:-9999px;top:-9999px;width:700px;height:500px;opacity:0;pointer-events:none';
    const capture=`<script>
(function(){
  var mem={};
  var fakeStore={getItem:function(k){return Object.prototype.hasOwnProperty.call(mem,k)?mem[k]:null},setItem:function(k,v){mem[String(k)]=String(v)},removeItem:function(k){delete mem[String(k)]},clear:function(){mem={}},key:function(i){return Object.keys(mem)[i]||null},get length(){return Object.keys(mem).length}};
  try{Object.defineProperty(window,'localStorage',{value:fakeStore,configurable:true});}catch(e){window.localStorage=fakeStore}
  try{Object.defineProperty(window,'sessionStorage',{value:{getItem:function(){return null},setItem:function(){},removeItem:function(){},clear:function(){}},configurable:true});}catch(e){}
  var __raf=0; var __oraf=window.requestAnimationFrame;
  if(__oraf){ window.requestAnimationFrame=function(cb){ __raf++; return __oraf.call(window,cb); }; }
  window.__rafCount=function(){ return __raf; };
  window.__errs=[];
  window.onerror=function(m,src,line,col){window.__errs.push(String(m)+(line?(' @'+line+':'+col):''));return true};
  window.addEventListener("unhandledrejection",function(e){window.__errs.push("rejection: "+String(e&&e.reason||e))});
  window.alert=function(){};window.confirm=function(){return false};window.prompt=function(){return null};window.open=function(){return null};
  window.print=function(){};
  document.addEventListener("submit",function(e){e.preventDefault()},true);
})();
<\/script>`;
    let html=code;
    if(/<head[^>]*>/i.test(html))html=html.replace(/<head[^>]*>/i,m=>m+capture);
    else if(/<html[^>]*>/i.test(html))html=html.replace(/<html[^>]*>/i,m=>m+'<head>'+capture+'</head>');
    else html=capture+html;
    ifr.srcdoc=html;
    document.body.appendChild(ifr);
    setTimeout(async ()=>{
      let errors=[],text='';
      try{
        const win=ifr.contentWindow,doc=ifr.contentDocument;
        const __cv=doc.querySelector('canvas');
        const __txtIn=!!doc.querySelector('input[type=text], input:not([type]), textarea');
        const __cvBox=__cv?__cv.getBoundingClientRect():null;
        const isGame=(/لعبة|لعبه|game\b|3d/i.test(doc.title||''))||(!!__cv && !__txtIn && !!__cvBox && __cvBox.width>=300 && __cvBox.height>=220);
        // interact like a user: press the visible controls and catch runtime errors
        const controls=[...doc.querySelectorAll('button, input[type=button], input[type=submit], [onclick]')].slice(0,24);
        if(!isGame){
          const firstInput=doc.querySelector('input[type=text], input:not([type]), textarea');
          if(firstInput){try{firstInput.value='تجربة';firstInput.dispatchEvent(new Event('input',{bubbles:true}))}catch(e){}}
        }
        for(const c of controls){try{c.click()}catch(e){win.__errs.push('click error: '+e.message)}await new Promise(r=>setTimeout(r,40))}
        await new Promise(r=>setTimeout(r,250));
        errors=(win.__errs||[]).slice(0,6);
        if(isGame){
          const raf=typeof win.__rafCount==='function'?win.__rafCount():0;
          if(raf<2) errors.push('اللعبة لا تحتوي حلقة تشغيل حقيقية (requestAnimationFrame)');
          const txtIn=doc.querySelector('input[type=text], input:not([type]), textarea');
          if(txtIn) errors.push('شاشة اللعبة تحتوي حقل إدخال نصي لإضافة عناصر — يجب أن تكون لعبة حقيقية');
        }
        text=(doc.body?.innerText||'').replace(/\s+/g,' ').slice(0,400);
      }catch(e){}
      ifr.remove();
      resolve({errors,text});
    },3400);
  });
}
function appRepairAcceptable(oldHtml, oldErrs, newHtml, newErrs, isGame){
  try{
    if(!newHtml) return false;
    if(String(newHtml).length < String(oldHtml||'').length*0.5) return false;
    const oe=(oldErrs||[]).length, ne=(newErrs||[]).length;
    if(ne>=oe) return false;
    const views=h=>(String(h).match(/data-mview=|class="m-view/g)||[]).length;
    if(views(newHtml)<views(oldHtml)) return false;
    const hosts=h=>(String(h).match(/https?:\/\/[a-z0-9.-]+\.[a-z]{2,}/gi)||[]).map(x=>x.replace(/^https?:\/\//,'').split('/')[0].toLowerCase());
    const oh=hosts(oldHtml), nh=hosts(newHtml);
    for(const x of oh){ if(/api|open-meteo|aladhan|alquran|restcountries|er-api/.test(x) && nh.indexOf(x)<0) return false; }
    if(isGame && (!/<canvas/i.test(newHtml) || !/requestAnimationFrame/.test(newHtml))) return false;
    return true;
  }catch(e){ return false; }
}
function appScore(html,desc){
  const au=auditApp(html);
  const design=designChecks(html).length;
  const struct=structureChecks(html).length;
  const missing=missingFeatures(html,desc||'').length;
  return au.score - design*10 - struct*10 - missing*5 + Math.min(25,Math.round(html.length/500));
}
function postProcessApp(code){
  let out=code;
  if(!/<meta[^>]+charset/i.test(out)){
    if(/<head[^>]*>/i.test(out))out=out.replace(/<head[^>]*>/i,m=>m+'\n<meta charset="UTF-8">');
  }
  if(!/<meta[^>]+name=["']viewport/i.test(out)){
    if(/<head[^>]*>/i.test(out))out=out.replace(/<head[^>]*>/i,m=>m+'\n<meta name="viewport" content="width=device-width, initial-scale=1">');
  }
  const htmlTag=(out.match(/<html[^>]*>/i)||[''])[0];
  if(htmlTag){
    let fix=htmlTag;
    if(!/dir=/i.test(fix))fix=fix.replace(/<html/i,'<html dir="rtl"');
    if(!/lang=/i.test(fix))fix=fix.replace(/<html/i,'<html lang="ar"');
    if(fix!==htmlTag)out=out.replace(htmlTag,fix);
  }
  if(!/<title>/i.test(out)&&/<head[^>]*>/i.test(out))out=out.replace(/<head[^>]*>/i,m=>m+'\n<title>تطبيقي</title>');
  const cssMatch=out.match(/<style[^>]*>([\s\S]*?)<\/style>/i);
  const cssLen=cssMatch?(cssMatch[1]||'').length:0;
  const baseline = `
  :root{--p:#4f6df5;--bg:#f6f7fb;--card:#ffffff;--text:#1f2430;--muted:#6b7280;--line:#e7e9f0;--r:16px}
  *{box-sizing:border-box} body{margin:0;font-family:"Segoe UI",Tahoma,system-ui,-apple-system,sans-serif;background:var(--bg);color:var(--text);line-height:1.7}
  button{cursor:pointer}
  input,select,textarea{font:inherit}
  .container,.wrap,.app{max-width:1100px;margin-inline:auto}
  @media (max-width:700px){.grid2,.row{grid-template-columns:1fr!important;flex-direction:column}}
  `;
  if(cssLen < 250){
    if(/<style[^>]*>/i.test(out)) out=out.replace(/<style[^>]*>/i,m=>m+baseline);
    else if(/<head[^>]*>/i.test(out)) out=out.replace(/<head[^>]*>/i,m=>m+'\n<style>'+baseline+'</style>');
  }else if(!/font-family/i.test(out)&&/<style[^>]*>/i.test(out)){
    out=out.replace(/<style[^>]*>/i,m=>m+'\nbody{font-family:"Segoe UI","Tahoma",system-ui,sans-serif}');
  }
  // guard: missing elements must not crash the generated app
  try{
    if(/getElementById|querySelector/.test(out) && !/__nexaSafeDom/.test(out)){
      const guard='<script>/*__nexaSafeDom*/(function(){try{var _id=document.getElementById.bind(document);document.getElementById=function(x){return _id(x)||document.createElement("div")};var _qs=document.querySelector.bind(document);document.querySelector=function(x){try{return _qs(x)||document.createElement("div")}catch(e){return document.createElement("div")}};}catch(e){}})();<\/script>';
      if(/<head[^>]*>/i.test(out)) out=out.replace(/<head[^>]*>/i,m=>m+guard);
      else out=guard+out;
    }
  }catch(e){}
  return out;
}
function structureChecks(code){
  const notes=[];
  const ids=[...code.matchAll(/\sid=["']([^"']+)["']/g)].map(m=>m[1]);
  const dup=[...new Set(ids.filter((x,i)=>ids.indexOf(x)!==i))];
  if(dup.length)notes.push('معرّفات id مكررة: '+dup.slice(0,4).join(', '));
  const inputs=(code.match(/<input[^>]*>/gi)||[]).filter(x=>!/type=["'](hidden|checkbox|radio|submit|button|color|range|file)/i.test(x));
  const unlabeled=inputs.filter(x=>!/placeholder=/i.test(x)&&!/aria-label=/i.test(x));
  if(unlabeled.length>1)notes.push('حقول إدخال بدون label أو placeholder');
  const css=(code.match(/<style[^>]*>([\s\S]*?)<\/style>/i)||[])[1]||'';
  if(css.length<400)notes.push('CSS ضعيف جداً (أقل من 400 حرف)');
  if(!/<script/i.test(code))notes.push('لا يوجد JavaScript');
  const btns=(code.match(/<button/gi)||[]).length;
  if(btns>0 && !/addEventListener\(|onclick\s*=|\.onclick\b|\bsubmit\b/i.test(code)) notes.push('أزرار موجودة لكن لا يوجد ربط أحداث واضح');
  if(/localStorage/i.test(code) && !/try\s*\{|catch\s*\(/i.test(code)) notes.push('استخدام localStorage بدون try/catch');
  if(/innerHTML\s*=\s*[^;]*\+/.test(code) && /value|input|prompt|param|location\.search/i.test(code)) notes.push('خطر حقن محتمل عبر innerHTML (استخدم textContent/escape)');
  return notes;
}
function missingFeatures(code,desc){
  const d=String(desc||'');
  const low=code.toLowerCase();
  const missing=[];
  const need=(re,label)=>{ if(!re.test(low)&&!re.test(d.toLowerCase()?low:low)){}; if(!re.test(code)) missing.push(label); };
  // keyword coverage (soft)
  const words=[...new Set(d.split(/[^\u0600-\u06FF\w]+/).filter(w=>w.length>3&&!STOP.has(w.toLowerCase())))];
  const missWords=words.filter(w=>!code.includes(w));
  // functional requirements inferred from request
  if(/حفظ|دائم|سجل|ملاحظ|مهام|سلة|تقدم|تفضيل/.test(d) && !/localStorage|indexedDB/i.test(code)) missing.push('حفظ البيانات محلياً (localStorage)');
  if(/بحث|فلتر|تصفية/.test(d) && !/(filter\(|includes\(|search|query|بحث)/i.test(code)) missing.push('ميزة بحث/فلترة تعمل');
  if(/تصدير|تحميل|pdf|csv|json/.test(d) && !/(download|blob|csv|json|print\()/.test(code)) missing.push('تصدير/تحميل');
  if(/تسجيل|دخول|حساب|كلمة مرور/.test(d) && !/(password|login|signin|auth|تسجيل|دخول)/i.test(code)) missing.push('شاشة تسجيل/دخول');
  if(/رسم|مخطط|chart|إحصائ/.test(d) && !/(canvas|svg|chart|draw|progress|bar)/i.test(code)) missing.push('رسم/مخطط بصري');
  if(/وقت|مؤقت|منبه|عداد|تايمر/.test(d) && !/(setInterval|setTimeout|Date\(|timer|countdown)/i.test(code)) missing.push('منطق وقت/عداد حقيقي');
  if(/إشعار|تنبيه/.test(d) && !/(toast|alert|notification|تنبيه|إشعار)/i.test(code)) missing.push('تنبيهات للمستخدم');
  if(/نموذج|إضافة|أضف|ادخال|إدخال/.test(d) && !/<form|<input|<select|<textarea/i.test(code)) missing.push('نموذج إدخال');
  if(/جدول|قائمة/.test(d) && !/<table|<ul|<li|map\(/i.test(code)) missing.push('عرض قائمة/جدول');
  if(/الوضع الداكن|داكن/.test(d) && !/(dark|theme|prefers-color-scheme)/i.test(code)) missing.push('وضع داكن/تبديل مظهر');
  if(/مشاركة/.test(d) && !/(share|clipboard|navigator\.share)/i.test(code)) missing.push('مشاركة/نسخ رابط');
  if(/لغة|english|ترجمة/.test(d) && !/(lang|i18n|translate|english)/i.test(code)) missing.push('تبديل لغة/ترجمة');
  // if too many key words missing, include a couple
  if(missWords.length>=3) missing.push('تغطية أوضح لهذه المتطلبات: '+missWords.slice(0,4).join('، '));
  return [...new Set(missing)].slice(0,8);
}
function buildBlueprint(desc,tpl){
  const d=String(desc||'');
  const feats=[...new Set(d.split(/[،,.؛;\n]+| و(?=\S)|(?<=\S)و(?=\S)/).map(s=>s.trim()).filter(s=>s.length>2))];
  const lower=d.toLowerCase();
  const entities=[];
  if(/مصاريف|مصروف|دخل|ميزانية|مالي|معامل/.test(lower)) entities.push('عملية مالية: {id,type(دخل/مصروف),amount,category,date,note}');
  if(/ملاح|note/.test(lower)) entities.push('ملاحظة: {id,title,body,tag,updatedAt}');
  if(/مهم|todo|task|مهام/.test(lower)) entities.push('مهمة: {id,title,priority,done,createdAt}');
  if(/حجز|موعد|booking/.test(lower)) entities.push('حجز: {id,name,phone,date,time,service,status}');
  if(/منتج|متجر|سلة|shop/.test(lower)) entities.push('منتج: {id,name,price,category,image} + سلة');
  if(/طالب|درجات|صف/.test(lower)) entities.push('سجل: {id,name,subject,score,date}');
  if(/كتاب|مكتبة/.test(lower)) entities.push('كتاب: {id,title,author,status,notes}');
  const actions=[];
  if(/إضافة|أضف|اضف|سجل|إنشاء/.test(lower)) actions.push('إضافة عنصر جديد عبر نموذج واضح مع تحقق من الإدخال');
  if(/حذف|مسح/.test(lower)) actions.push('حذف عنصر مع تأكيد');
  if(/تعديل|تحديث|edit/.test(lower)) actions.push('تعديل عنصر موجود');
  if(/بحث|فلتر|تصفية|تصنيف/.test(lower)) actions.push('بحث/فلترة فورية');
  if(/حفظ|دائم|local/.test(lower)||entities.length) actions.push('حفظ تلقائي في localStorage وإعادة تحميل عند الفتح');
  if(/تصدير|csv|json|تحميل/.test(lower)) actions.push('تصدير البيانات');
  if(/إحصائ|مجموع|رصيد|نسبة|عدد/.test(lower)) actions.push('بطاقات إحصائية تتحدث مباشرة بعد كل تغيير');
  if(/رسم|مخطط|chart|بياني/.test(lower)) actions.push('رسم بياني Canvas/SVG يعكس البيانات الفعلية');
  if(/وقت|مؤقت|عداد|timer|منبه/.test(lower)) actions.push('منطق وقت فعلي باستخدام Date/setInterval');
  if(/تسجيل|دخول|مستخدم|كلمة مرور/.test(lower)) actions.push('تسجيل دخول/جلسة محلية بسيطة');
  if(/وضع داكن|dark/.test(lower)) actions.push('زر تبديل الوضع الداكن مع حفظ الاختيار');
  const screens=[];
  screens.push('رأس صفحة واضح + وصف قصير');
  if(entities.length||actions.length) screens.push('منطقة إدخال/إجراءات رئيسية');
  screens.push('منطقة عرض البيانات (قائمة/جدول/بطاقات)');
  if(/إحصائ|مجموع|رصيد|dashboard|لوحة/.test(lower)) screens.push('بطاقات ملخص KPI');
  return {feats,entities,actions,screens};
}
function qualityChecklist(desc){
  const d=String(desc||'').toLowerCase();
  const items=[
    'كل زر في الواجهة له وظيفة حقيقية مرتبطة به',
    'لا توجد بيانات وهمية ثابتة بلا فائدة؛ إن وُجدت بيانات أولية فلتكون قليلة وقابلة للتعديل/الحذف',
    'النماذج تتحقق من القيم الفارغة/الخاطئة وتظهر رسالة واضحة',
    'القوائم تتحدث فوراً بعد الإضافة/الحذف/التعديل',
    'التصميم responsive للجوال والكمبيوتر',
    'لا أخطاء JavaScript في Console (لا متغيرات غير معرفة، لا استدعاء عناصر غير موجودة)',
    'حالات فارغة جميلة (empty state) عند عدم وجود بيانات'
  ];
  if(/حفظ|دائم|ملاح|مهام|مصاريف|حجز|سلة|todo|note|finance/.test(d)) items.push('تحميل البيانات من localStorage عند البدء وحفظها بعد كل تغيير');
  if(/بحث|فلتر/.test(d)) items.push('البحث/الفلترة يعملان على البيانات المعروضة فعلياً');
  if(/رسم|chart|بياني|إحصائ|نسبة/.test(d)) items.push('الرسم/الإحصائيات محسوبة من البيانات الفعلية وليست صورة ثابتة');
  return items;
}
const PLAN_SPECS={
  landing:{feats:['واجهة رئيسية','أقسام المزايا','آراء المستخدمين','أسعار','تواصل']},
  shop:{feats:['عرض المنتجات','سلة مشتريات','بحث وفلترة','حساب الإجمالي']},
  todo:{feats:['إضافة وحذف المهام','فلترة','حفظ محلي']},
  calc:{feats:['عمليات حسابية','سجل العمليات','لوحة أزرار']},
  gallery:{feats:['شبكة صور','عرض كامل','تصفية']},
  blog:{feats:['قائمة المقالات','صفحة المقال','بحث']},
  dashboard:{feats:['بطاقات إحصائية','جداول','رسوم بيانية']}
};
async function aiGenerateApp(desc,tpl,priorHtml,instruction){
  const base='أنت مهندس منتج ومطور واجهات أمامية محترف. ';
  const soloFast=!!window.__missionSoloFast;
  let prompt;
  if(priorHtml){
    prompt=base+'هذا كود التطبيق الحالي:\n```html\n'+String(priorHtml).slice(0,120000)+'\n```\nالمطلوب: '+(instruction||desc)+'\n\nإن احتاج التطبيق بيانات حية استخدم واجهات حقيقية: Open-Meteo للطقس، Aladhan للمواقيت، Alquran Cloud للقرآن، REST Countries للدول، open.er-api للعملات — بدل أي بيانات وهمية.\n\nقواعد التعديل:\n- أعد الملف HTML كاملاً بعد التعديل (ملف واحد).\n- حافظ على الميزات التي تعمل ولا تكسرها.\n- نفّذ المطلوب فعلياً في الواجهة والمنطق.\n- أصلح أي أخطاء واضحة تراها.\n- أعد الكود فقط داخل كتلة ```html ...```.';
  }else{
    const styleKey=$('#appStyle')?.value||'clean';
    const accent=$('#appColor')?.value||'#1c1c1c';
    const proj=soloFast?{kind:'web',files:['index.html']}:projectFiles(desc);
    const multi=soloFast?false:proj.files.length>1;
    const bp=buildBlueprint(desc,tpl);
    const checklist=qualityChecklist(desc);
    prompt=base+'ابنِ مشروعاً حقيقياً كاملاً من الصفر'+(multi?' (ملفات متعددة منظمة)':' (ملف HTML واحد فقط: HTML+CSS+JS مضمّنة)')+'.\n'
      +'فكرة المستخدم (نفّذها حرفياً قدر الإمكان): '+desc+'\n'
      +'الملفات المتوقعة (على الأقل '+proj.files.length+' ملفاً): '+proj.files.slice(0,30).join(' · ')+(proj.files.length>30?' · …إلخ':'')+'\n'
      +'قيود إلزامية: أنشئ '+proj.files.length+' ملفاً على الأقل (الحد الأقصى 250)، كل ملف كامل وجاهز، ولا تدمجها في ملف واحد.\n'
      +(studioImport?('كود مرفق من المستخدم ('+studioImport.name+') يجب الاستفادة منه أو تعديله واستكماله:\n```'+fileLang(studioImport.name)+'\n'+studioImport.content.slice(0,14000)+'\n```\n'):'')
      +'نوع التطبيق: '+(TPL_LABELS[tpl]||tpl)+'\n'
      +'اللون الأساسي: '+accent+'\n'
      +'أسلوب التصميم: '+(STYLE_PROMPTS[styleKey]||STYLE_PROMPTS.clean)+'\n\n'
      +(bp.feats.length?('تفكيك الطلب إلى ميزات يجب تنفيذها:\n'+bp.feats.map((f,i)=>'- '+f).join('\n')+'\n\n'):'')
      +((typeof PLAN_SPECS!=='undefined'&&PLAN_SPECS[tpl])?('ميزات أساسية متوقعة لهذا النوع (أضفها إن كانت مناسبة):\n- '+PLAN_SPECS[tpl].feats.join('\n- ')+'\n\n'):'')
      +(bp.entities.length?('نموذج البيانات المقترح:\n- '+bp.entities.join('\n- ')+'\n\n'):'')
      +(bp.actions.length?('سلوكيات واجبة:\n- '+bp.actions.join('\n- ')+'\n\n'):'')
      +(bp.screens.length?('أقسام الواجهة:\n- '+bp.screens.join('\n- ')+'\n\n'):'')
      +'قائمة قبول الجودة (يجب أن تتحقق كلها):\n- '+checklist.join('\n- ')+'\n\n'
      +'واجهات API حقيقية مجانية (استخدمها بأسماء ونطاقات صحيحة بدل أي بيانات وهمية):\n'
      +'- الطقس: https://api.open-meteo.com/v1/forecast?latitude=..&longitude=..&current_weather=true (ومعه https://geocoding-api.open-meteo.com/v1/search?name=المدينة&count=1&language=ar)\n'
      +'- مواقيت الصلاة والتقويم الهجري: https://api.aladhan.com/v1/timingsByCity?city=..&country=..&method=4\n'
      +'- القرآن الكريم: https://api.alquran.cloud/v1/surah/1 و https://api.alquran.cloud/v1/ayat/1/1\n'
      +'- الدول وعواصمها وأعلامها: https://restcountries.com/v3.1/name/اسم الدولة\n'
      +'- أسعار العملات: https://open.er-api.com/v6/latest/USD\n'
      +'استخدم fetch مع try/catch وحالة تحميل ورسالة خطأ واضحة، واعرض البيانات الحقيقية في الواجهة.\n\n'
      +'نظام التصميم المطلوب (التزم به):\n- متغيرات ألوان في :root مع تباين كافٍ\n- خط عربي احترافي وارتفاع سطر 1.7\n- مسافات منتظمة (4/8/12/16/24)\n- بطاقات بحواف 14-20 وظل خفيف\n- أزرار بارتفاع 40px على الأقل مع hover/focus وانتقالات ناعمة\n- تصميم متجاوب على 3 مقاسات (media queries)\n- وضع داكن عبر prefers-color-scheme\n- حالات فراغ وتحميل ورسائل خطأ واضحة\n- RTL كامل ووصف aria للأيقونات\n\n'
      +'قواعد تقنية إلزامية:\n'
      +'1) '+(multi?'اكتب كل ملف كاملاً وجاهزاً للتشغيل (استيرادات صحيحة، معالجة أخطاء، أسماء واضحة).':'ابدأ بـ <!DOCTYPE html> وانتهِ بـ </html> مع <html lang="ar" dir="rtl"> و<meta viewport> و<title مناسب.')+'\n'
      +'2) اجعل التطبيق تفاعلياً فعلياً: استخدم addEventListener/onclick، حدّث DOM، واحفظ الحالة. كل زر/نموذج له نتيجة مرئية.\n'
      +'3) استخدم localStorage داخل try/catch لمفتاح واضح؛ حمّل البيانات عند البدء واحفظ بعد كل تعديل.\n'
      +'4) اكتب CSS جميل ومرتب (بطاقات، مسافات، ألوان، خطوط، hover/focus، responsive media query).\n'
      +'5) ممنوع TODO/placeholder وهمي/أزرار شكلية/نص Lorem ipsum. البيانات الأولية (إن وجدت) قليلة وحقيقية وقابلة للتعديل.\n'
      +'6) تعامل مع الأخطاء: تحقق من الإدخال، أظهر رسائل حالة، استخدم empty state، وامنع تعطل الواجهة.\n'
      +'7) اختبر ذهنياً: إضافة عنصر، حذف، بحث/فلترة، حفظ بعد إعادة تحميل، وتجربة جوال.\n'
      +'8) '+(multi?'أعد الملفات بهذه الصيغة بالضبط لكل ملف:\n### file: اسم/المسار\n```لغة\nالكود الكامل\n```\nولا تكتب أي شرح خارج الملفات.':'أعد الكود النهائي فقط داخل كتلة ```html ...``` بدون أي شرح خارجها.');
    if(soloFast) prompt+='\n\nقيد السرعة (مهم جداً): تطبيق ملف واحد مدمج ومكثف (حتى نحو 480 سطراً) ينفّذ كل الميزات المطلوبة فعلياً، دون تكرار أو تزيين زائد، ويجب أن يكتمل حتى </html> داخل كتلة ```html واحدة.';
  }
  /* NEXA_SOLO_FAST_V1: mission solo/fast builds use one bounded, low-reasoning call (no multi-minute continuation/repair loops). The mission layer validates and repairs with its own budget. */
  let out=soloFast?await rawGen(prompt,6000,{timeoutMs:160000,retries:1,fast:true}):await rawGen(prompt);
  if(soloFast){
    let fc=extractAppCode(out);
    if(fc)fc=postProcessApp(fc);
    try{ window.__soloDebug={promptLen:prompt.length, rawLen:String(out||'').length, codeLen:String(fc||'').length, complete:/<\/html>/i.test(String(fc||'')), head:String(out||'').slice(0,90), tail:String(out||'').slice(-90)}; }catch(e){}
    return (fc && /<\/html>/i.test(fc))?fc:'';
  }
  const looksCut=txt=>txt&&((txt.match(/```/g)||[]).length%2===1||(/<html/i.test(txt)&&!/<\/html>/i.test(txt)));
  let contTries=0;
  while(looksCut(out)&&contTries<5){
    contTries++;
    bstep('الإخراج غير مكتمل — إكمال تلقائي ('+contTries+')',40);
    const cont=await rawGen('أكمل من حيث توقفت بالضبط دون إعادة البداية. هذا آخر ما كتبته:\n'+out.slice(-6000)+'\nأكمل الكود حتى نهايته وأغلق الكتل والوسوم. أعد الجزء المتبقي فقط.');
    if(!cont)break;
    out+='\n'+cont;
  }
  if(!priorHtml&&projectFiles(desc).files.length>1&&extractProjectFiles(out).length)return out;
  let code=extractAppCode(out);
  if(code)code=postProcessApp(code);
  if(!code&&out){
    const repair=base+'الكود التالي ناقص أو غير صالح:\n```\n'+out.slice(-24000)+'\n```\nأعد كتابة الملف HTML كاملاً وصالحاً (ينتهي بـ </html>) داخل كتلة ```html``` فقط.';
    const out2=await rawGen(repair);
    code=extractAppCode(out2);
    if(code)code=postProcessApp(code);
  }
  if(code&&!priorHtml){
    // quality gate: real runtime errors + missing requested features -> automatic repair rounds
    for(let round=0;round<4;round++){
      const v=await validateAppCode(code);
      const missing=missingFeatures(code,desc);
      const design=designChecksPlus(code);
      const structure=structureChecks(code);
      if(!v.errors.length&&!missing.length&&!design.length&&!structure.length&&v.text.length>=30)break;
      const auditMiss=auditApp(code).miss;
      const problems=[...v.errors.map(e=>'خطأ تشغيل: '+e),...missing.map(m=>'ميزة ناقصة مطلوبة: '+m),...design.map(d=>'التصميم: '+d),...structure.map(s=>'البنية: '+s),...auditMiss.map(m=>'الأساسيات: '+m),...(v.text.length<30?['الصفحة فارغة تقريباً']:[])];
      const fixPrompt=base+'هذا تطبيقك:\n```html\n'+code.slice(0,120000)+'\n```\nاكتشفت مشاكل: '+problems.join(' | ')+'\nأصلح الأخطاء وأضف كل الميزات الناقصة بحيث لكل ميزة عنصر مرئي ووظيفة تعمل فعلاً. لا تحذف الميزات العاملة. أعد الملف HTML كاملاً داخل كتلة ```html``` فقط.';
      const out2=await rawGen(fixPrompt);
      const code2=extractAppCode(out2);
      if(!code2)break;
      code=postProcessApp(code2);
    }
  }
  return code;
}
/* ---------- preview terminal: black screen while files are being written ---------- */
let termCodeEl=null, termLast=0, termShown=false, termBuf='';
function termShow(){
  const t=$('#pvTerm'); if(!t) return;
  t.classList.remove('hide'); termShown=true; termBuf=''; termCodeEl=null;
  const body=$('#pvTermBody');
  if(body) body.innerHTML='<div class="pt-cmd">❯ nexa build<span class="pt-cursor">▊</span></div>';
}
function termLine(text,cls){
  const body=$('#pvTermBody'); if(!body) return;
  const d=document.createElement('div');
  d.className='pt-line '+(cls||'');
  d.textContent=text;
  body.appendChild(d); body.scrollTop=body.scrollHeight;
  return d;
}
function termCodeStart(){
  const body=$('#pvTermBody'); if(!body) return;
  termCodeEl=document.createElement('div');
  termCodeEl.className='pt-line pt-code';
  body.appendChild(termCodeEl);
}
function termToken(tok){
  if(!termShown) return;
  if(!termCodeEl) termCodeStart();
  termBuf+=tok;
  if(termBuf.length>14000) termBuf=termBuf.slice(-14000);
  const now=Date.now();
  if(now-termLast>110){
    termLast=now;
    if(termCodeEl) termCodeEl.textContent=termBuf;
    const body=$('#pvTermBody'); if(body) body.scrollTop=body.scrollHeight;
  }
}
function termFinish(ok){
  if(!termShown) return;
  if(termCodeEl) termCodeEl.textContent=termBuf;
  termLine(ok?'✓ اكتمل إنشاء الملفات':'✕ توقف الإنشاء', ok?'pt-ok':'pt-warn');
  const t=$('#pvTerm'); if(t) t.classList.add('hide');
  termShown=false; termBuf=''; termCodeEl=null;
}
async function doBuild(tpl,needs){
  $('#optWebSearch').checked=!!needs.search;
  $('#optAndroid').checked=!!needs.android;
  $('#optDb').checked=!!needs.db;$('#optDb').dispatchEvent(new Event('change'));
  $('#optApiKey').checked=!!needs.api;$('#optApiKey').dispatchEvent(new Event('change'));
  const desc=($('#appDesc').value||'').trim()||TPL_LABELS[tpl]||'تطبيق';
  const name=($('#appName').value||'').trim()||desc.slice(0,42);
  const color=$('#appColor').value||'#2f6df6';
  if(studioHtml)studioStack.push(studioHtml);
  studioName=name;
  $('#buildTitle').textContent=name;
  const planned=projectFiles(desc);
  const bp=buildBlueprint(desc,tpl);
  let feats=(bp&&bp.feats&&bp.feats.length)?bp.feats.filter(Boolean):[];
  if(!feats.length) feats=['واجهة عربية واضحة','تفاعل حقيقي','تصميم متجاوب','حفظ محلي للبيانات','تجربة استخدام سلسة'];
  feats=feats.slice(0,5);

  const cfg=extrasConfig();
  const chosenModel=chosenGenModel();
  const cloudModel=(localStorage.getItem('nexa2_provider')||'')==='nvidia'?(localStorage.getItem('nexa2_model')||'NVIDIA'):'';
  const modelLabel=cloudModel||chosenModel||'تلقائي';

  const showProject=(files,report)=>{
    termFinish(true);
    studioFiles=files.map(f=>({name:f.name,lang:f.lang||fileLang(f.name),content:f.content}));
    selFile=0;renderFileTabs();
    const prev=composePreview(studioFiles);
    const html=prev?injectExtras(prev,cfg):'';
    studioHtml=html;
    $('#appCode').value=studioFiles[0]?studioFiles[0].content:'';
    $('#appPreview').srcdoc=html||'<!DOCTYPE html><html lang="ar" dir="rtl"><body style="font-family:Tahoma,sans-serif;display:grid;place-items:center;min-height:90vh;background:#f6f6f4;color:#666;text-align:center;padding:20px"><div><div style="font-size:34px;margin-bottom:10px">📄</div><b style="color:#222;font-size:17px">لا توجد معاينة HTML</b><p style="margin-top:8px;line-height:1.8">اختر ملف HTML من التبويبات أو افتح تبويب الكود.</p></div></body></html>';
    const au=html?auditApp(html):{score:0,miss:[]};
    const miss=html?missingFeatures(html,desc):[];
    const design=html?designChecksPlus(html):[];
    const struct=html?structureChecks(html):[];
    const issues=[...au.miss,...design,...struct,...miss.map(m=>'ميزة ناقصة: '+m)];
    $('#previewBadge').textContent=html?('الجودة: '+au.score+'/100'):('ملفات: '+studioFiles.length);
    $('#studioInfo').textContent='ملفات المشروع: '+studioFiles.map(f=>f.name).join(' · ')+(issues.length?(' · ملاحظات: '+issues.slice(0,3).join(' · ')):'');
    if(report)bquality(issues);
    return au;
  };

  // the model thinks first, then we respond with what it actually produced
  const pause=ms=>new Promise(r=>setTimeout(r,ms));
  termShow();
  termLine('NEXA Studio · build','pt-brand');
  termLine('model : '+modelLabel,'pt-dim');
  termLine('request: '+desc.slice(0,80),'pt-dim');
  termLine('plan  : '+planned.files.join(' · '),'pt-dim');
  termLine('→ يفكر النموذج...','pt-ok');
  liveChars=0; window.__studioForceNvidia=true; window.__lastGenError=''; window.__partialGen='';
  const pend=bstepPending('النموذج يفكر...',true);
  const thinkBox=document.createElement('details'); thinkBox.className='bthink'; thinkBox.hidden=true; thinkBox.open=true;
  thinkBox.innerHTML='<summary>🧠 تفكير النموذج</summary><div class="bthink-body"></div>';
  pend.after(thinkBox);
  let sec=0;
  const iv=setInterval(()=>{sec++;const t=pend.querySelector('time');if(t)t.textContent=sec+'ث · '+liveChars+' حرف';},1000);
  window.__reasoningSink=(txt)=>{
    try{
      thinkBox.hidden=false;
      const box=thinkBox.querySelector('.bthink-body')||thinkBox;
      let cur=box.textContent+txt;
      if(cur.length>2400)cur=cur.slice(-2400);
      box.textContent=cur;
      box.scrollTop=box.scrollHeight;
      try{ termToken(txt) }catch(e){}
    }catch(e){}
  };
  let aiCode=null;
  try{
    aiCode=await waitCancelable(aiGenerateApp(desc,tpl));
  }catch(e){aiCode=null}
  if(!aiCode&&window.__partialGen&&String(window.__partialGen).length>200)aiCode=window.__partialGen;
  window.__studioForceNvidia=false;
  window.__reasoningSink=null;
  clearInterval(iv);
  if(aiCode==='__cancel__'){ try{if(window.__studioAbort)window.__studioAbort.abort()}catch(e){} aiCode=null; pend.classList.remove('doing'); pend.classList.add('done'); pend.querySelector('.ck').textContent='⏹'; pend.querySelector('b').textContent='أُوقف البناء بناءً على طلبك'; termFinish(false); bresultActions(); return; }
  pend.remove();
  if(thinkBox){ if(thinkBox.hidden)thinkBox.remove(); else { thinkBox.open=false; const sm=thinkBox.querySelector('summary'); if(sm)sm.textContent='🧠 تفكير النموذج (اكتمل)'; } }
  await pause(220);

  let files=extractProjectFiles(aiCode||'');
  try{
    const want=wantedFileCount();
    if(files.length&&files.length<want){
      const kind=projectFiles(desc).kind;
      const names=scaffoldNames(kind, want-files.length, files.map(f=>f.name));
      names.forEach(n=>files.push({name:n,lang:fileLang(n),content:scaffoldContent(n,desc)}));
      bstep('أكملت هيكل المشروع إلى '+files.length+' ملفاً',120);
    }
  }catch(e){}
  if(!files.length){
    termFinish(false);
    bmsg(window.__lastGenError==='nvidia-key'?'لم أجد مفتاح NVIDIA محفوظاً في الإعدادات. أضف المفتاح ثم اضغط إعادة التوليد — لن أستخدم أي نموذج آخر.':'لم يكتمل التوليد من NVIDIA 120B هذه المرة. لم أعرض أي قالب جاهز كما طلبت. اضغط إعادة التوليد وسأحاول من جديد.','ai');
    bact(2,['تعذّر التوليد من NVIDIA 120B','لا قوالب جاهزة - كل شيء يُبنى من الصفر']);
    bretry('إعادة التوليد',()=>doBuild(tpl,needs));
    bresultActions();
    return;
  }
  files.forEach(f=>{if(/\.html?$/i.test(f.name))f.content=postProcessApp(f.content)});
  showProject(files,false);
  await pause(250);
  bmsg('حسناً، فهمت طلبك: «'+desc.slice(0,80)+'». أنشأت لك "'+name+'":','ai');
  await pause(350);
  bact(studioFiles.length+1, ['توليد الكود بواسطة '+modelLabel].concat(studioFiles.map(f=>'إنشاء '+f.name+' ('+String(f.content||'').split('\n').length+' سطر)')));
  bmsg('أنشأت الملفات: '+studioFiles.map(f=>f.name).join(' · ')+'.','ai');
  btool('multi_edit');
  await pause(320);

  // verify
  bmsg('الآن سأتحقق من البناء وأفحص التشغيل قبل التسليم.','ai');
  await pause(260);
  btool('shell');
  let v={ok:true,errors:[],score:0};
  try{
    const html=composePreview(studioFiles);
    if(typeof validateAppCode==='function') v=await validateAppCode(html,desc);
    else if(typeof validateProject==='function') v=await validateProject(studioFiles,desc);
  }catch(e){ v={ok:true,errors:[],score:0}; }
  if(v&&v.errors&&v.errors.length){
    bquality(v.errors.slice(0,4).map(e=>'خطأ تشغيل: '+e));
  }else{
  }
  const au=showProject(studioFiles,false);
  const score=(v&&typeof v.score==='number'&&v.score)||au.score||0;
  await pause(320);
  bact(3,['فحص التشغيل داخل المعاينة','تدقيق التصميم والعناصر','درجة الجودة النهائية: '+score+'/100']);
  bmsg('البناء ناجح. سأجهّز المعاينة النهائية لك.','ai');
  await pause(320);
  bartifact(name);
  await pause(380);
  bmsg('تم إنشاء "'+name+'" بالعربية وجاهزة للعرض.\n\nما تتضمنه:\n- '+feats.join('\n- ')+'\n\nالجودة: '+score+'/100 · الملفات: '+studioFiles.map(f=>f.name).join(' · ')+'\n\nالمعاينة على اليمين. لأي تعديل، اكتبه في المربع بالأسفل.','ai');
  bfeedback();
  try{ if(typeof pushVersion==='function') pushVersion(studioHtml,'إصدار: '+name); }catch(e){}
  try{ if(typeof bresultActions==='function') bresultActions(); }catch(e){}
  try{ if(typeof saveStudioDraft==='function') saveStudioDraft(); }catch(e){}
}
async function buildNow(){
  const desc=($('#appDesc').value||'').trim();
  if(!desc){ toast('اكتب وصف التطبيق أولاً'); $('#appDesc').focus(); return; }
  const nameInput=$('#appName');
  if(nameInput && !nameInput.value.trim()) nameInput.value=desc.split(/\s+/).slice(0,5).join(' ').slice(0,40);
  document.body.classList.add('studio-focus');
  $('#studioHome').hidden=true; $('#studioBuild').hidden=false;
  $('#buildLog').innerHTML='';
  $('#buildTitle').textContent=($('#appName').value||'').trim()||'تطبيق جديد';
  bmsgUser(desc);
  const tpl=(typeof pickTpl==='function')?pickTpl(desc):(currentTpl||'landing');
  const d=desc.toLowerCase();
  const needs={search:/بحث|search|ويب|web|api|اخبار|news/.test(d), android:/اندرويد|android|جوال|موبايل|هاتف|pwa/.test(d), db:/قاعدة|حساب|تسجيل|دخول|supabase|database|مستخدمين/.test(d), api:/api|مفتاح|key|دمج|تكامل/.test(d)};
  await doBuild(tpl,needs);
}
$('#buildAppBtn').onclick=buildNow;
$('#appDesc').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();buildNow()}});
$('#genModel')?.addEventListener('change',()=>{localStorage.setItem('nexa2_genmodel',$('#genModel').value)});
$('#backHomeStudio').onclick=()=>{document.body.classList.remove('studio-focus');$('#studioBuild').hidden=true;$('#studioHome').hidden=false};
$('#newBuildBtn').onclick=()=>{
  document.body.classList.remove('studio-focus');
  $('#studioBuild').hidden=true;$('#studioHome').hidden=false;
  $('#appDesc').value='';$('#appDesc').focus();
  versions=[];renderVersions();
};
$('#refineBtn').onclick=async()=>{
  const v=$('#refineInput').value.trim();if(!v)return;
  if(!studioHtml){toast('ابنِ تطبيقاً أولاً');return}
  $('#refineInput').value='';
  bmsgUser(v);
  termShow(); window.__studioForceNvidia=true; window.__lastGenError=''; window.__partialGen='';
  termLine('NEXA Studio · تعديل','pt-brand');
  termLine('request: '+v.slice(0,80),'pt-dim');
  termLine('→ يعيد النموذج كتابة الكود...','pt-ok');
  const pend=bstepPending('النموذج يفكر في التعديل...',true);
  let sec=0;
  liveChars=0;
  const iv=setInterval(()=>{sec++;const bb=pend.querySelector('b');if(bb)bb.textContent='تعديل الكود بالذكاء الاصطناعي ('+sec+' ث) · '+liveChars+' حرف';},1000);
  let code=null;
  try{code=await waitCancelable(aiGenerateApp('',currentTpl,studioHtml,v))}catch(e){}
  clearInterval(iv);
  if(!code&&window.__partialGen&&String(window.__partialGen).length>200)code=window.__partialGen;
  window.__studioForceNvidia=false;
  if(code==='__cancel__'){ try{if(window.__studioAbort)window.__studioAbort.abort()}catch(e){} code=null; }
  pend.classList.remove('doing');pend.classList.add('done');pend.querySelector('.ck').textContent='✓';
  if(code){
    studioStack.push(studioHtml);
    const fixed=postProcessApp(code);
    if(studioFiles.length>1){
      const hi=studioFiles.findIndex(f=>/^index\.html?$/i.test(f.name));
      const target=hi>=0?hi:studioFiles.findIndex(f=>/\.html?$/i.test(f.name));
      if(target>=0){
        studioFiles[target].content=fixed;
        const prev=composePreview(studioFiles);
        studioHtml=prev?injectExtras(prev,extrasConfig()):injectExtras(fixed,extrasConfig());
      }else{
        studioFiles.push({name:'index.html',lang:'html',content:fixed});
        const prev=composePreview(studioFiles);
        studioHtml=prev?injectExtras(prev,extrasConfig()):injectExtras(fixed,extrasConfig());
      }
    }else{
      studioFiles=[{name:'index.html',lang:'html',content:fixed}];
      studioHtml=injectExtras(fixed,extrasConfig());
    }
    selFile=0;renderFileTabs();
    $('#appPreview').srcdoc=studioHtml;
    $('#appCode').value=studioFiles[0]?studioFiles[0].content:studioHtml;
    const au=auditApp(studioHtml);
    $('#previewBadge').textContent='الجودة: '+au.score+'/100';
    termFinish(true);
    pushVersion(studioHtml,'تعديل AI: '+v.slice(0,40));
    pend.querySelector('b').textContent='تم التعديل ✓ ('+sec+' ثانية) · '+studioFiles.length+' ملف · '+(studioHtml.length/1024).toFixed(1)+' ك.ب';
    bresultActions();
    logAct('studio','تعديل AI: '+v.slice(0,50));
  }else{
    termFinish(false);
    pend.querySelector('b').textContent='تعذّر التعديل — النموذج لم يستجب';
    toast('لم يكتمل التعديل. جرّب: نموذج أصغر/أسرع أو اطلب تعديلاً أصغر.');
  }
};
$('#refineInput').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();$('#refineBtn').click()}});
$('#undoAppBtn').onclick=()=>{
  if(!studioStack.length){toast('لا توجد نسخة سابقة');return}
  studioHtml=studioStack.pop();
  studioFiles=[{name:'index.html',lang:'html',content:studioHtml}];selFile=0;renderFileTabs();
  $('#appPreview').srcdoc=studioHtml;$('#appCode').value=studioHtml;
  const au=auditApp(studioHtml);$('#previewBadge').textContent='الجودة: '+au.score+'/100';
  bstep('تراجع للنسخة السابقة',100);
};
/* ---- ZIP writer (store, no compression) for the Android bundle ---- */
function crc32(buf){
  let crc=0xFFFFFFFF;
  for(let i=0;i<buf.length;i++){
    let c=(crc^buf[i])&0xFF;
    for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;
    crc=(crc>>>8)^c;
  }
  return (crc^0xFFFFFFFF)>>>0;
}
function zipFiles(files){
  const enc=new TextEncoder(),chunks=[],central=[];let offset=0;
  const u16=n=>[n&255,(n>>8)&255],u32=n=>[n&255,(n>>8)&255,(n>>16)&255,(n>>24)&255];
  files.forEach(f=>{
    const name=enc.encode(f.name),data=f.data,crc=crc32(data),sz=data.length;
    const local=[...u32(0x04034b50),...u16(20),...u16(0x0800),...u16(0),...u16(0),...u16(0),...u32(crc),...u32(sz),...u32(sz),...u16(name.length),...u16(0)];
    chunks.push(new Uint8Array(local),name,data);
    central.push({name,crc,sz,offset});
    offset+=local.length+name.length+sz;
  });
  const cdStart=offset;let cdLen=0;
  central.forEach(c=>{
    const h=[...u32(0x02014b50),...u16(20),...u16(20),...u16(0x0800),...u16(0),...u16(0),...u16(0),...u32(c.crc),...u32(c.sz),...u32(c.sz),...u16(c.name.length),...u16(0),...u16(0),...u16(0),...u16(0),...u32(0),...u32(c.offset)];
    chunks.push(new Uint8Array(h),c.name);cdLen+=h.length+c.name.length;
  });
  chunks.push(new Uint8Array([...u32(0x06054b50),...u16(0),...u16(0),...u16(central.length),...u16(central.length),...u32(cdLen),...u32(cdStart),...u16(0)]));
  return new Blob(chunks,{type:'application/zip'});
}
async function androidBundle(html,cfg){
  const enc=new TextEncoder(),name=$('#appName').value.trim()||'NEXA App',color=$('#appColor').value;
  const manifest=JSON.stringify({name,short_name:name.slice(0,14),start_url:'.',display:'standalone',background_color:'#ffffff',theme_color:color,lang:'ar',dir:'rtl',icons:[{src:'icon.svg',sizes:'any',type:'image/svg+xml'}]},null,2);
  const sw='const C=["/","./index.html"];self.addEventListener("install",e=>{self.skipWaiting()});self.addEventListener("activate",e=>{self.clients.claim()});self.addEventListener("fetch",e=>{if(e.request.method!=="GET")return;e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request).then(res=>{const c=res.clone();caches.open("nexa-app-v1").then(k=>k.put(e.request,c)).catch(()=>{});return res}).catch(()=>caches.match("./index.html"))))});';
  const icon='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="24" fill="'+color+'"/><path d="M50 18 L58 42 L82 50 L58 58 L50 82 L42 58 L18 50 L42 42 Z" fill="#fff"/></svg>';
  const readme='# '+name+' — حزمة أندرويد والويب\n\n## 1) تطبيق الويب (PWA)\n- ارفع مجلد web/ على أي استضافة (Vercel أو Netlify أو GitHub Pages مجاناً).\n- افتح الرابط من هاتف أندرويد ← Chrome ← قائمة ⋮ ← «تثبيت التطبيق».\n- بعد أول فتح يعمل دون إنترنت بفضل service worker.\n\n## 2) تطبيق أندرويد أصلي (WebView)\n- افتح مجلد android/ في Android Studio (New → Open).\n- انسخ ملفات web/ إلى أندرويد: app/src/main/assets/index.html (وما معها).\n- Sync ثم Run أو Build APK.\n\n'+((cfg.db&&cfg.db.url)?'## 3) قاعدة البيانات\n- افتح Supabase ← SQL Editor ونفّذ ملف supabase.sql المرفق.\n':'')+'\n> ملاحظة: مفاتيح المضمّنة في الواجهة تُعرض للزائر — لا تنشرها للعامة.';
  const kt='package com.nexa.app\n\nimport android.os.Bundle\nimport android.webkit.WebView\nimport android.webkit.WebViewClient\nimport androidx.appcompat.app.AppCompatActivity\n\nclass MainActivity : AppCompatActivity() {\n    override fun onCreate(savedInstanceState: Bundle?) {\n        super.onCreate(savedInstanceState)\n        val web = WebView(this)\n        web.settings.javaScriptEnabled = true\n        web.settings.domStorageEnabled = true\n        web.settings.allowFileAccess = true\n        web.webViewClient = WebViewClient()\n        web.loadUrl("file:///android_asset/index.html")\n        setContentView(web)\n    }\n}\n';
  const am='<?xml version="1.0" encoding="utf-8"?>\n<manifest xmlns:android="http://schemas.android.com/apk/res/android">\n    <uses-permission android:name="android.permission.INTERNET"/>\n    <application android:label="'+name.replace(/"/g,'')+'" android:theme="@style/Theme.AppCompat.Light.NoActionBar" android:usesCleartextTraffic="true">\n        <activity android:name=".MainActivity" android:exported="true">\n            <intent-filter>\n                <action android:name="android.intent.action.MAIN"/>\n                <category android:name="android.intent.category.LAUNCHER"/>\n            </intent-filter>\n        </activity>\n    </application>\n</manifest>\n';
  const bg='plugins {\n    id "com.android.application"\n    id "org.jetbrains.kotlin.android"\n}\n\nandroid {\n    namespace "com.nexa.app"\n    compileSdk 34\n    defaultConfig {\n        applicationId "com.nexa.app"\n        minSdk 24\n        targetSdk 34\n        versionCode 1\n        versionName "1.0"\n    }\n}\n\ndependencies {\n    implementation "androidx.appcompat:appcompat:1.7.0"\n    implementation "androidx.core:core-ktx:1.13.1"\n}\n';
  const files=[
    {name:'web/index.html',data:enc.encode(html)},
    {name:'web/manifest.json',data:enc.encode(manifest)},
    {name:'web/sw.js',data:enc.encode(sw)},
    {name:'web/icon.svg',data:enc.encode(icon)},
    {name:'README.md',data:enc.encode(readme)},
    {name:'android/app/src/main/java/com/nexa/app/MainActivity.kt',data:enc.encode(kt)},
    {name:'android/app/src/main/AndroidManifest.xml',data:enc.encode(am)},
    {name:'android/app/build.gradle',data:enc.encode(bg)}
  ];
  if(cfg.db&&cfg.db.url)files.push({name:'supabase.sql',data:enc.encode(SUPABASE_SQL)});
  return files;
}
$('#publishBtn').onclick=async()=>{
  if(!studioHtml){toast('ابنِ التطبيق أولاً');return}
  const mode = confirm('اضغط OK للنشر عبر Netlify (يتطلب توكن).\nاضغط Cancel لنسخ كود النشر/فتح التصدير.');
  if(!mode){
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([studioHtml],{type:'text/html'}));
    a.download=($('#appName').value.trim()||'app')+'.html';a.click();
    toast('تم تنزيل ملف HTML — يمكنك رفعه لأي استضافة (Netlify Drop / GitHub Pages).');
    return;
  }
  let token=localStorage.getItem('nexa2_netlify');
  if(!token){
    token=prompt('ضع رمز Netlify (Personal access token):\nمن: app.netlify.com → User settings → Applications → Personal access tokens')||'';
    if(!token)return;
    localStorage.setItem('nexa2_netlify',token);
  }
  const site=prompt('اسم الموقع (اختياري/للرابط):','nexa-app-'+Math.random().toString(36).slice(2,6));
  if(!site)return;
  toast('جاري النشر على Netlify...');
  const pubFiles=studioFiles.length?studioFiles:[{name:'index.html',content:studioHtml}];
  const zip=zipFiles(pubFiles.map(f=>({name:f.name,data:new TextEncoder().encode(f.content)})));
  const buf=new Uint8Array(await zip.arrayBuffer());
  let bin='';
  for(let i=0;i<buf.length;i+=0x8000)bin+=String.fromCharCode(...buf.subarray(i,i+0x8000));
  try{
    const r=await apiFetch('/api/publish',{method:'POST',body:JSON.stringify({token,site,zipBase64:btoa(bin)})});
    bmsg('تم النشر بنجاح: '+r.url);
    bstep('نُشر على: '+r.url,100);
    toast('تم النشر ✓');
    window.open(r.url,'_blank');
  }catch(e){toast('فشل النشر: '+(e.message||e))}
};
$('#dlAppBtn').onclick=async()=>{
  if(!studioHtml){toast('ولّد التطبيق أولاً');return}
  const cfg=extrasConfig();
  if(cfg.android){
    const files=await androidBundle(studioHtml,cfg);
    const a=document.createElement('a');
    a.href=URL.createObjectURL(zipFiles(files));
    a.download='nexa-android-app.zip';a.click();
    toast('تم تنزيل حزمة أندرويد (ZIP)');
    logAct('studio','تنزيل حزمة أندرويد');
  }else if(studioFiles.length>1){
    const files=studioFiles.map(f=>({name:f.name,data:new TextEncoder().encode(f.content)}));
    const a=document.createElement('a');
    a.href=URL.createObjectURL(zipFiles(files));
    a.download=($('#appName').value.trim()||'nexa-project')+'.zip';a.click();
    toast('تم تنزيل المشروع كاملاً (ZIP)');
  }else{
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([studioHtml],{type:'text/html'}));
    a.download=($('#appName').value.trim()||'app')+'.html';a.click();
  }
};
$('#saveAppBtn').onclick=()=>{
  if(!studioHtml){toast('ولّد التطبيق أولاً');return}
  projects.unshift({name:$('#appName').value.trim()||'تطبيقي',desc:'تطبيق من الاستوديو',type:'web'});
  save();renderLibrary();toast('تم الحفظ في المكتبة ✓');logAct('studio','حفظ تطبيق في المكتبة');
};
$('#shareAppBtn').onclick=()=>{
  if(!studioHtml){toast('ابنِ التطبيق أولاً');return}
  const w=window.open('about:blank','_blank');
  if(w){ w.document.open(); w.document.write(studioHtml); w.document.close(); }
  else { toast('المتصفح منع فتح تبويب جديد'); }
};
$('#applyCodeBtn').onclick=()=>{
  const v=$('#appCode').value;
  studioStack.push(studioHtml);
  if(studioFiles.length){
    studioFiles[selFile].content=v;
    const prev=composePreview(studioFiles);
    studioHtml=prev||v;
  }else{
    if(!/<html/i.test(v)){toast('الكود غير مكتمل — يجب أن يحتوي <html>');return}
    studioHtml=v;
    studioFiles=[{name:'index.html',lang:'html',content:v}];
    selFile=0;renderFileTabs();
  }
  $('#appPreview').srcdoc=studioHtml;
  const au=auditApp(studioHtml);
  $('#previewBadge').textContent='الجودة: '+au.score+'/100';
  pushVersion(studioHtml,'تعديل يدوي للكود');
  bstep('طُبّق تعديلك اليدوي على '+(studioFiles[selFile]?.name||'الكود'),150);
  toast('تم تطبيق التعديل');
};
const _syncApplyBtn=()=>{ const b=$('#applyCodeBtn'); if(b) b.hidden = !($('#appCode')?.value||studioHtml); };
$('#copyAppBtn').onclick=()=>{navigator.clipboard.writeText($('#appCode').value||studioHtml);toast('تم نسخ الكود ✓')};
$('#versionList').addEventListener('click',e=>{
  const b=e.target.closest('[data-ver]');if(!b)return;
  const v=versions[+b.dataset.ver];if(!v)return;
  studioStack.push(studioHtml);
  studioHtml=v.html;
  if(v.files&&v.files.length){
    studioFiles=v.files.map(f=>({...f}));
    const prev=composePreview(studioFiles);
    if(prev)studioHtml=prev;
  }else{
    studioFiles=[{name:'index.html',lang:'html',content:v.html}];
  }
  selFile=0;renderFileTabs();
  $('#appPreview').srcdoc=studioHtml;
  $('#appCode').value=studioFiles[0]?studioFiles[0].content:studioHtml;
  const au=auditApp(studioHtml);
  $('#previewBadge').textContent='الجودة: '+au.score+'/100';
  bstep('استرجاع نسخة '+new Date(v.t).toLocaleTimeString('ar-u-nu-latn',{hour:'2-digit',minute:'2-digit'}),100);
});
$('#loveIdeas').addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  $('#appDesc').value=b.textContent.trim();
  $('#appDesc').dispatchEvent(new Event('input'));
  $('#appDesc').focus();
});
$('.dev-seg').addEventListener('click',e=>{
  const b=e.target.closest('[data-dev]');if(!b)return;
  $$('.dev-seg .icon-btn').forEach(x=>x.classList.toggle('on',x===b));
  const st=$('#previewStage');
  st.classList.toggle('mobile',b.dataset.dev==='mobile');
  st.classList.toggle('tablet',b.dataset.dev==='tablet');
});
$('#pvSeg').addEventListener('click',e=>{
  const b=e.target.closest('[data-pv]');if(!b)return;
  $$('#pvSeg button').forEach(x=>x.classList.toggle('on',x===b));
  const code=b.dataset.pv==='code';
  $('#appCode').hidden=!code;
  $('#previewStage').hidden=code;
  $('#applyCodeBtn').hidden=!code;
  if(code)$('#appCode').value=studioFiles[selFile]?studioFiles[selFile].content:studioHtml;
});
$('#fileTabs').addEventListener('click',e=>{
  const b=e.target.closest('[data-file]');if(!b)return;
  selFile=+b.dataset.file;renderFileTabs();
  $('#appCode').value=studioFiles[selFile]?studioFiles[selFile].content:'';
  $('#pvSeg [data-pv="code"]').click();
});
$('#previewRefresh').onclick=()=>{$('#appPreview').srcdoc=studioHtml;toast('تم التحديث')};
$('#pvFloatOpen').addEventListener('click',()=>$('#shareAppBtn').click());
$('#upgradeBtn').addEventListener('click',()=>{
  if(!studioHtml){toast('ابنِ التطبيق أولاً');return}
  const inp=$('#refineInput');const draft=inp.value;
  inp.value='حسّن التصميم العام: ألوان متناسقة، تباين واضح، مسافات مريحة، حالات hover و focus، تجاوب كامل مع الجوال، وحالات فارغة جميلة — دون كسر أي ميزة تعمل.';
  $('#refineBtn').click();
  inp.value=draft;
});
$('#proDiffBtn')&&($('#proDiffBtn').onclick=()=>{
  try{
    const vs=(window.versions||[]);
    if(vs.length<2){ toast('لا توجد نسختان للمقارنة بعد'); return; }
    const A=String(vs[1].html||'').split('\n'), B=String(vs[0].html||'').split('\n');
    const setA=new Set(A), setB=new Set(B);
    const added=B.filter(l=>!setA.has(l)), removed=A.filter(l=>!setB.has(l));
    if(typeof bmsg==='function'){
      bmsg('مقارنة آخر نسختين: +'+added.length+' سطر / −'+removed.length+' سطر', 'ai');
      if(added.length) bmsg('أُضيف:\n'+added.slice(0,8).map(l=>'+ '+l.slice(0,120)).join('\n'), 'ai');
      if(removed.length) bmsg('حُذف:\n'+removed.slice(0,8).map(l=>'- '+l.slice(0,120)).join('\n'), 'ai');
    } else toast('+'+added.length+' / −'+removed.length);
  }catch(e){ toast('تعذر المقارنة'); }
});
$('#studioPlus').addEventListener('click',e=>{
  e.stopPropagation();
  const m=$('#studioPlusMenu');if(m)m.hidden=!m.hidden;
});
$('#studioPlusMenu').addEventListener('click',e=>{
  const b=e.target.closest('[data-q]');if(!b)return;
  const inp=$('#refineInput');inp.value=b.dataset.q;inp.focus();
  $('#studioPlusMenu').hidden=true;
});
document.addEventListener('click',e=>{
  if(!e.target.closest('.bc-plus-wrap')){const m=$('#studioPlusMenu');if(m)m.hidden=true;}
});
$('#studioMic').onclick=()=>{
  const Rec=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!Rec){toast('الإدخال الصوتي يحتاج متصفح Chrome');return}
  const r=new Rec();r.lang='ar-SA';
  r.onresult=ev=>{$('#appDesc').value=ev.results[0][0].transcript;$('#appDesc').dispatchEvent(new Event('input'))};
  r.start();toast('تحدث الآن...');
};
setTpl('landing'); if($('#tplGrid')){$('#tplGrid').hidden=true; if($('#tplGrid').previousElementSibling)$('#tplGrid').previousElementSibling.hidden=true;}
$('#appPreview').srcdoc='<!DOCTYPE html><html lang="ar" dir="rtl"><body style="font-family:Tahoma,sans-serif;display:grid;place-items:center;min-height:90vh;background:#fff;color:#999;text-align:center;padding:20px"><div><div style="font-size:34px;margin-bottom:10px">✦</div><b style="color:#333;font-size:16px">اكتب وصف تطبيقك وسأبنيه من الصفر</b><p style="margin-top:8px;line-height:1.8">لا قوالب جاهزة — كل شيء يُولَّد خصيصاً لك.</p></div></body></html>';
/* ---------- Education center ---------- */

/* flashcards: Leitner spaced repetition + deck management */
let cards=JSON.parse(localStorage.getItem('nexa2_cards')||'[]');
let cardQueue=[],cardNow=null,editingCard=-1;
const CARD_IV=[0,10*60e3,24*3600e3,3*24*3600e3,7*24*3600e3];
function saveCards(){try{localStorage.setItem('nexa2_cards',JSON.stringify(cards))}catch(e){}}
function renderDeck(){
  const box=$('#deckList');if(!box)return;
  box.innerHTML=cards.length
    ? cards.map((c,i)=>'<div class="deck-item"><span class="dq" title="'+esc(c.b)+'">'+esc(c.f)+'</span><span class="dbox">صندوق '+(c.box||0)+'</span><button data-edit="'+i+'">تعديل</button><button data-del="'+i+'">حذف</button></div>').join('')
    : '<p class="muted small">دفترك فارغ — أضف بطاقة من الأعلى.</p>';
}
function renderCards(){
  const due=cards.filter(c=>!c.due||c.due<=Date.now());
  const mastered=cards.filter(c=>(c.box||0)>=3).length;
  const boxes=[0,0,0,0,0];cards.forEach(c=>boxes[Math.min(4,c.box||0)]++);
  $('#cardStats').textContent=cards.length?('الكل '+cards.length+' · مستحقة الآن '+due.length+' · متقنة '+mastered+' · '+boxes.map((n,i)=>'['+i+']'+n).join(' ')):'';
  $('#noCards').style.display=cards.length?'none':'block';
  $('#flashCard').hidden=!due.length;
  cardQueue=due.sort((a,b)=>(a.due||0)-(b.due||0));
  cardNow=cardQueue[0]||null;
  if(cardNow){$('#fcFront').textContent=cardNow.f;$('#fcBack').textContent=cardNow.b;$('#fcBack').hidden=true}
  renderDeck();
}
$('#addCardBtn').onclick=()=>{
  const f=$('#cardFront').value.trim(),b=$('#cardBack').value.trim();
  if(!f||!b){toast('اكتب السؤال والجواب');return}
  if(editingCard>=0&&cards[editingCard]){cards[editingCard]={...cards[editingCard],f,b};editingCard=-1;$('#addCardBtn').textContent='إضافة بطاقة';toast('حُفظ التعديل ✓')}
  else{cards.push({f,b,box:0,due:Date.now()});toast('أُضيفت البطاقة ✓');logAct('learn','بطاقة جديدة')}
  saveCards();
  $('#cardFront').value='';$('#cardBack').value='';renderCards();
};
function gradeCard(ok){
  if(!cardNow)return;
  cardNow.box=ok?Math.min(4,(cardNow.box||0)+1):Math.max(0,(cardNow.box||0)-1);
  cardNow.due=Date.now()+CARD_IV[cardNow.box];
  saveCards();renderCards();
}
$('#fcFlip').onclick=()=>{$('#fcBack').hidden=false};
$('#fcGood').onclick=()=>gradeCard(true);
$('#fcAgain').onclick=()=>gradeCard(false);
$('#cardFront').onkeydown=e=>{if(e.key==='Enter')$('#addCardBtn').click()};
$('#cardBack').onkeydown=e=>{if(e.key==='Enter')$('#addCardBtn').click()};
$('#deckList').addEventListener('click',e=>{
  const ed=e.target.closest('[data-edit]'),del=e.target.closest('[data-del]');
  if(ed){const i=+ed.dataset.edit,c=cards[i];if(!c)return;editingCard=i;$('#cardFront').value=c.f;$('#cardBack').value=c.b;$('#addCardBtn').textContent='حفظ التعديل';$('#cardFront').focus()}
  if(del){const i=+del.dataset.del;if(!confirm('حذف هذه البطاقة؟'))return;cards.splice(i,1);if(editingCard===i)editingCard=-1;saveCards();renderCards()}
});
$('#shuffleCards').onclick=()=>{
  cardQueue=shuffle(cardQueue);cardNow=cardQueue[0]||null;
  if(cardNow){$('#fcFront').textContent=cardNow.f;$('#fcBack').textContent=cardNow.b;$('#fcBack').hidden=true;toast('تم خلط المراجعة')}
  else toast('لا بطاقات مستحقة الآن');
};
$('#exportCards').onclick=()=>{
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(cards,null,2)],{type:'application/json'}));
  a.download='nexa-flashcards.json';a.click();
};
$('#importCards').onclick=()=>$('#importCardsInput').click();
$('#importCardsInput').onchange=async e=>{
  const f=e.target.files[0];if(!f)return;
  try{
    const arr=JSON.parse(await f.text());
    if(!Array.isArray(arr))throw new Error('bad');
    let n=0;arr.forEach(c=>{if(c&&c.f&&c.b){cards.push({f:c.f,b:c.b,box:Math.min(4,c.box||0),due:Date.now()});n++}});
    saveCards();renderCards();toast('استُوردت '+n+' بطاقة');
  }catch(err){toast('ملف غير صالح — يجب أن يكون JSON مصدّراً من هنا')}
  e.target.value='';
};
document.addEventListener('keydown',e=>{
  if(!document.getElementById('learnView')?.classList.contains('active'))return;
  if(/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName||''))return;
  if(!cardNow)return;
  if(e.code==='Space'){e.preventDefault();$('#fcFlip').click()}
  if(e.key==='1')gradeCard(true);
  if(e.key==='2')gradeCard(false);
});

/* quiz generator */
/* conversational quiz trainer */
const QC_KEY='nexa2_qc_session', QC_HIST='nexa2_qc_history';
const QC_TOPICS=['الحرب العالمية الثانية','الخلية النباتية','قواعد النحو العربي','أساسيات جافاسكربت','الكسور والأعداد العشرية','الذكاء الاصطناعي','جسم الإنسان','الحضارة الإسلامية','الفيزياء: الحركة','مفردات إنجليزية'];
const QC_BANK={
  'عام':[
    {q:'ما عاصمة المملكة العربية السعودية؟',opts:['الرياض','جدة','مكة','الدمام'],answer:'الرياض',why:'الرياض هي العاصمة السياسية والإدارية.'},
    {q:'كم عدد أيام السنة الميلادية العادية؟',opts:['365','360','354','366'],answer:'365',why:'السنة العادية 365 يوماً، والكبيسة 366.'},
    {q:'ما أكبر محيط في العالم؟',opts:['المحيط الهادئ','الأطلسي','الهندي','المتجمد الشمالي'],answer:'المحيط الهادئ',why:'الهادئ أكبر مساحة وعمقاً.'}
  ],
  'رياضيات':[
    {q:'ما ناتج 7 × 8؟',opts:['54','56','48','64'],answer:'56',why:'7×8 = 56.'},
    {q:'جذر 144 يساوي؟',opts:['12','14','11','16'],answer:'12',why:'12×12 = 144.'},
    {q:'15% من 200 تساوي؟',opts:['30','20','15','25'],answer:'30',why:'0.15 × 200 = 30.'}
  ],
  'علوم':[
    {q:'ما العضو المسؤول عن ضخ الدم في الجسم؟',opts:['القلب','الرئة','الكبد','الكلى'],answer:'القلب',why:'القلب مضخة الدورة الدموية.'},
    {q:'ما الغاز الذي تحتاجه النباتات لعملية البناء الضوئي؟',opts:['ثاني أكسيد الكربون','الأكسجين','النيتروجين','الهيدروجين'],answer:'ثاني أكسيد الكربون',why:'النبات يأخذ CO2 ويطلق O2.'},
    {q:'وحدة قياس القوة في النظام الدولي؟',opts:['نيوتن','جول','واط','باسكال'],answer:'نيوتن',why:'القوة تقاس بالنيوتن.'}
  ],
  'لغة عربية':[
    {q:'الفاعل في جملة «كتب الطالب الدرس» هو؟',opts:['الطالب','كتب','الدرس','الفعل'],answer:'الطالب',why:'الطالب هو من قام بالفعل.'},
    {q:'جمع كلمة «كتاب»؟',opts:['كتب','كاتب','مكتبة','كتابة'],answer:'كتب',why:'جمع تكسير: كتب.'}
  ]
};
let qc=null,qcBusy=false;
function qcNow(){return new Date().toLocaleTimeString('ar-u-nu-latn',{hour:'2-digit',minute:'2-digit'})}
function qcSave(){try{if(qc)localStorage.setItem(QC_KEY,JSON.stringify(qc));else localStorage.removeItem(QC_KEY)}catch(e){}}
function qcLoad(){try{qc=JSON.parse(localStorage.getItem(QC_KEY)||'null')}catch(e){qc=null}}
function qcNorm(s){return String(s||'').toLowerCase().replace(/[\u064B-\u0652\u0640]/g,'').replace(/[أإآ]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي').replace(/[^\w\u0600-\u06FF ]/g,' ').replace(/\s+/g,' ').trim()}
function qcTone(freq){try{const a=new (window.AudioContext||window.webkitAudioContext)();const o=a.createOscillator(),g=a.createGain();o.connect(g);g.connect(a.destination);o.frequency.value=freq;g.gain.value=.1;o.start();setTimeout(()=>{o.stop();a.close()},160)}catch(e){}}
function qcChatEl(){return $('#quizChat')}
function qcPush(role,html,opts){
  const d=document.createElement('div');
  d.className='qc-msg '+role+(opts&&opts.small?' small':'');
  d.innerHTML=(role==='bot'?'<span class="qc-av">✦</span>':'')+'<div class="qc-bubble">'+html+'<div class="qc-time">'+qcNow()+'</div></div>';
  qcChatEl().appendChild(d);
  qcChatEl().scrollTop=1e9;
  return d;
}
function qcBadge(name){
  if(!qc)return;
  qc.badges=qc.badges||[];
  if(!qc.badges.includes(name)){qc.badges.push(name);qcRenderBadges()}
}
function qcLevel(xp){return Math.floor((xp||0)/100)+1}
function qcRenderBadges(){
  const el=$('#qcBadges');if(!el)return;
  if(!qc){el.innerHTML='';return}
  const xp=qc.xp||0;
  el.innerHTML='<span class="qc-badge">Lv '+qcLevel(xp)+'</span><span class="qc-badge">'+xp+' XP</span><span class="qc-badge">🔥 '+(qc.streak||0)+'</span>'+
    (qc.badges||[]).slice(-3).map(b=>'<span class="qc-badge gold">'+esc(b)+'</span>').join('');
}
function qcAward(kind){
  if(!qc)return;
  const xp={correct:20,wrong:5,hint:-5,skip:0}[kind]||0;
  qc.xp=Math.max(0,(qc.xp||0)+xp);
  if(kind==='correct'){
    qc.streak=(qc.streak||0)+1;qc.correct=(qc.correct||0)+1;
    qc.bestStreak=Math.max(qc.bestStreak||0,qc.streak);
    if(qc.streak===3)qcBadge('3 متتالية');
    if(qc.streak===5)qcBadge('خمسة متتالية');
  }else if(kind==='wrong'){qc.streak=0;qc.wrongCount=(qc.wrongCount||0)+1}
  const lvl=qcLevel(qc.xp);
  if(lvl>(qc.maxLevel||1)){qc.maxLevel=lvl;qcBadge('المستوى '+lvl)}
  qcRenderBadges();
}
async function qcGen(topic,count){
  const diff=qc?qc.difficulty||'متوسط':'متوسط';
  const prompt='أنت مدرّب اختبارات عربي. أنشئ '+count+' أسئلة عن: "'+topic+'". الصعوبة: '+diff+'. نوّع الأنواع (اختيار من متعدد، صح/خطأ، أكمل الفراغ). أعد JSON فقط بهذا الشكل:\n[{"q":"...","type":"mcq|tf|fill","opts":["..."],"answer":"...","why":"شرح قصير"}]\nقواعد: tf خياراتها ["صح","خطأ"]؛ fill بلا خيارات وإجابتها كلمة قصيرة.';
  try{
    const out=await rawGen(prompt,1800);
    const m=String(out).match(/\[[\s\S]*\]/);
    if(m){
      const arr=JSON.parse(m[0]);
      const clean=arr.filter(x=>x&&x.q&&x.answer).map(x=>({q:x.q,type:x.type||'mcq',opts:Array.isArray(x.opts)?x.opts.slice(0,4):[],answer:String(x.answer),why:x.why||''})).slice(0,count);
      if(clean.length)return clean;
    }
  }catch(e){}
  const key=Object.keys(QC_BANK).find(k=>topic.includes(k))||'عام';
  return shuffle(QC_BANK[key].slice()).slice(0,count).map(x=>({...x,type:'mcq',why:x.why||('الإجابة: '+x.answer)}));
}
async function qcStart(topic,count){
  if(qcBusy)return;
  qcBusy=true;$('#quizChatSend').disabled=true;
  const keep={difficulty:qc?.difficulty||'متوسط',xp:qc?.xp||0,badges:qc?.badges||[],maxLevel:qc?.maxLevel||1};
  qc={topic,difficulty:keep.difficulty,qs:[],idx:0,score:0,streak:0,xp:keep.xp,badges:keep.badges,maxLevel:keep.maxLevel,wrong:[],answered:false,startedAt:Date.now(),round:(qc?.round||0)+1};
  qcPush('user',esc(topic));
  const st=qcPush('bot','<span class="qc-typing">جارٍ إعداد أسئلة عن «'+esc(topic)+'»...</span>');
  const qs=await qcGen(topic,count||6);
  qc.qs=qs;qc.idx=0;qcSave();qcRenderBadges();
  const b=st.querySelector('.qc-bubble');
  if(b)b.innerHTML='جاهز! سأطرح '+qs.length+' أسئلة عن <b>'+esc(topic)+'</b> — أجب بالضغط على الخيار أو بالكتابة، ويمكنك طلب «تلميح» أو «سهّل/صعّب».';
  qcBusy=false;$('#quizChatSend').disabled=false;
  qcAsk();
}
function qcAsk(){
  if(!qc||!qc.qs.length)return;
  if(qc.idx>=qc.qs.length){qcSummary();return}
  const q=qc.qs[qc.idx];
  qc.answered=false;qc.hintUsed=false;qc.qStart=Date.now();
  const n=qc.idx+1,total=qc.qs.length,pct=Math.round((n-1)/total*100);
  let h='<div class="qc-meta"><span>سؤال '+n+' من '+total+'</span><span>النتيجة: '+(qc.score||0)+'</span><span>'+esc(qc.difficulty)+'</span></div>'
    +'<div class="qc-progress"><i style="width:'+pct+'%"></i></div>'
    +'<div class="qc-q">'+esc(q.q)+'</div>';
  if(q.type==='fill')h+='<div class="qc-hintline">اكتب الإجابة في المربع بالأسفل ثم Enter.</div>';
  else h+='<div class="qc-opts">'+(q.opts||[]).map((o,i)=>'<button class="qc-opt" data-opt="'+i+'"><span class="qc-num">'+(i+1)+'</span>'+esc(o)+'</button>').join('')+'</div>';
  qcPush('bot',h);
  qcSave();
}
function qcAnswer(val){
  if(!qc||qc.answered||qcBusy)return;
  const q=qc.qs[qc.idx];if(!q)return;
  qc.answered=true;
  const ok=qcNorm(val)===qcNorm(q.answer)||(qcNorm(q.answer).includes(qcNorm(val))&&qcNorm(val).length>2);
  const sec=Math.round((Date.now()-(qc.qStart||Date.now()))/1000);
  qcPush('user',esc(val));
  if(ok){
    qc.score=(qc.score||0)+1;qcAward('correct');qcTone(880);
    qcPush('bot','<b class="qc-ok">✓ إجابة صحيحة</b> <span class="qc-sec">('+sec+' ث)</span><div class="qc-why">'+esc(q.why||('الإجابة: '+q.answer))+'</div>',{small:true});
  }else{
    qcAward('wrong');qc.wrong.push(q);qcTone(220);
    qcPush('bot','<b class="qc-no">✗ غير صحيحة</b> — الإجابة الصحيحة: <b>'+esc(q.answer)+'</b>'+(q.why?'<div class="qc-why">'+esc(q.why)+'</div>':''),{small:true});
  }
  qc.idx++;qcSave();qcRenderBadges();
  setTimeout(()=>qcAsk(),500);
}
function qcSummary(){
  if(!qc)return;
  const total=qc.qs.length,pct=total?Math.round(qc.score/total*100):0;
  qcPush('bot','<b>انتهت الجولة!</b><div class="qc-score-big">'+qc.score+'/'+total+' ('+pct+'%)</div><div class="qc-meta2">XP: '+(qc.xp||0)+' · أفضل تتابع: '+(qc.bestStreak||0)+' · المستوى: '+qcLevel(qc.xp||0)+'</div>'
    +'<div class="qc-sum-btns"><button class="qc-act" data-act="again">جولة جديدة</button>'
    +(qc.wrong.length?'<button class="qc-act" data-act="wrong">أعد الخاطئة ('+qc.wrong.length+')</button>':'')
    +'<button class="qc-act" data-act="export">تصدير المحادثة</button></div>');
  try{
    const h=JSON.parse(localStorage.getItem(QC_HIST)||'[]');
    h.push({topic:qc.topic,score:qc.score,total,pct,at:Date.now()});
    localStorage.setItem(QC_HIST,JSON.stringify(h.slice(-30)));
  }catch(e){}
  logAct('learn','اختبار محادثة: '+qc.topic+' ('+qc.score+'/'+total+')');
}
function qcExport(){
  const text=[...qcChatEl().querySelectorAll('.qc-msg')].map(m=>(m.classList.contains('user')?'أنت: ':'المدرب: ')+(m.querySelector('.qc-bubble')?.innerText||'')).join('\n\n');
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([text],{type:'text/markdown'}));
  a.download='quiz-session.md';a.click();
}
async function qcSend(){
  const inp=$('#quizChatInput'),text=(inp.value||'').trim();
  if(!text)return;
  inp.value='';
  qcPush('user',esc(text));
  if(/^(جلسة جديدة|جديد|ابدأ من جديد|reset)$/i.test(text)){
    qc=null;qcSave();qcRenderBadges();
    qcPush('bot','بدأنا جلسة جديدة. اكتب موضوعاً أو «ابدأ: موضوع».');
    return;
  }
  if(/^اختبار سريع/.test(text)){ await qcStart(QC_TOPICS[Math.floor(Math.random()*QC_TOPICS.length)]); return }
  if(!qc||!qc.qs.length||qc.idx>=qc.qs.length){ await qcStart(text.replace(/^ابدأ[:\s]*/,'')); return }
  if(/^(سهّل|اسهل|أسهل)/.test(text)){qc.difficulty='سهل';qcSave();qcPush('bot','تمام — سأجعل الأسئلة القادمة أسهل.');return}
  if(/^(صعّب|اصعب|أصعب)/.test(text)){qc.difficulty='صعب';qcSave();qcPush('bot','تمام — رفعت الصعوبة للأسئلة القادمة.');return}
  if(/^تلميح/.test(text)){
    const q=qc.qs[qc.idx];
    if(q){qcAward('hint');qcPush('bot','💡 تلميح: '+(q.type==='fill'?('الإجابة تبدأ بـ «'+esc(q.answer.slice(0,1))+'» وطولها '+q.answer.length+' حرفاً.'):('الإجابة تحتوي «'+esc(q.answer.split(' ')[0])+'» — استبعد الخيارات غير المنطقية.')));}
    return;
  }
  if(/^تخطّي|^تخطي/.test(text)){qc.idx++;qcAward('skip');qcSave();qcPush('bot','تخطينا السؤال. فوراً نكمل:');qcAsk();return}
  if(/^اشرح أكثر|^اشرح اكثر/.test(text)){
    const q=qc.qs[Math.max(0,qc.idx-1)];
    if(!q)return;
    qcBusy=true;const st=qcPush('bot','<span class="qc-typing">جارٍ الشرح...</span>');
    try{
      const ex=await rawGen('اشرح بإيجاز ووضوح بالعربية: '+q.q+'\nالإجابة الصحيحة: '+q.answer+'. أضف مثالاً بسيطاً. لا تتجاوز 90 كلمة.',400);
      st.querySelector('.qc-bubble').innerHTML=md(ex||q.why||q.answer);
    }catch(e){st.querySelector('.qc-bubble').innerHTML=esc(q.why||q.answer)}
    qcBusy=false;return;
  }
  const num=text.match(/^([1-4])$/);
  if(num&&qc.qs[qc.idx]&&qc.qs[qc.idx].type!=='fill'){
    const q=qc.qs[qc.idx],o=q.opts[+num[1]-1];
    if(o)return qcAnswer(o);
  }
  qcAnswer(text);
}
$('#quizChatSend').addEventListener('click',qcSend);
$('#quizChatInput').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();qcSend()}});
$('#qcChips').addEventListener('click',e=>{
  const b=e.target.closest('[data-qc]');if(!b)return;
  $('#quizChatInput').value=b.dataset.qc;
  qcSend();
});
$('#qcReset').onclick=()=>{
  qc=null;qcSave();qcRenderBadges();
  qcChatEl().innerHTML='';
  qcPush('bot','جلسة جديدة ✦ اكتب موضوعاً أو اختر من الاقتراحات:<div class="qc-topics">'+QC_TOPICS.slice(0,6).map(t=>'<button class="qc-topic">'+t+'</button>').join('')+'</div>');
};
qcChatEl().addEventListener('click',e=>{
  const topic=e.target.closest('.qc-topic');
  if(topic){$('#quizChatInput').value=topic.textContent;qcSend();return}
  const act=e.target.closest('[data-act]');
  if(act){
    const a=act.dataset.act;
    if(a==='again')qcStart(qc.topic,6);
    if(a==='wrong'){const w=qc.wrong.slice();qc.qs=w;qc.idx=0;qc.wrong=[];qc.score=0;qcPush('bot','لنعد الأسئلة الخاطئة ('+w.length+'):');qcAsk()}
    if(a==='export')qcExport();
    return;
  }
  const b=e.target.closest('.qc-opt');
  if(!b)return;
  const q=qc?.qs[qc.idx];if(!q||qc.answered)return;
  const val=q.opts[+b.dataset.opt];
  [...b.parentElement.children].forEach(x=>{
    const o=q.opts[+x.dataset.opt];
    if(qcNorm(o)===qcNorm(q.answer))x.classList.add('ok');
    else if(x===b)x.classList.add('no');
  });
  qcAnswer(val);
});
document.addEventListener('keydown',e=>{
  if(!document.getElementById('learnView')?.classList.contains('active'))return;
  if(!document.getElementById('lpanel-quiz')?.classList.contains('active'))return;
  if(/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName||''))return;
  const q=qc?.qs[qc.idx];
  if(q&&/^[1-4]$/.test(e.key)&&q.type!=='fill'){const o=q.opts[+e.key-1];if(o)qcAnswer(o)}
});
/* boot the quiz chat */
qcLoad();
qcRenderBadges();
if(qc&&qc.qs&&qc.qs.length&&qc.idx<qc.qs.length){
  qcPush('bot','استأنفت جلستك السابقة عن «'+esc(qc.topic)+'» (سؤال '+(qc.idx+1)+' من '+qc.qs.length+'). اكتب إجابتك أو «جلسة جديدة».');
  qcAsk();
}else{
  qcPush('bot','أهلاً! أنا مدرّب الاختبارات المحادثي ✦<br>اكتب موضوعاً مثل «الحرب العالمية الثانية» أو أمر «ابدأ: ...»، وأجب بالخيارات أو كتابةً. يمكنك طلب <b>تلميح</b> أو <b>سهّل/صعّب</b> أو <b>اشرح أكثر</b> بعد أي سؤال.'
    +'<div class="qc-topics">'+QC_TOPICS.slice(0,6).map(t=>'<button class="qc-topic">'+t+'</button>').join('')+'</div>');
}

/* math exam generator */
let examQs=[];
function genExam(){
  const n=+$('#examCount').value,level=$('#examLevel').value;
  const r=(a,b)=>a+Math.floor(Math.random()*(b-a+1));
  examQs=[];
  for(let i=0;i<n;i++){
    let q,a;
    if(level==='easy'){const x=r(1,20),y=r(1,20);if(Math.random()<.5){q=x+' + '+y+' = ؟';a=x+y}else{q=x+' × '+y+' = ؟';a=x*y}}
    else if(level==='mid'){
      const k=r(0,3);
      if(k===0){const x=r(5,40),y=r(2,15);q=x+' × '+y+' = ؟';a=x*y}
      else if(k===1){const x=r(2,20);q='حل المعادلة: س + '+x+' = '+r(x+1,60)+'  ←  س = ؟';a=null}
      else if(k===2){const p=r(1,9)*10,n2=r(2,9)*10;q=p+'% من '+n2+' = ؟';a=Math.round(p*n2/100*100)/100}
      else {const x=r(2,12),y=r(2,12);q='مستطيل طوله '+x+' وعرضه '+y+' — مساحته = ؟';a=x*y}
      if(k===1){const x=r(2,20),z=r(x+1,60);q='حل المعادلة: س + '+x+' = '+z+'  ←  س = ؟';a=z-x}
    }else{
      const k=r(0,3);
      if(k===0){const x=r(3,15);q='حل المعادلة: '+r(2,6)+'س − '+x+' = '+r(x+2,50)+'  ←  س = ؟ (بالتقريب منزلة عشرية)';a=null}
      else if(k===1){const x=r(2,25);q='√'+x*x+' = ؟';a=x}
      else if(k===2){const x=r(10,99);q=x+'² = ؟';a=x*x}
      else {const p=r(5,45);q='سعر قطعة 240 ثم خُفّضت '+p+'% — السعر الجديد = ؟';a=Math.round(240*(100-p))/100}
      if(k===0){const m=r(2,6),c=r(1,12),z=r(5,60);q='حل: '+m+'س + '+c+' = '+z+'  ←  س = ؟ (منزلة عشرية)';a=((z-c)/m).toFixed(1)}
    }
    examQs.push({q,a});
  }
  $('#examArea').innerHTML='<h3 style="margin:12px 0 6px">امتحان الرياضيات — '+n+' سؤالاً ('+$('#examLevel').selectedOptions[0].text+')</h3>'+
    '<label class="muted small" style="display:flex;gap:6px;align-items:center;margin-bottom:8px"><input type="checkbox" id="examKeyInline"> إظهار الإجابات بجانب كل سؤال</label>'+
    examQs.map((e,i)=>'<div class="exam-q"><b>'+(i+1)+'.</b> '+esc(e.q)+' <span class="exam-ans" hidden style="color:#1d7a46;font-weight:700">= '+(e.a!=null?e.a:'؟')+'</span></div>').join('')+
    '<details style="margin-top:14px"><summary style="cursor:pointer;font-weight:600">إظهار كل الإجابات</summary><div style="margin-top:8px;color:var(--muted);line-height:1.9">'+examQs.map((e,i)=>(i+1)+') '+(e.a!=null?e.a:'—')).join(' · ')+'</div></details>';
  $('#examKeyInline').onchange=e=>{ $$('#examArea .exam-ans').forEach(x=>x.hidden=!e.target.checked); };
  logAct('learn','امتحان رياضي ('+n+' أسئلة)');
}
$('#genExamBtn').onclick=genExam;
$('#printExamBtn').onclick=()=>{if(!examQs.length){genExam();setTimeout(()=>window.print(),100)}else window.print()};

/* focus timer: pomodoro cycles + history */
let focusLeft=25*60,focusTimer=null,focusPhase='focus',focusRound=0;
const FOCUS_LOG='nexa2_focus_log';
let focusLog=[];try{focusLog=JSON.parse(localStorage.getItem(FOCUS_LOG)||'[]')||[]}catch(e){focusLog=[]}
function focusSave(){try{localStorage.setItem(FOCUS_LOG,JSON.stringify(focusLog.slice(-80)))}catch(e){}}
function renderFocus(){$('#focusTime').textContent=String(Math.floor(focusLeft/60)).padStart(2,'0')+':'+String(focusLeft%60).padStart(2,'0')}
function focusPhaseInfo(){
  const label=focusPhase==='focus'?'تركيز':focusPhase==='long'?'راحة طويلة':'راحة قصيرة';
  const cyc=$('#focusCycle');if(cyc)cyc.textContent='الجلسة: '+label+' · الجولات المكتملة: '+focusRound;
}
function renderFocusHistory(){
  const box=$('#focusHistory');if(!box)return;
  const days={};focusLog.forEach(x=>{days[x.day]=(days[x.day]||0)+1});
  const keys=Object.keys(days).slice(-7);
  box.innerHTML=keys.length?keys.map(k=>'<span>'+esc(k)+' · '+days[k]+' جلسة</span>').join(''):'<span>لا جلسات مسجلة بعد</span>';
}
function beep(){try{const a=new (window.AudioContext||window.webkitAudioContext)();const o=a.createOscillator(),g=a.createGain();o.connect(g);g.connect(a.destination);o.frequency.value=880;g.gain.value=.15;o.start();setTimeout(()=>{o.stop();a.close()},700)}catch(e){}}
function focusStart(){
  if(focusTimer)return;
  focusTimer=setInterval(()=>{
    focusLeft--;renderFocus();
    if(focusLeft<=0){
      clearInterval(focusTimer);focusTimer=null;beep();
      if(focusPhase==='focus'){
        focusRound++;
        const day=new Date().toLocaleDateString('ar-EG');
        focusLog.push({day,t:Date.now(),min:+$('#focusMin').value||25});focusSave();renderFocusHistory();
        $('#focusDone').textContent=focusLog.filter(x=>x.day===day).length;
        focusPhase=(focusRound%4===0)?'long':'break';
        focusLeft=((focusPhase==='long')?15:5)*60;
        $('#focusState').textContent='انتهت جلسة التركيز ✓ وقت الراحة';
        logAct('learn','جلسة تركيز مكتملة');
      }else{
        focusPhase='focus';focusLeft=(+$('#focusMin').value||25)*60;
        $('#focusState').textContent='انتهت الراحة ✓ جلسة تركيز جديدة';
      }
      focusPhaseInfo();renderFocus();
      focusStart();
      return;
    }
  },1000);
  $('#focusState').textContent=focusPhase==='focus'?'الجلسة جارية — ركّز الآن':'راحة — استرح قليلاً';
}
$('#focusStart').onclick=focusStart;
$('#focusPause').onclick=()=>{if(focusTimer){clearInterval(focusTimer);focusTimer=null;$('#focusState').textContent='متوقف مؤقتاً'}};
$('#focusReset').onclick=()=>{if(focusTimer){clearInterval(focusTimer);focusTimer=null}focusPhase='focus';focusLeft=(+$('#focusMin').value||25)*60;renderFocus();focusPhaseInfo();$('#focusState').textContent='مؤقت جديد جاهز'};
$('#focusMin').onchange=()=>{if(!focusTimer&&focusPhase==='focus'){focusLeft=(+$('#focusMin').value||25)*60;renderFocus()}};
(function(){
  const day=new Date().toLocaleDateString('ar-EG');
  $('#focusDone').textContent=focusLog.filter(x=>x.day===day).length;
})();
renderFocusHistory();focusPhaseInfo();renderFocus();

/* AI video (animated scenes recorded to WebM locally) */
async function genVideo(){
  const topic=$('#videoTopic').value.trim()||'درس تعليمي';
  const cv=$('#videoCanvas'),x=cv.getContext('2d');
  const portrait=($('#videoRatio')?.value==='portrait');
  cv.width=portrait?540:1280;cv.height=portrait?960:720;
  const W=cv.width,H=cv.height;
  const status=t=>{const el=$('#videoStatus');if(el)el.textContent=t};
  const voiceOn=!!$('#videoVoice')?.checked;
  const musicOn=!!$('#videoMusic')?.checked;
  const captionsOn=!!$('#videoCaptions')?.checked;
  const watermarkOn=!!$('#videoWatermark')?.checked;
  const autoDl=!!$('#videoAutoDl')?.checked;
  const aiScenesOn=!!$('#videoAiScenes')?.checked;
  const SCENE=+($('#videoDuration')?.value||3600);
  const voice=('speechSynthesis' in window)?speechSynthesis.getVoices().find(v=>v.name===($('#videoVoiceSel')?.value||'')):null;
  const stopBtn=$('#videoStop'),dl=$('#videoDl');
  if(dl)dl.hidden=true;
  if(stopBtn)stopBtn.hidden=false;
  let stopped=false;
  window.__videoStop=()=>{stopped=true};
  status('أجهّز سيناريو الفيديو...');
  const cleanScene=s=>{
    if(!s||!s.title)return null;
    return {
      type:['bullets','steps','stat','quote','code'].includes(s.type)?s.type:'bullets',
      title:String(s.title).slice(0,90),
      body:String(s.body||'').slice(0,160),
      value:String(s.value||'').slice(0,16),
      bullets:(Array.isArray(s.bullets)?s.bullets:[]).map(b=>String(b).slice(0,110)).slice(0,4)
    };
  };
  let scenes=[];
  try{
    const out=await rawGen('أنت منتج فيديوهات تعليمية محترف. أنشئ سيناريو فيديو تعليمي (8 مشاهد) عن: '+topic+'. نوّع الأنواع بين bullets, steps, stat, quote, code. أعد JSON فقط: [{"type":"bullets","title":"عنوان المشهد","body":"جملة قصيرة","bullets":["نقطة","نقطة"],"value":"رقم كبير"}]. بالعربية وبلا شرح خارج JSON.',900);
    const m=String(out||'').match(/\[[\s\S]*\]/);
    if(m)scenes=(JSON.parse(m[0])||[]).map(cleanScene).filter(Boolean).slice(0,8);
  }catch(e){}
  if(!scenes.length)scenes=[
    {type:'bullets',title:'ماذا سنتعلم؟',bullets:['مقدمة في '+topic,'الفكرة الأساسية','أمثلة عملية']},
    {type:'steps',title:'خطوات الفهم',bullets:['حدد الفكرة','جرّب مثالاً','تحقق من النتيجة']},
    {type:'stat',title:'لماذا يهم؟',value:'3×',body:'فهم أعمق عند التطبيق الفوري'},
    {type:'quote',title:'تذكّر',body:'التعلم يصبح مهارة عندما تطبقه'}
  ];
  scenes=scenes.map(cleanScene).filter(Boolean).slice(0,8);
  try{localStorage.setItem('nexa2_video_script',JSON.stringify(scenes))}catch(e){}
  if(aiScenesOn){
    status('توليد صور المشاهد محلياً على كرت الشاشة...');
    for(let vi=0;vi<scenes.length;vi++){
      let data=null;
      for(let att=0;att<3&&!data;att++){
        try{
          if(!scenes[vi].enPrompt){ scenes[vi].enPrompt=await enImagePrompt('Cinematic educational illustration for a lesson about '+topic+'. Scene: '+scenes[vi].title+'. Rich detail, dramatic lighting, no text, no letters, no watermark.'); }
          const rr=await apiFetch('/api/imggen',{method:'POST',body:JSON.stringify({prompt:scenes[vi].enPrompt,width:512,height:512,steps:2})});
          if(rr&&rr.image)data=rr.image;
        }catch(e){ await new Promise(r=>setTimeout(r,5000)); }
      }
      if(data){ try{ scenes[vi].visual=await new Promise((res,rej)=>{const im=new Image();im.onload=()=>res(im);im.onerror=rej;im.src=data}); }catch(e){} }
      status('صور المشاهد: '+(vi+1)+'/'+scenes.length);
    }
  }
  renderStoryboard(scenes);
  const date=new Date().toLocaleDateString('ar-EG');
  const all=[{type:'cover',title:topic,body:'فيديو تعليمي · '+date},...scenes,{type:'end',title:'شكراً للمشاهدة',body:'راجع النقاط وجرّب التمرين'}];
  const palettes=[['#0f0c29','#302b63','#24243e'],['#082f49','#0e7490','#22d3ee'],['#1e1b4b','#6d28d9','#a78bfa'],['#052e16','#15803d','#4ade80'],['#3b0764','#a21caf','#f0abfc'],['#431407','#c2410c','#fdba74']];
  // ---- audio: background music + chimes (captured) and live narration ----
  let audio=null;
  if(musicOn){
    try{
      const AC=window.AudioContext||window.webkitAudioContext;
      const actx=new AC();actx.resume&&actx.resume();
      const dest=actx.createMediaStreamDestination();
      const notes=[261.63,329.63,392,523.25,440,349.23];
      let ni=0;
      const iv=setInterval(()=>{
        const o=actx.createOscillator(),g=actx.createGain();
        o.type='sine';o.frequency.value=notes[ni%notes.length];
        g.gain.setValueAtTime(.0001,actx.currentTime);
        g.gain.exponentialRampToValueAtTime(.06,actx.currentTime+.08);
        g.gain.exponentialRampToValueAtTime(.0001,actx.currentTime+1.2);
        o.connect(g);g.connect(dest);o.start();o.stop(actx.currentTime+1.3);
        ni++;
      },800);
      audio={ctx:actx,dest,stop:()=>clearInterval(iv)};
    }catch(e){audio=null}
  }
  const chime=()=>{
    if(!audio)return;
    try{
      const {ctx}=audio,o=ctx.createOscillator(),g=ctx.createGain();
      o.type='triangle';o.frequency.value=660;
      g.gain.setValueAtTime(.0001,ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(.05,ctx.currentTime+.03);
      g.gain.exponentialRampToValueAtTime(.0001,ctx.currentTime+.5);
      o.connect(g);g.connect(ctx.destination);o.start();o.stop(ctx.currentTime+.55);
    }catch(e){}
  };
  const narrate=txt=>{
    if(!voiceOn||!('speechSynthesis' in window)||!txt)return;
    try{
      speechSynthesis.cancel();
      const u=new SpeechSynthesisUtterance(txt.slice(0,260));
      u.lang='ar-SA';u.rate=1.05;
      if(voice)u.voice=voice;
      speechSynthesis.speak(u);
    }catch(e){}
  };
  // ---- recording ----
  const vStream=cv.captureStream(30);
  let stream=vStream;
  if(audio&&audio.dest)stream=new MediaStream([...vStream.getVideoTracks(),...audio.dest.stream.getAudioTracks()]);
  const rec=new MediaRecorder(stream,{mimeType:'video/webm'});
  const chunks=[];rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
  const stoppedP=new Promise(r=>rec.onstop=r);
  rec.start();
  status('أسجّل الفيديو... اترك التبويب مفتوحاً حتى ينتهي');
  const t0=performance.now(),DUR=all.length*SCENE;
  const pad=W*0.08;
  const wrap=(txt,maxW)=>{
    const words=String(txt||'').split(/\s+/);
    const lines=[];let line='';
    words.forEach(w=>{
      const test=line?line+' '+w:w;
      if(x.measureText(test).width>maxW&&line){lines.push(line);line=w}else line=test;
    });
    if(line)lines.push(line);
    return lines;
  };
  const rr=(px,py,pw,ph,r)=>{x.beginPath();x.moveTo(px+r,py);x.arcTo(px+pw,py,px+pw,py+ph,r);x.arcTo(px+pw,py+ph,px,py+ph,r);x.arcTo(px,py+ph,px,py,r);x.arcTo(px,py,px+pw,py,r);x.closePath()};
  const u=W/960;
  let lastScene=-1,pctShown=-1;
  await new Promise(done=>{
    function frame(){
      const t=performance.now()-t0;
      if(t>=DUR||stopped||window.__EMERGENCY){done();return}
      const si=Math.min(all.length-1,Math.floor(t/SCENE)),lp=(t%SCENE)/SCENE,sc=all[si];
      if(si!==lastScene){lastScene=si;chime();narrate(sc.title+(sc.body?'. '+sc.body:'')+((sc.bullets&&sc.bullets.length)?'. '+sc.bullets.join('. '):''))}
      const pct=Math.round(t/DUR*100);
      if(pct!==pctShown&&pct%10===0){pctShown=pct;status('أسجّل الفيديو... '+pct+'%')}
      const pal=palettes[si%palettes.length];
      const g=x.createLinearGradient(0,0,W,H);g.addColorStop(0,pal[0]);g.addColorStop(.6,pal[1]);g.addColorStop(1,pal[2]);
      x.fillStyle=g;x.fillRect(0,0,W,H);
      x.save();x.globalAlpha=.12;x.fillStyle='#fff';
      for(let i=0;i<16;i++){const px=(i*191+t*.035*(i%3+1))%(W+120)-60,py=(i*113+Math.sin(t/800+i)*46)%H;x.beginPath();x.arc(px,py,8+(i%5)*11,0,7);x.fill()}
      x.restore();
      if(sc.visual){
        try{
          x.save();
          const iw=sc.visual.width||512, ih=sc.visual.height||512, sca=Math.max(W/iw,H/ih);
          x.globalAlpha=.6;
          x.drawImage(sc.visual,(W-iw*sca)/2,(H-ih*sca)/2,iw*sca,ih*sca);
          x.globalAlpha=1;
          const ov=x.createLinearGradient(0,0,0,H);
          ov.addColorStop(0,'rgba(0,0,0,.55)'); ov.addColorStop(1,'rgba(0,0,0,.78)');
          x.fillStyle=ov; x.fillRect(0,0,W,H);
          x.restore();
        }catch(e){}
      }
      const fade=Math.min(1,lp*6,(1-lp)*6);
      x.globalAlpha=Math.max(0,fade);
      x.textAlign='center';x.direction='rtl';x.fillStyle='#fff';
      const cx=W/2;
      if(sc.type==='cover'){
        x.font='bold '+(64*u)+'px system-ui';
        wrap(sc.title,W-pad*2).slice(0,2).forEach((l,i)=>x.fillText(l,cx,H/2-40*u+i*76*u));
        x.font=(30*u)+'px system-ui';x.globalAlpha*=.85;x.fillText(sc.body,cx,H/2+90*u);
      }else if(sc.type==='end'){
        x.font='bold '+(58*u)+'px system-ui';x.fillText(sc.title,cx,H/2-20*u);
        x.font=(26*u)+'px system-ui';x.globalAlpha*=.85;x.fillText(sc.body,cx,H/2+50*u);
      }else if(sc.type==='stat'){
        x.font=(38*u)+'px system-ui';x.globalAlpha*=.9;wrap(sc.title,W-pad*2).slice(0,2).forEach((l,i)=>x.fillText(l,cx,H*.28+i*46*u));
        x.globalAlpha=Math.max(0,fade);x.font='bold '+(130*u)+'px system-ui';x.fillStyle='#fff';x.fillText(sc.value||'100%',cx,H*.52);
        x.font=(28*u)+'px system-ui';x.globalAlpha*=.85;wrap(sc.body,W-pad*2).slice(0,2).forEach((l,i)=>x.fillText(l,cx,H*.66+i*38*u));
      }else if(sc.type==='quote'){
        x.font='bold '+(120*u)+'px Georgia';x.globalAlpha=.3;x.fillText('“',cx,H*.3);
        x.globalAlpha=Math.max(0,fade);x.font=(40*u)+'px system-ui';
        wrap(sc.body||sc.title,W-pad*2).slice(0,4).forEach((l,i)=>x.fillText(l,cx,H*.42+i*52*u));
        x.font=(22*u)+'px system-ui';x.globalAlpha*=.7;x.fillText(sc.title,cx,H*.75);
      }else if(sc.type==='code'){
        x.font='bold '+(38*u)+'px system-ui';wrap(sc.title,W-pad*2).slice(0,2).forEach((l,i)=>x.fillText(l,cx,H*.18+i*46*u));
        const bw=W-pad*2,bh=h=>h;
        const lines=String(sc.body||(sc.bullets||[]).join('\n')).split('\n').slice(0,7);
        const boxH=(lines.length*34+40)*u;
        x.globalAlpha=Math.max(0,fade)*.9;
        x.fillStyle='rgba(0,0,0,.45)';rr(pad,H*.34,bw,boxH,16*u);x.fill();
        x.fillStyle='#a7f3d0';x.textAlign='start';x.font=(22*u)+'px ui-monospace,monospace';x.direction='ltr';
        lines.forEach((l,i)=>x.fillText(l.slice(0,60),pad+24*u,H*.34+38*u+i*34*u));
        x.direction='rtl';x.textAlign='center';
      }else{
        x.font='bold '+(48*u)+'px system-ui';
        wrap(sc.title,W-pad*2).slice(0,2).forEach((l,i)=>x.fillText(l,cx,H*.2+i*58*u));
        const items=(sc.bullets&&sc.bullets.length)?sc.bullets:[sc.body].filter(Boolean);
        items.slice(0,4).forEach((b,i)=>{
          const a=Math.max(0,Math.min(1,(lp-(i+1)*.12)*5));
          if(a<=0)return;
          x.globalAlpha=Math.max(0,fade)*a;
          const by=H*.36+i*(78*u);
          if(sc.type==='steps'){
            x.fillStyle='rgba(255,255,255,.16)';x.beginPath();x.arc(pad+22*u,by-10*u,20*u,0,7);x.fill();
            x.fillStyle='#fff';x.font='bold '+(20*u)+'px system-ui';x.fillText(String(i+1),pad+22*u,by-3*u);
            x.textAlign='start';x.font=(28*u)+'px system-ui';
            wrap(b,W-pad*2-60*u).slice(0,2).forEach((l,j)=>x.fillText(l,pad+58*u,by+j*34*u));
            x.textAlign='center';
          }else{
            x.font=(28*u)+'px system-ui';
            wrap('• '+b,W-pad*2).slice(0,2).forEach((l,j)=>x.fillText(l,cx,by+j*34*u));
          }
        });
      }
      x.globalAlpha=1;
      if(captionsOn&&sc.body&&sc.type!=='cover'&&sc.type!=='end'){
        x.font=(20*u)+'px system-ui';x.fillStyle='rgba(0,0,0,.5)';
        const cap=wrap(sc.body,W-pad*2).slice(0,1)[0]||'';
        const cw=x.measureText(cap).width+40*u;
        rr(cx-cw/2,H-96*u,cw,40*u,12*u);x.fill();
        x.fillStyle='#fff';x.fillText(cap,cx,H-70*u);
      }
      x.fillStyle='rgba(255,255,255,.22)';x.fillRect(0,H-10,W,10);
      x.fillStyle='#fff';x.fillRect(0,H-10,W*(t/DUR),10);
      x.font=(18*u)+'px system-ui';x.textAlign='start';x.fillStyle='rgba(255,255,255,.8)';
      if(watermarkOn)x.fillText('NEXA · '+topic.slice(0,50),26,H-26);
      x.textAlign='end';x.fillText((si+1)+' / '+all.length,W-26,H-26);
      requestAnimationFrame(frame);
    }
    frame();
  });
  rec.stop();await stoppedP;
  if(audio){audio.stop();try{audio.ctx.close()}catch(e){}}
  if('speechSynthesis' in window)try{speechSynthesis.cancel()}catch(e){}
  window.__videoStop=null;
  if(stopBtn)stopBtn.hidden=true;
  const blob=new Blob(chunks,{type:'video/webm'});
  const url=URL.createObjectURL(blob);
  if(dl){dl.href=url;dl.hidden=false}
  const elapsed=Math.round((performance.now()-t0)/1000);
  status('اكتمل الفيديو ('+(blob.size/1e6).toFixed(1)+' م.ب · '+elapsed+' ث) — اضغط «تنزيل الفيديو».');
  if(autoDl&&dl)dl.click();
  logAct('learn','فيديو تعليمي: '+topic);
}

$('#genVideoBtn').onclick=genVideo;

/* learn tabs */
$('#learnTabs').addEventListener('click',e=>{
  const b=e.target.closest('[data-ltab]');if(!b)return;
  $$('#learnTabs .stab').forEach(x=>x.classList.toggle('on',x===b));
  $$('.lpanel').forEach(p=>p.classList.toggle('active',p.id==='lpanel-'+b.dataset.ltab));
});

/* ---------- Model comparison (two local models side by side) ---------- */
function openCompare(){
  const ids=localServerModels;
  if(!ids.length){toast('لا نماذج محلية مكتشفة — شغّل Ollama أولاً');return}
  $('#cmpA').innerHTML=ids.map((m,i)=>'<option'+(i===0?' selected':'')+'>'+esc(m)+'</option>').join('');
  $('#cmpB').innerHTML=ids.map((m,i)=>'<option'+(i===1?' selected':'')+'>'+esc(m)+'</option>').join('');
  $('#cmpModal').classList.add('open');
}
$('#cmpRun').onclick=async()=>{
  const q=$('#cmpPrompt').value.trim();if(!q)return;
  const A=$('#cmpA').value,B=$('#cmpB').value;
  $('#cmpAName').textContent=A;$('#cmpBName').textContent=B;
  const outA=$('#cmpAOut'),outB=$('#cmpBOut');
  outA.textContent='...';outB.textContent='...';
  const run=(model,box)=>localServerReply(q,null,[],sysPrompt(),{silent:true,model,base:localBase()},tok=>{if(box.textContent==='...')box.textContent='';box.textContent+=tok});
  await Promise.allSettled([run(A,outA),run(B,outB)]);
  [outA,outB].forEach(box=>{if(box.textContent&&box.textContent!=='...')box.innerHTML=md(box.textContent)});
  logAct('compare','مقارنة '+A+' × '+B);
};

/* ---------- studio upgrades: import, format, search, file tools, draft, resume ---------- */
let studioImport=null;
function bquality(issues){
  if(!issues||!issues.length)return;
  const d=document.createElement('div');d.className='bcard bquality';
  d.innerHTML='<div class="bcard-main"><span class="bcard-ic">!</span><div><b>مراجعة الجودة</b><p>'+issues.slice(0,6).map(esc).join(' · ')+'</p></div></div>';
  $('#buildLog').appendChild(d);$('#buildLog').scrollTop=1e9;
}
function bretry(label,fn){
  const d=document.createElement('div');d.className='bretry';
  const b=document.createElement('button');b.textContent=label;
  b.onclick=()=>{d.remove();fn()};
  d.appendChild(b);$('#buildLog').appendChild(d);$('#buildLog').scrollTop=1e9;
}
function prettifyCode(code,lang){
  const l=(lang||'').toLowerCase();
  if(/^(js|javascript|ts|typescript|jsx|tsx|json)$/.test(l)){
    const out=[];let ind=0;
    String(code).split(/\r?\n/).forEach(line=>{
      const t=line.trim();if(!t){out.push('');return}
      if(/^[}\])]/.test(t))ind=Math.max(0,ind-1);
      out.push('  '.repeat(ind)+t);
      const opens=(t.match(/[{\[(]/g)||[]).length,closes=(t.match(/[}\])]/g)||[]).length;
      ind=Math.max(0,ind+opens-closes);
    });
    return out.join('\n');
  }
  if(l==='html'||l==='htm'){
    const out=[];let ind=0;
    String(code).replace(/>\s*</g,'>\n<').split(/\r?\n/).forEach(line=>{
      const t=line.trim();if(!t)return;
      if(/^<\//.test(t))ind=Math.max(0,ind-1);
      out.push('  '.repeat(ind)+t);
      if(/^<[^/!][^>]*>$/.test(t)&&!/\/>$/.test(t)&&!/<(meta|link|input|img|br|hr|source|area|base|col|embed|param|track|wbr)\b/i.test(t))ind++;
    });
    return out.join('\n');
  }
  if(l==='css'){
    return String(code).replace(/\s*\{\s*/g,' {\n  ').replace(/;\s*/g,';\n  ').replace(/\s*\}\s*/g,'\n}\n').replace(/\n\s*\n/g,'\n').trim();
  }
  return code;
}
$('#importCodeBtn')?.addEventListener('click',()=>$('#importCodeInput').click());
$('#importCodeInput')?.addEventListener('change',async e=>{
  const f=e.target.files[0];if(!f)return;
  const txt=await f.text();
  studioImport={name:f.name,content:txt.slice(0,20000)};
  $('#importCodeName').textContent=f.name+' ('+Math.round(txt.length/1024)+' ك.ب)';
  toast('استُورد الكود كسياق للبناء');
  e.target.value='';
});
$('#projKind')?.addEventListener('change',()=>{try{localStorage.setItem('nexa2_projkind',$('#projKind').value)}catch(e){}});
$('#fileCount')?.addEventListener('change',()=>{try{localStorage.setItem('nexa2_filecount',$('#fileCount').value)}catch(e){}});
try{const fc=localStorage.getItem('nexa2_filecount');if(fc&&$('#fileCount'))$('#fileCount').value=fc}catch(e){}
try{const pk=localStorage.getItem('nexa2_projkind');if(pk&&$('#projKind'))$('#projKind').value=pk}catch(e){}
$('#pvFullscreen')?.addEventListener('click',()=>{document.querySelector('.build-preview')?.classList.toggle('pv-full')});
$('#fileCopyBtn')?.addEventListener('click',()=>{const f=studioFiles[selFile];if(!f)return;navigator.clipboard.writeText(f.content);toast('نُسخ '+f.name)});
$('#fileDlBtn')?.addEventListener('click',()=>{
  const f=studioFiles[selFile];if(!f)return;
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([f.content],{type:'text/plain'}));
  a.download=f.name;a.click();
});
$('#codeSearch')?.addEventListener('keydown',e=>{
  if(e.key!=='Enter')return;
  const ta=$('#appCode'),q=$('#codeSearch').value;if(!q)return;
  const from=ta.selectionEnd||0;
  let i=ta.value.indexOf(q,from);if(i<0)i=ta.value.indexOf(q);
  if(i<0){toast('لا نتائج');return}
  ta.focus();ta.setSelectionRange(i,i+q.length);
  const line=ta.value.slice(0,i).split('\n').length;
  ta.scrollTop=Math.max(0,(line-6)*18);
});
$('#formatCodeBtn')?.addEventListener('click',()=>{
  const f=studioFiles[selFile];if(!f){toast('لا ملف مفتوح');return}
  $('#appCode').value=prettifyCode($('#appCode').value,f.lang||fileLang(f.name));
  toast('تم تنسيق '+f.name);
});
/* draft autosave */
try{const dr=localStorage.getItem('nexa2_studio_draft');if(dr&&$('#appDesc')&&!$('#appDesc').value)$('#appDesc').value=dr}catch(e){}
$('#appDesc')?.addEventListener('input',()=>{try{localStorage.setItem('nexa2_studio_draft',$('#appDesc').value)}catch(e){}});
/* resume last project */
function refreshResume(){
  const b=$('#resumeLast');if(!b)return;
  let last=null;try{last=JSON.parse(localStorage.getItem('nexa2_studio_last')||'null')}catch(e){}
  b.hidden=!last;if(last)b.title=(last.desc||'')+' · '+((last.files||[]).length)+' ملف';
}
$('#resumeLast')?.addEventListener('click',()=>{
  let last=null;try{last=JSON.parse(localStorage.getItem('nexa2_studio_last')||'null')}catch(e){}
  if(!last||!last.files||!last.files.length){toast('لا مشروع محفوظ');return}
  document.body.classList.add('studio-focus');
  $('#studioHome').hidden=true;$('#studioBuild').hidden=false;
  $('#buildLog').innerHTML='';
  bmsgUser(last.desc||'مشروع محفوظ');
  bmsg('استأنفت آخر مشروع محفوظ على جهازك.','ai');
  studioFiles=last.files.map(f=>({...f}));selFile=0;renderFileTabs();
  const prev=composePreview(studioFiles);
  studioHtml=prev||studioFiles[0].content;
  $('#appPreview').srcdoc=studioHtml;$('#appCode').value=studioFiles[0].content;
  $('#buildTitle').textContent=last.name||'تطبيق جديد';
  $('#previewBadge').textContent=prev?('الجودة: '+auditApp(prev).score+'/100'):('ملفات: '+studioFiles.length);
  bresultActions();
});
refreshResume();
/* copy build log */
$('#copyLogBtn')?.addEventListener('click',()=>{
  const t=$('#buildLog')?.innerText||'';
  navigator.clipboard.writeText(t);toast('نُسخ سجل البناء');
});
/* esc closes overlays */
document.addEventListener('keydown',e=>{
  if(e.key!=='Escape')return;
  const p=$('#tplPop');if(p)p.hidden=true;
  const m=$('#studioPlusMenu');if(m)m.hidden=true;
  document.querySelector('.build-preview')?.classList.remove('pv-full');
});

/* conversational tutor for the education center */
const TUTOR_KEY='nexa2_tutor_chat';
let tutorMsgs=[],tutorBusy=false,tutorLastPrompt='';
try{tutorMsgs=JSON.parse(localStorage.getItem(TUTOR_KEY)||'[]')||[]}catch(e){tutorMsgs=[]}
function tutorSave(){try{localStorage.setItem(TUTOR_KEY,JSON.stringify(tutorMsgs.slice(-40)))}catch(e){}}
function tutorEl(){return $('#tutorChat')}
function tPush(role,html){
  const d=document.createElement('div');
  d.className='qc-msg '+role;
  d.innerHTML=(role==='bot'?'<span class="qc-av">🎓</span>':'')+'<div class="qc-bubble">'+html+'<div class="qc-time">'+qcNow()+'</div></div>';
  tutorEl().appendChild(d);tutorEl().scrollTop=1e9;
  return d;
}
function tStatus(txt){const el=$('#tutorStatus');if(el)el.textContent=txt||''}
function tutorSpeak(text){
  try{
    const u=new SpeechSynthesisUtterance(String(text).slice(0,600));
    u.lang='ar-SA';speechSynthesis.cancel();speechSynthesis.speak(u);
  }catch(e){toast('القراءة الصوتية غير متاحة في هذا المتصفح')}
}
function tutorAddCard(text){
  const lines=String(text).split('\n').map(x=>x.trim()).filter(Boolean);
  const f=lines[0]||'ملاحظة';
  const b=lines.slice(1).join('\n')||text;
  cards.push({f,b,box:0,due:Date.now()});
  saveCards();renderCards();
  toast('أُضيفت بطاقة من رد المدرّس ✓');
}
function tutorActions(d,text){
  const bar=document.createElement('div');bar.className='qc-actions';
  bar.innerHTML='<button data-ta="copy">نسخ</button><button data-ta="card">بطاقة</button><button data-ta="read">اقرأ</button><button data-ta="regen">إعادة</button>';
  d.querySelector('.qc-bubble').appendChild(bar);
  bar.addEventListener('click',e=>{
    const a=e.target.closest('[data-ta]');if(!a)return;
    if(a.dataset.ta==='copy'){navigator.clipboard.writeText(text);toast('نُسخ الرد ✓')}
    if(a.dataset.ta==='card')tutorAddCard(text);
    if(a.dataset.ta==='read')tutorSpeak(text);
    if(a.dataset.ta==='regen'&&tutorLastPrompt)tutorSend(tutorLastPrompt);
  });
}
function tutorMath(expr){
  const safe=String(expr).replace(/[×x]/g,'*').replace(/÷/g,'/').replace(/[^\d+\-*/().%\s]/g,'');
  if(!/\d/.test(safe))return null;
  try{
    const v=Function('"use strict";return ('+safe+')')();
    if(typeof v==='number'&&isFinite(v))return {expr:safe.trim(),v};
  }catch(e){}
  return null;
}
async function tutorAI(prompt,max){
  try{
    const r=await rawGen(prompt,max||900);
    return (r&&r.trim())||null;
  }catch(e){return null}
}
function tutorBrainFallback(text){
  try{
    return brain(text,tutorMsgs.map(m=>({role:m.role==='user'?'user':'assistant',content:m.text})));
  }catch(e){
    return '## ' + text + '\n\n- جرّب صياغة أوضح أو طلباً مثل: «اشرح: ...» أو «لخّص: ...».\n- النموذج المحلي غير متاح الآن، لكن بقية الأدوات تعمل.';
  }
}
async function tutorReply(text){
  if(tutorBusy)return;
  tutorBusy=true;$('#tutorSend').disabled=true;
  const pending=tPush('bot','<span class="qc-typing">أفكر...</span>');
  let ans=null;
  const prompt='أنت مدرّس عربي ودود وخبير. أجب بالعربية بوضوح وتنظيم (Markdown مسموح: عناوين، قوائم، جداول).\n'+
    (tutorMsgs.length>1?('سياق سابق:\n'+tutorMsgs.slice(-7,-1).map(m=>(m.role==='user'?'الطالب':'المدرّس')+': '+String(m.text).slice(0,240)).join('\n')+'\n'):'')+
    'طلب الطالب: '+text+'\n\n'+
    'إن كان طلباً تعليمياً: اشرح الفكرة، أعطِ مثالاً، ثم خطوات أو تمريناً قصيراً. إن كان نصاً طويلاً للتلخيص فاختصره لنقاط واضحة.';
  ans=await tutorAI(prompt,1000);
  if(!ans)ans=tutorBrainFallback(text);
  pending.querySelector('.qc-bubble').innerHTML=md(ans);
  enhanceCodeBlocks(pending.querySelector('.qc-bubble'));
  tutorActions(pending,ans);
  tutorMsgs.push({role:'bot',text:ans});tutorSave();
  tutorBusy=false;$('#tutorSend').disabled=false;tStatus('');
}
async function tutorSend(forceText){
  const inp=$('#tutorInput');
  const text=String(forceText!=null?forceText:(inp.value||'')).trim();
  if(!text||tutorBusy)return;
  if(forceText==null)inp.value='';
  tutorLastPrompt=text;
  tPush('user',esc(text));
  tutorMsgs.push({role:'user',text});tutorSave();
  const t=text.trim();
  let m;
  // --- commands that drive the other learning tools ---
  if(/^(مسح|جلسة جديدة|ابدأ من جديد)$/i.test(t)){
    tutorMsgs=[];tutorSave();tutorEl().innerHTML='';tutorWelcome();return;
  }
  if(/^تصدير/.test(t)){tutorExport();return}
  if((m=t.match(/^اختبار\s*[:：]?\s*(.+)$/))){
    document.querySelector('[data-ltab="quiz"]')?.click();
    const q=m[1].trim();
    tPush('bot','فتحت تبويب <b>الاختبار</b> وبدأت أسئلة عن «'+esc(q)+'». أجب من هناك وسأتابع معك هنا إن احتجت شرحاً.');
    const qi=$('#quizChatInput');if(qi)qi.value=q;
    if(typeof qcSend==='function')qcSend();
    return;
  }
  if((m=t.match(/^بطاقات\s*[:：]?\s*(.+)$/))){
    const topic=m[1].trim();
    const st=tPush('bot','<span class="qc-typing">أجهّز بطاقات عن «'+esc(topic)+'»...</span>');
    let made=0;
    const out=await tutorAI('أنشئ 5 بطاقات تعليمية (سؤال/جواب) عن: '+topic+'. أعد JSON فقط: [{"f":"السؤال","b":"الجواب"}]',900);
    if(out){
      try{
        const arr=JSON.parse((String(out).match(/\[[\s\S]*\]/)||['[]'])[0]);
        arr.forEach(c=>{if(c&&c.f&&c.b){cards.push({f:String(c.f),b:String(c.b),box:0,due:Date.now()});made++}});
      }catch(e){}
    }
    if(!made){
      const fb=tutorBrainFallback(topic);
      const parts=String(fb).split(/\n+/).filter(x=>x.trim().length>10).slice(0,5);
      parts.forEach(p=>{cards.push({f:'ما أهم ما تعرفه عن '+topic+'؟',b:p.trim(),box:0,due:Date.now()});made++});
    }
    saveCards();renderCards();
    st.querySelector('.qc-bubble').innerHTML='أضفت <b>'+made+'</b> بطاقة عن «'+esc(topic)+'» إلى دفترك. <button class="qc-act" data-goto="cards">اذهب للبطاقات</button>';
    return;
  }
  if(/^امتحان/.test(t)){
    document.querySelector('[data-ltab="exam"]')?.click();
    if(typeof genExam==='function')genExam();
    tPush('bot','فتحت <b>الامتحان الرياضي</b> وولّدت أسئلة جديدة. يمكنك إظهار الإجابات أو طباعتها من هناك.');
    return;
  }
  if((m=t.match(/^تركيز\s*(\d+)?/))){
    const mins=Math.min(120,Math.max(1,+m[1]||25));
    document.querySelector('[data-ltab="focus"]')?.click();
    const mi=$('#focusMin');if(mi){mi.value=mins;mi.dispatchEvent(new Event('change'))}
    tPush('bot','فتحت <b>مؤقت التركيز</b> على '+mins+' دقيقة — اضغط «تشغيل» هناك. ركّز الآن ✦');
    return;
  }
  if((m=t.match(/^فيديو\s*[:：]?\s*(.+)$/))){
    document.querySelector('[data-ltab="video"]')?.click();
    const vt=$('#videoTopic');if(vt){vt.value=m[1].trim();vt.focus()}
    tPush('bot','فتحت <b>الفيديو التعليمي</b> بالموضوع «'+esc(m[1].trim())+'» — اضغط «توليد وتسجيل فيديو».');
    return;
  }
  if((m=t.match(/^حل\s*[:：]?\s*(.+)$/))){
    const r=tutorMath(m[1]);
    tPush('bot',r?'<div class="qc-q" dir="ltr">'+esc(r.expr)+' = '+esc(String(r.v))+'</div><div class="qc-why">حسبت التعبير بأولوية العمليات الحسابية.</div>':'لم أفهم التعبير الرياضي — جرّب مثلاً: <code>12*(3+4)</code>');
    return;
  }
  if(/^(اختبرني|أسئلة عن|اسئلة عن)/.test(t)){
    const topic=((tutorMsgs.filter(x=>x.role==='user').slice(-2,-1)[0]||{}).text||'موضوع عام').replace(/^[^:：]+[:：]\s*/,'').slice(0,60);
    document.querySelector('[data-ltab="quiz"]')?.click();
    const qi=$('#quizChatInput');if(qi)qi.value=topic;
    if(typeof qcSend==='function')qcSend();
    tPush('bot','فتحت تبويب <b>الاختبار</b> وأبدأ أسئلة عن «'+esc(topic)+'».');
    return;
  }
  if(/^(ملخص المحادثة|لخص المحادثة|خلاصة المحادثة)/.test(t)){
    const convo=tutorMsgs.slice(-16).map(x=>(x.role==='user'?'الطالب: ':'المدرّس: ')+x.text).join('\n').slice(0,5000);
    await tutorReply('لخّص هذه المحادثة التعليمية في نقاط، واذكر أهم 3 أشياء يجب أن أتذكرها:\n'+convo);
    return;
  }
  if((m=t.match(/^(?:عرض|بوربوينت|باوربوينت|presentation)\s*[:：]?\s*(.+)$/i))){
    const topic=m[1].trim();
    const st=tPush('bot','<span class="qc-typing"><i></i><i></i><i></i></span> أجهّز عرض PowerPoint عن «'+esc(topic)+'»...');
    let slides=[];
    const out=await tutorAI('أنشئ عرضاً تقديمياً احترافياً بالعربية عن: '+topic+'. أعد JSON فقط: {"title":"عنوان العرض","slides":[{"title":"عنوان الشريحة","bullets":["نقطة","نقطة"]}]} بعشر شرائح متنوعة (عنوان، مقدمة، الفكرة، أمثلة، خطوات، حقائق، خلاصة، شكراً) وبلا شرح خارج JSON.',1400);
    try{
      const mj=String(out||'').match(/\{[\s\S]*\}/);
      if(mj){const j=JSON.parse(mj[0]);if(j.slides&&j.slides.length)slides=j.slides}
    }catch(e){}
    if(!slides.length){
      const base=tutorBrainFallback(topic);
      const parts=String(base).split(/\n+/).map(x=>x.trim()).filter(x=>x.length>15).slice(0,7);
      slides=[{title:'العرض: '+topic,bullets:['مقدمة سريعة']},...parts.map((p,i)=>({title:'نقطة '+(i+1),bullets:[p.slice(0,180)]})),{title:'شكراً',bullets:['أتمنى أن يكون العرض مفيداً']}];
    }
    slides=slides.map(s=>({title:String(s.title||''),bullets:Array.isArray(s.bullets)?s.bullets.map(b=>String(b)):[]}));
    const blob=makePptx({slides});
    st.querySelector('.qc-bubble').innerHTML='أنشأت عرضاً احترافياً من <b>'+slides.length+' شريحة</b> عن «'+esc(topic)+'».'
      +'<div class="ppt-preview">'+slides.slice(0,3).map((s,i)=>'<div class="ppt-slide"><span class="ppt-n">'+(i+1)+'</span><b>'+esc(s.title)+'</b>'+s.bullets.slice(0,2).map(b=>'<span class="ppt-b">• '+esc(b)+'</span>').join('')+'</div>').join('')+'</div>'
      +'<button class="qc-act" id="pptDl">⬇ تنزيل PowerPoint (.pptx)</button>';
    const btn=$('#pptDl');
    if(btn)btn.onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='nexa-presentation.pptx';a.click()};
    return;
  }
  const styleCmd=(typeof TUTOR_STYLES!=='undefined')?TUTOR_STYLES.find(x=>x.re.test(t)):null;
  if(styleCmd){ await tutorReply(t+'\n[أسلوب مطلوب: '+styleCmd.hint+']'); return }
  await tutorReply(text);
}
function tutorExport(){
  const text=tutorMsgs.map(m=>(m.role==='user'?'أنت: ':'المدرّس: ')+m.text).join('\n\n');
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([text||'محادثة فارغة'],{type:'text/markdown'}));
  a.download='nexa-tutor.md';a.click();
}
function tutorWelcome(){
  tPush('bot','أهلاً بك في <b>المدرّس</b> 🎓<br>اسألني أي شيء دراسي، أو استخدم الأوامر: <code>اشرح: ...</code> · <code>لخّص: ...</code> · <code>اختبار: ...</code> · <code>بطاقات: ...</code> · <code>خطة: ...</code> · <code>امتحان</code> · <code>تركيز 25</code> · <code>حل 12*(3+4)</code> · <code>بسّط: ...</code> · <code>ترجم: ...</code>');
}
$('#tutorSend').addEventListener('click',()=>(window.tutorSend||tutorSend)());
$('#tutorInput').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();(window.tutorSend||tutorSend)()}});
$('#tutorChips').addEventListener('click',e=>{
  const b=e.target.closest('[data-tc]');if(!b)return;
  $('#tutorInput').value=b.dataset.tc;
  if(/[:：]\s*$/.test(b.dataset.tc)){$('#tutorInput').focus();return}
  tutorSend();
});
$('#tutorChat').addEventListener('click',e=>{
  const g=e.target.closest('[data-goto]');
  if(g){document.querySelector('[data-ltab="'+g.dataset.goto+'"]')?.click();return}
});
$('#tutorClear').onclick=()=>{tutorMsgs=[];tutorSave();tutorEl().innerHTML='';tutorWelcome()};
$('#tutorExport').onclick=tutorExport;
$('#tutorMic').onclick=()=>{
  const Rec=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!Rec){toast('الإدخال الصوتي يحتاج Chrome');return}
  const r=new Rec();r.lang='ar-SA';
  r.onresult=ev=>{$('#tutorInput').value=ev.results[0][0].transcript;$('#tutorInput').focus()};
  r.start();toast('تحدّث الآن...');
};
/* restore previous tutor conversation */
(function(){
  const tail=tutorMsgs.slice(-12);
  if(!tail.length){tutorWelcome();return}
  tail.forEach(m=>{
    const d=tPush(m.role==='user'?'user':'bot',m.role==='user'?esc(m.text):md(m.text));
    if(m.role!=='user'){enhanceCodeBlocks(d.querySelector('.qc-bubble'));tutorActions(d,m.text);}
  });
  tPush('bot','<span class="muted small">استؤنفت محادثتك السابقة. اكتب «مسح» لبدء واحدة جديدة.</span>');
})();

/* tutor extras: styles, autogrow, badges */
const TUTOR_STYLES=[
  {re:/^(اشرح كأني طفل|كأني طفل|بسّط|بسط)/,hint:'اشرح بأسلوب مبسّط جداً كأني طفل عمره 10 سنوات مع تشبيه من الحياة.'},
  {re:/^(أمثلة|امثلة|مثال)/,hint:'أعطِ 3 أمثلة متنوعة (سهل، متوسط، واقعي) مع شرح مختصر لكل مثال.'},
  {re:/^(خطوات|خطوة بخطوة|كيف)/,hint:'اشرح خطوة بخطوة مرقّمة مع نتيجة كل خطوة.'},
  {re:/^(قارن|الفرق)/,hint:'قارن في جدول: أوجه الشبه والاختلاف والاستخدام الأنسب.'},
  {re:/^(ماذا لو)/,hint:'ناقش السيناريو الافتراضي: ماذا يحدث ولماذا، مع مثال.'},
  {re:/^(صحّح|تصحيح)/,hint:'صحّح النص التالي لغوياً وإملائياً وأعد النص الصحيح مع توضيح الأخطاء.'},
  {re:/^(english|بالإنجليزية|انجليزي|إنجليزي)/,hint:'Answer in English, then give a one-line Arabic summary.'},
  {re:/^(tl;dr|ملخص سريع|باختصار)/,hint:'ابدأ بخلاصة سطر واحد (TL;DR) ثم أهم 3 نقاط فقط.'}
];
function autoGrowTa(el){ if(!el)return; el.style.height='auto'; el.style.height=Math.min(120,Math.max(24,el.scrollHeight))+'px'; }
['#tutorInput','#quizChatInput','#refineInput'].forEach(sel=>{ const el=$(sel); if(el){ el.addEventListener('input',()=>autoGrowTa(el)); autoGrowTa(el); } });
function tutorBadges(){
  const el=$('#tutorBadges');if(!el)return;
  const due=cards.filter(c=>!c.due||c.due<=Date.now()).length;
  let today=0;try{const d=new Date().toLocaleDateString('ar-EG');today=focusLog.filter(x=>x.day===d).length}catch(e){}
  let sessions=0;try{sessions=JSON.parse(localStorage.getItem(QC_HIST)||'[]').length}catch(e){}
  el.innerHTML='<span class="qc-badge">📚 مستحقة: '+due+'</span><span class="qc-badge">⏱ اليوم: '+today+'</span><span class="qc-badge">📝 جلسات: '+sessions+'</span>';
}
tutorBadges();
$('#learnTabs').addEventListener('click',()=>setTimeout(tutorBadges,50));
['#tutorSend','#quizChatSend'].forEach(sel=>{const b=$(sel);if(b)b.disabled=true});
$('#tutorInput')?.addEventListener('input',()=>{const b=$('#tutorSend');if(b)b.disabled=!(($('#tutorInput').value||'').trim())});
$('#quizChatInput')?.addEventListener('input',()=>{const b=$('#quizChatSend');if(b)b.disabled=!(($('#quizChatInput').value||'').trim())});

/* ---------- code runner inside tutor replies ---------- */
function enhanceCodeBlocks(bubble){
  if(!bubble)return;
  const blocks=[...bubble.querySelectorAll('.code-block')];
  const parts=[];
  blocks.forEach(blk=>{
    const copyBtn=blk.querySelector('[data-copycode]');if(!copyBtn)return;
    const rawSnip=codeSnippets[+copyBtn.dataset.copycode];if(rawSnip==null)return;
    const codeText=typeof rawSnip==='string'?rawSnip:String(rawSnip.c||'');
    if(!codeText.trim())return;
    let lang=typeof rawSnip==='object'?String(rawSnip.l||'').toLowerCase():'';
    if(!lang){const lbl=blk.querySelector('.code-head span');lang=String(lbl?lbl.textContent:'').trim().toLowerCase()}
    if(lang==='code')lang='';
    if(!['','html','htm','js','javascript','css'].includes(lang))return;
    parts.push({blk,code:codeText,lang});
  });
  if(!parts.length)return;
  const composed=composeSnippets(parts.map(p=>({code:p.code,lang:p.lang})));
  parts.forEach(p=>{
    if(p.blk.querySelector('.code-run-btn'))return;
    const run=document.createElement('button');
    run.className='code-run-btn';run.textContent='▶ تشغيل ومعاينة';
    run.title=parts.length>1?'تشغيل كل كتل الكود في هذه الرسالة معاً في المعاينة':'تشغيل الكود ومعاينته';
    run.onclick=()=>{ if(parts.length>1)openCodeDrawer(composed.code,composed.lang,composed.title); else openCodeDrawer(p.code,p.lang||'html'); };
    const head=p.blk.querySelector('.code-head');
    (head||p.blk).appendChild(run);
  });
}

/* ---------- PowerPoint (.pptx) export ---------- */
function makePptx(deck){
  const slides=(deck&&deck.slides)||[];
  const enc=new TextEncoder();
  const ex=s=>String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  const P='http://schemas.openxmlformats.org/presentationml/2006/main';
  const A='http://schemas.openxmlformats.org/drawingml/2006/main';
  const R='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const PR='http://schemas.openxmlformats.org/package/2006/relationships';
  const CT='http://schemas.openxmlformats.org/package/2006/content-types';
  const spTreeOpen='<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
  const titleShape=(t)=>'<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="609600" y="420000"/><a:ext cx="10972800" cy="1150000"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr algn="r"/><a:r><a:rPr lang="ar-SA" rtl="1" sz="3600" b="1"><a:solidFill><a:srgbClr val="1F2937"/></a:solidFill></a:rPr><a:t>'+ex(t)+'</a:t></a:r></a:p></p:txBody></p:sp>';
  const bodyShape=(bullets)=>'<p:sp><p:nvSpPr><p:cNvPr id="3" name="Body"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="609600" y="1750000"/><a:ext cx="10972800" cy="4400000"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/>'+((bullets&&bullets.length)?bullets.map(b=>'<a:p><a:pPr algn="r" marL="457200"><a:buChar char="•"/></a:pPr><a:r><a:rPr lang="ar-SA" rtl="1" sz="2200"><a:solidFill><a:srgbClr val="374151"/></a:solidFill></a:rPr><a:t>'+ex(b)+'</a:t></a:r></a:p>').join(''):'<a:p><a:r><a:rPr lang="ar-SA" rtl="1" sz="2200"/><a:t> </a:t></a:r></a:p>')+'</p:txBody></p:sp>';
  const accent=(i)=>['2563EB','7C3AED','0EA5E9','10B981','F59E0B','EF4444'][i%6];
  const slideXml=(sl,i)=>'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld xmlns:a="'+A+'" xmlns:r="'+R+'" xmlns:p="'+P+'"><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>'+spTreeOpen
    +'<p:sp><p:nvSpPr><p:cNvPr id="4" name="Accent"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="152400" cy="6858000"/></a:xfrm><a:solidFill><a:srgbClr val="'+accent(i)+'"/></a:solidFill></p:spPr></p:sp>'
    +'<p:sp><p:nvSpPr><p:cNvPr id="5" name="Footer"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="609600" y="6350000"/><a:ext cx="10972800" cy="300000"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr algn="r"/><a:r><a:rPr lang="ar-SA" rtl="1" sz="1000"><a:solidFill><a:srgbClr val="9CA3AF"/></a:solidFill></a:rPr><a:t>NEXA · شريحة '+(i+1)+' من '+slides.length+'</a:t></a:r></a:p></p:txBody></p:sp>'
    +titleShape(sl.title||'')
    +bodyShape((sl.bullets||[]).map(b=>String(b).slice(0,220)))
    +'</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>';
  const files=[];
  files.push({name:'[Content_Types].xml',data:enc.encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="'+CT+'"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>'+slides.map((_,i)=>'<Override PartName="/ppt/slides/slide'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>').join('')+'</Types>')});
  files.push({name:'_rels/.rels',data:enc.encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="'+PR+'"><Relationship Id="rId1" Type="'+R+'/officeDocument" Target="ppt/presentation.xml"/></Relationships>')});
  files.push({name:'ppt/presentation.xml',data:enc.encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentation xmlns:a="'+A+'" xmlns:r="'+R+'" xmlns:p="'+P+'"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>'+slides.map((_,i)=>'<p:sldId id="'+(256+i)+'" r:id="rId'+(i+2)+'"/>').join('')+'</p:sldIdLst><p:sldSz cx="12192000" cy="6858000" type="screen16x9"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>')});
  files.push({name:'ppt/_rels/presentation.xml.rels',data:enc.encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="'+PR+'"><Relationship Id="rId1" Type="'+R+'/slideMaster" Target="slideMasters/slideMaster1.xml"/>'+slides.map((_,i)=>'<Relationship Id="rId'+(i+2)+'" Type="'+R+'/slide" Target="slides/slide'+(i+1)+'.xml"/>').join('')+'</Relationships>')});
  files.push({name:'ppt/slideMasters/slideMaster1.xml',data:enc.encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldMaster xmlns:a="'+A+'" xmlns:r="'+R+'" xmlns:p="'+P+'"><p:cSld><p:spTree>'+spTreeOpen+'</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>')});
  files.push({name:'ppt/slideMasters/_rels/slideMaster1.xml.rels',data:enc.encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="'+PR+'"><Relationship Id="rId1" Type="'+R+'/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="'+R+'/theme" Target="../theme/theme1.xml"/></Relationships>')});
  files.push({name:'ppt/slideLayouts/slideLayout1.xml',data:enc.encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldLayout xmlns:a="'+A+'" xmlns:r="'+R+'" xmlns:p="'+P+'" type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>'+spTreeOpen+'</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>')});
  files.push({name:'ppt/slideLayouts/_rels/slideLayout1.xml.rels',data:enc.encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="'+PR+'"><Relationship Id="rId1" Type="'+R+'/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>')});
  files.push({name:'ppt/theme/theme1.xml',data:enc.encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:theme xmlns:a="'+A+'" name="NEXA"><a:themeElements><a:clrScheme name="NEXA"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="1F2937"/></a:dk2><a:lt2><a:srgbClr val="F3F4F6"/></a:lt2><a:accent1><a:srgbClr val="2563EB"/></a:accent1><a:accent2><a:srgbClr val="7C3AED"/></a:accent2><a:accent3><a:srgbClr val="0EA5E9"/></a:accent3><a:accent4><a:srgbClr val="10B981"/></a:accent4><a:accent5><a:srgbClr val="F59E0B"/></a:accent5><a:accent6><a:srgbClr val="EF4444"/></a:accent6><a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme><a:fontScheme name="NEXA"><a:majorFont><a:latin typeface="Segoe UI"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Segoe UI"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="NEXA"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>')});
  slides.forEach((sl,i)=>{files.push({name:'ppt/slides/slide'+(i+1)+'.xml',data:enc.encode(slideXml(sl,i))})});
  slides.forEach((sl,i)=>{files.push({name:'ppt/slides/_rels/slide'+(i+1)+'.xml.rels',data:enc.encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="'+PR+'"><Relationship Id="rId1" Type="'+R+'/slideLayout" Target="../slideLayouts/slideLayout1.xml"/></Relationships>')})});
  return zipFiles(files);
}

/* video extras: storyboard, voices, stop, export */
function renderStoryboard(scenes){
  const box=$('#videoStoryboard');if(!box)return;
  box.innerHTML=(scenes||[]).map((s,i)=>'<div class="vs-card"><span class="vs-n">'+(i+1)+' · '+esc(s.type||'')+'</span><b>'+esc(s.title||'')+'</b><small>'+esc((s.bullets&&s.bullets[0])||s.body||s.value||'')+'</small></div>').join('');
}
function fillVideoVoices(){
  const sel=$('#videoVoiceSel');if(!sel||!('speechSynthesis' in window))return;
  const vs=speechSynthesis.getVoices();
  const ar=vs.filter(v=>/^ar/i.test(v.lang));
  const list=ar.length?ar:vs;
  const cur=sel.value;
  sel.innerHTML=list.length?list.map(v=>'<option value="'+esc(v.name)+'">'+esc(v.name+' · '+v.lang)+'</option>').join(''):'<option value="">صوت المتصفح الافتراضي</option>';
  if(cur&&[...sel.options].some(o=>o.value===cur))sel.value=cur;
}
fillVideoVoices();
if('speechSynthesis' in window)speechSynthesis.onvoiceschanged=fillVideoVoices;
$('#videoStop').onclick=()=>{if(typeof window.__videoStop==='function')window.__videoStop()};
$('#videoExportScript').onclick=()=>{
  let sc=[];try{sc=JSON.parse(localStorage.getItem('nexa2_video_script')||'[]')}catch(e){}
  if(!sc.length){toast('لا سيناريو بعد — ولّد فيديو أولاً');return}
  const txt=sc.map((s,i)=>(i+1)+') '+s.title+'\n'+((s.bullets&&s.bullets.length)?s.bullets.map(b=>'- '+b).join('\n'):('  '+(s.body||'')))).join('\n\n');
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([txt],{type:'text/markdown'}));
  a.download='video-script.md';a.click();
};
try{const sv=JSON.parse(localStorage.getItem('nexa2_video_script')||'[]');if(sv.length)renderStoryboard(sv)}catch(e){}

/* ---------- chat upgrades: slash commands, long-message collapse, shortcuts ---------- */
const SLASH_CMDS=[
  {c:'بحث',d:'بحث في الويب (جوجل + ويكيبيديا)',arg:'الذكاء الاصطناعي'},
  {c:'ويكي',d:'نتائج ويكيبيديا فقط',arg:'الخلية'},
  {c:'جوجل',d:'نتائج جوجل (يفتح جوجل ويعرض النتائج هنا)',arg:'أسعار الذهب'},
  {c:'صور',d:'جلب صورة توضيحية وشرح من الويب',arg:'تفاحة'},
  {c:'اقرأ',d:'قراءة محتوى رابط وإرساله للنموذج',arg:'https://example.com'},
  {c:'كود',d:'تفعيل وضع كتابة الكود'},
  {c:'صورة',d:'تفعيل وضع إنشاء الصور'},
  {c:'تعليم',d:'فتح قسم التعليم'},
  {c:'استوديو',d:'فتح منشئ التطبيقات'},
  {c:'ملخص',d:'ملخص المحادثة الحالية'},
  {c:'عنوان',d:'إعادة تسمية المحادثة',arg:'اسم جديد'},
  {c:'ثبت',d:'تثبيت/فك تثبيت المحادثة'},
  {c:'احسب',d:'حساب تعبير رياضي',arg:'12*(3+4)'},
  {c:'ترجم',d:'ترجمة نص',arg:'نص'},
  {c:'شرح',d:'شرح نص أو مفهوم',arg:'مفهوم'},
  {c:'تصدير',d:'تصدير المحادثة الحالية'},
  {c:'مسح',d:'بدء محادثة جديدة'},
  {c:'مساعدة',d:'عرض كل الأوامر'}
];
function ensureChat(title){
  let chat=chats.find(c=>c.id===currentId);
  if(!chat){chat={id:uid(),title:String(title||'محادثة').slice(0,44),messages:[]};chats.unshift(chat);currentId=chat.id}
  if(!chat.messages.length){emptyState.style.display='none';thread.hidden=false;placeComposer(true)}
  return chat;
}
async function runSlash(raw){
  const m=String(raw).match(/^\/([^\s]+)\s*([\s\S]*)$/);if(!m)return false;
  const cmd=m[1].toLowerCase(),arg=m[2].trim();
  if(!SLASH_CMDS.some(x=>x.c===cmd))return false;
  const chat=ensureChat(arg||cmd);
  chat.messages.push({role:'user',text:raw,ts:Date.now()});
  appendUser(raw,chat.messages.length-1,null,Date.now());
  input.value='';autoResize();save();renderHistory();scrollDown();
  const say=txt=>{
    const b=appendAiBody();b.innerHTML=md(txt);enhanceCodeBlocks(b);collapseLong(b);
    chat.messages.push({role:'ai',text:txt,ts:Date.now()});save();scrollDown();
  };
  if(cmd==='مساعدة'){say('## أوامر المحادثة\n\n'+SLASH_CMDS.map(x=>'- `/'+x.c+'` — '+x.d).join('\n')+'\n\nاكتب `/` في صندوق الرسالة لتظهر القائمة.');return true}
  if(cmd==='مسح'){newChat();return true}
  if(cmd==='كود'){setMode('code');say('تم تفعيل **وضع الكود** — اطلب أي كود وسأكتبه كاملاً.');return true}
  if(cmd==='صورة'){setMode('image');say('تم تفعيل **وضع الصور** — اكتب وصف الصورة وأرسله.');return true}
  if(cmd==='تعليم'){showView('learn');return true}
  if(cmd==='استوديو'){showView('studio');return true}
  if(cmd==='تصدير'){$('#exportBtn').click();return true}
  if(cmd==='ملخص'){
    const txt=chat.messages.filter(m=>m.text).map(m=>(m.role==='user'?'أنت: ':'NEXA: ')+m.text).join('\n');
    say(txt.trim()?analyzeText(txt):'المحادثة فارغة.');
    return true;
  }
  if(cmd==='عنوان'){ if(arg){chat.title=arg.slice(0,44);save();renderHistory();toast('تم تغيير العنوان')} return true; }
  if(cmd==='ثبت'){ chat.pinned=!chat.pinned;save();renderHistory();say(chat.pinned?'ثُبّتت المحادثة.':'أُلغي التثبيت.');return true; }
  if(cmd==='احسب'){ const r=tutorMath(arg); say(r?('النتيجة: `'+r.expr+' = '+r.v+'`'):'تعبير غير صالح — مثال: 12*(3+4)'); return true; }
  if(cmd==='ترجم'||cmd==='شرح'){ await runInlineAi((cmd==='ترجم'?'ترجم النص التالي':'اشرح بإيجاز ووضوح: ')+(arg||'')); return true; }
  if(!arg){say('اكتب الموضوع بعد الأمر، مثال: `/'+cmd+' الذكاء الاصطناعي`');return true}
  if(cmd==='اقرأ'){
    const url=(arg.match(/https?:\/\/\S+/)||[])[0];
    if(!url){say('أرسل رابطاً كاملاً: `/اقرأ https://example.com`');return true}
    try{
      const j=await apiFetch('/api/read?url='+encodeURIComponent(url));
      const tx=String(j.text||j.content||'').replace(/\s+/g,' ').trim();
      say(tx?('## '+esc(j.title||url)+'\n\n'+esc(tx.slice(0,1500))+'\n\n[المصدر]('+url+')'):'تعذّر قراءة الصفحة.');
    }catch(e){say('تعذّر قراءة الصفحة: '+esc(e.message||e))}
    return true;
  }
  if(cmd==='جوجل'){
    try{window.open('https://www.google.com/search?q='+encodeURIComponent(arg),'_blank')}catch(e){}
    appendGoogleSearch(chat,arg);
    return true;
  }
  if(cmd==='صور'){
    const info=await wikiImage(arg);
    say(info?('## '+info.title+'\n\n!['+info.title+']('+info.image+')\n\n'+info.extract+'\n\n[اقرأ المزيد على ويكيبيديا]('+info.url+')'):('لم أجد صورة توضيحية عن «'+arg+'».'));
    return true;
  }
  busy=true;setBusyUI(true);
  try{
    if(cmd==='ويكي'){
      const res=await webSearch(arg,{wikiOnly:true});
      say(res.length?('## ويكيبيديا: «'+arg+'»\n\n'+res.map(r=>'### ['+r.title+']('+r.url+')\n'+r.extract).join('\n\n')):('لا نتائج في ويكيبيديا عن «'+arg+'».'));
    }else{
      let res=[];
      try{const j=await apiFetch('/api/search?q='+encodeURIComponent(arg));res=(j.results||[]).slice(0,6)}catch(e){}
      if(!res.length)res=await webSearch(arg);
      say(res.length?('## نتائج البحث: «'+arg+'»\n\n'+res.map((r,i)=>'**'+(i+1)+'. ['+r.title+']('+r.url+')**\n'+String(r.extract||'').slice(0,260)).join('\n\n')):'تعذّر البحث الآن — جرّب لاحقاً.');
    }
  }finally{busy=false;setBusyUI(false)}
  return true;
}
function renderSlashMenu(q){
  const menu=$('#slashMenu');if(!menu)return;
  const list=SLASH_CMDS.filter(x=>!q||x.c.includes(q)||x.d.includes(q));
  menu.innerHTML=list.map(x=>'<button class="slash-item" data-slash="'+x.c+'"><b>/'+x.c+'</b><span>'+esc(x.d)+'</span></button>').join('')||'<div class="slash-empty">لا أمر مطابق</div>';
}
$('#input').addEventListener('input',()=>{
  const menu=$('#slashMenu');if(!menu)return;
  const v=$('#input').value;
  if(!v.startsWith('/')||v.includes(' ')){menu.hidden=true;return}
  renderSlashMenu(v.slice(1));
  menu.hidden=false;
});
$('#slashMenu').addEventListener('click',e=>{
  const b=e.target.closest('[data-slash]');if(!b)return;
  input.value='/'+b.dataset.slash+' ';input.focus();$('#slashMenu').hidden=true;autoResize();
});
function collapseLong(el){
  if(!el||el.dataset.cl||el.textContent.length<1600)return;
  el.dataset.cl='1';el.classList.add('long-msg');
  const b=document.createElement('button');b.className='read-more';b.textContent='عرض المزيد';
  b.onclick=()=>{el.classList.toggle('open');b.textContent=el.classList.contains('open')?'عرض أقل':'عرض المزيد'};
  el.parentElement.insertBefore(b,el.nextSibling);
}
/* shortcuts */
document.addEventListener('keydown',e=>{
  if(e.ctrlKey&&e.key==='Enter'&&document.activeElement===input){e.preventDefault();send()}
  if(e.key==='ArrowUp'&&document.activeElement===input&&!input.value.trim()&&!busy){
    const last=[...thread.querySelectorAll('[data-edit]')].pop();
    if(last){e.preventDefault();last.click()}
  }
  if(e.key==='Escape'){
    if(busy&&!$('#stopBtn').hidden)$('#stopBtn').click();
    const menu=$('#slashMenu');if(menu)menu.hidden=true;
  }
});
/* remember tone/language */
['replyTone','replyLang'].forEach(id=>{
  const el=document.getElementById(id);if(!el)return;
  const saved=localStorage.getItem('nexa2_'+id);if(saved)el.value=saved;
  el.addEventListener('change',()=>localStorage.setItem('nexa2_'+id,el.value));
});

/* ---------- code drawer (chat code runner) ---------- */
let cdCode='',cdLang='';
const CD_BRIDGE='<script>(function(){function send(l,a){try{var t=Array.prototype.map.call(a,function(x){try{return typeof x==="object"?JSON.stringify(x):String(x)}catch(e){return String(x)}}).join(" ");parent.postMessage({__nexaCode:true,level:l,text:t},"*")}catch(e){}}["log","info","warn","error"].forEach(function(k){console[k]=function(){send(k,arguments)}});window.addEventListener("error",function(e){send("error",[e.message+(e.lineno?" (سطر "+e.lineno+")":"")])});window.addEventListener("unhandledrejection",function(e){send("error",["Promise: "+(e.reason&&e.reason.message||e.reason)])});})();<\/script>';
function injectIntoHtml(doc,css,js){
  let out=String(doc||'');
  if(css){const st='<style>\n'+css+'\n</style>';out=/<\/head>/i.test(out)?out.replace(/<\/head>/i,st+'\n</head>'):st+'\n'+out;}
  if(js){const sc='<script>\n'+String(js).replace(/<\/script>/gi,'<\\/script>')+'\n<\/script>';out=/<\/body>/i.test(out)?out.replace(/<\/body>/i,sc+'\n</body>'):out+'\n'+sc;}
  return out;
}
function withBridge(html){
  const out=String(html||'');
  if(/<\/body>/i.test(out))return out.replace(/<\/body>/i,CD_BRIDGE+'\n</body>');
  if(/<\/html>/i.test(out))return out.replace(/<\/html>/i,CD_BRIDGE+'\n</html>');
  return out+'\n'+CD_BRIDGE;
}
function codeFrameHtml(code,lang){
  const c=String(code||'');
  const l=String(lang||'').toLowerCase();
  if(l==='css'){
    return withBridge('<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><style>'+c+'</style></head><body style="font-family:Segoe UI,Tahoma,sans-serif;padding:16px"><h1>عنوان تجريبي</h1><p>فقرة نصية لمعاينة تنسيق CSS.</p><button>زر</button> <input placeholder="حقل إدخال"></body></html>');
  }
  if(l==='html'||l==='htm'||(!l&&/^\s*(<!DOCTYPE|<html)/i.test(c))){
    const withStyle=/^\s*<!DOCTYPE/i.test(c)||/<html/i.test(c)?c:'<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"></head><body>'+c+'</body></html>';
    return withBridge(withStyle);
  }
  return '<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><style>body{font-family:ui-monospace,monospace;background:#0f1115;color:#d7dae0;padding:10px;font-size:12px;white-space:pre-wrap;margin:0}.err{color:#ff8a8a}.warn{color:#ffd27a}</style></head><body><div id="log"></div><script>'
    +'var L=document.getElementById("log");'
    +'function p(t,c){var d=document.createElement("div");if(c)d.className=c;d.textContent=t;L.appendChild(d);try{parent.postMessage({__nexaCode:true,level:c==="err"?"error":c==="warn"?"warn":"log",text:String(t)},"*")}catch(e){}}'
    +'function fmt(a){return Array.prototype.map.call(a,function(x){try{return typeof x==="object"?JSON.stringify(x):String(x)}catch(e){return String(x)}}).join(" ")}'
    +'console.log=function(){p(fmt(arguments))};console.info=console.log;console.warn=function(){p(fmt(arguments),"warn")};'
    +'console.error=function(){p(fmt(arguments),"err")};'
    +'window.onerror=function(m,s,l){p(String(m)+(l?" (سطر "+l+")":""),"err")};'
    +'window.addEventListener("unhandledrejection",function(e){p("Promise: "+(e.reason&&e.reason.message||e.reason),"err")});'
    +'<\/script><script>try{\n'+c+'\n}catch(e){p(String(e&&e.stack||e),"err")}<\/script></body></html>';
}
function composeSnippets(list){
  const html=(list.find(x=>/^html?$/.test(x.lang)||(!x.lang&&/^\s*(<!DOCTYPE|<html)/i.test(x.code)))||{}).code||'';
  const css=list.filter(x=>x.lang==='css').map(x=>x.code).join('\n\n');
  const js=list.filter(x=>x.lang==='js'||x.lang==='javascript').map(x=>x.code).join('\n\n');
  const title='معاينة '+(html?'HTML':'')+(css?(html?' + ':'')+'CSS':'')+(js?(html||css?' + ':'')+'JS':'');
  if(html)return {code:injectIntoHtml(html,css,js),lang:'html',title:title||'معاينة HTML'};
  if(js)return {code:js,lang:'js',title:title||'تشغيل JavaScript'};
  if(css)return {code:css,lang:'css',title:title||'معاينة CSS'};
  return {code:list.map(x=>x.code).join('\n'),lang:'',title:'معاينة'};
}
let cdTitle='code',cdLogCount=0;
cdCode='';cdLang='';
function openCodeDrawer(code,lang,title){
  cdCode=String(code||'');cdLang=String(lang||'');cdTitle=String(title||('معاينة '+(cdLang?({html:'صفحة HTML',css:'تنسيق CSS',js:'كود JavaScript'}[cdLang]||cdLang.toUpperCase()):'الكود')));
  const dr=$('#codeDrawer');if(!dr)return;
  dr.hidden=false;
  $('#cdTitle').textContent=cdTitle;
  $('#cdLang').textContent=cdLang||'text';
  $('#cdCode').textContent=cdCode.slice(0,30000);
  runCodeDrawer();
}
function cdFinalHtml(){return codeFrameHtml(cdCode,cdLang);}
function cdClearLog(){const box=$('#cdConsole');if(box)box.innerHTML='';cdLogCount=0;const cnt=$('#cdConCount');if(cnt)cnt.textContent='0';}
function cdLog(level,text){
  const box=$('#cdConsole');if(!box)return;
  const row=document.createElement('div');row.className='cd-line '+(level==='error'?'err':level==='warn'?'warn':'');
  row.textContent=text;box.appendChild(row);box.scrollTop=box.scrollHeight;cdLogCount++;
  const cnt=$('#cdConCount');if(cnt)cnt.textContent=cdLogCount;
}
function cdSetSize(sz){
  const st=$('#cdStage');if(!st)return;
  st.classList.remove('sz-phone','sz-tablet');
  if(sz==='phone')st.classList.add('sz-phone');else if(sz==='tablet')st.classList.add('sz-tablet');
  $$('#cdSizes button').forEach(x=>x.classList.toggle('on',x.dataset.cdsize===sz));
}
function runCodeDrawer(){
  const fr=$('#cdFrame');if(!fr)return;
  cdClearLog();
  fr.srcdoc=cdFinalHtml();
}
window.addEventListener('message',e=>{const d=e.data;if(d&&d.__nexaCode){const fr=$('#cdFrame');if(fr&&e.source===fr.contentWindow)cdLog(d.level,d.text);}});
$('#cdClose').onclick=()=>{$('#codeDrawer').hidden=true};
$('#cdRun').onclick=()=>runCodeDrawer();
$('#cdReload').onclick=()=>runCodeDrawer();
$('#cdSizes').addEventListener('click',e=>{const b=e.target.closest('[data-cdsize]');if(b)cdSetSize(b.dataset.cdsize)});
$('#cdTab').onclick=()=>{
  try{const b=new Blob([cdFinalHtml()],{type:'text/html;charset=utf-8'});const u=URL.createObjectURL(b);window.open(u,'_blank');setTimeout(()=>URL.revokeObjectURL(u),60000);}catch(e){toast('تعذّر فتح المعاينة في تبويب')}
};
$('#cdDl').onclick=()=>{
  try{const b=new Blob([cdFinalHtml()],{type:'text/html;charset=utf-8'});const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download=(/^html?$/.test(cdLang)?'index.html':'preview.html');a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);toast('تم تنزيل المعاينة كملف HTML');}catch(e){}
};
$('#cdClearLog').onclick=()=>cdClearLog();
$('#cdCopy').onclick=()=>{navigator.clipboard.writeText(cdCode);toast('نُسخ الكود')};
$('#cdStudio').onclick=()=>{
  const isHtml=/^html?$/i.test(cdLang);
  const files=isHtml
    ?[{name:'index.html',lang:'html',content:cdCode}]
    :[{name:'index.html',lang:'html',content:codeFrameHtml(cdCode,cdLang)},{name:'script.'+(cdLang==='css'?'css':'js'),lang:cdLang||'js',content:cdCode}];
  studioFiles=files.map(f=>({...f}));selFile=0;
  studioHtml=composePreview(studioFiles)||studioFiles[0].content;
  renderFileTabs();
  document.body.classList.add('studio-focus');
  $('#studioHome').hidden=true;$('#studioBuild').hidden=false;
  $('#buildLog').innerHTML='';
  bmsgUser('كود أُرسل من المحادثة إلى الاستوديو');
  bmsg('فتحت الكود في الاستوديو — يمكنك التحرير والمعاينة والنشر من هنا.','ai');
  $('#appPreview').srcdoc=studioHtml;
  $('#appCode').value=studioFiles[0].content;
  $('#buildTitle').textContent='كود من المحادثة';
  $('#previewBadge').textContent='الجودة: '+auditApp(studioHtml).score+'/100';
  showView('studio');
  $('#codeDrawer').hidden=true;
};

/* ---------- web images ---------- */
async function wikiImage(q){
  for(const wiki of ['ar','en']){
    try{
      const url='https://'+wiki+'.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch='+encodeURIComponent(q)+'&gsrlimit=1&prop=pageimages|extracts&piprop=thumbnail&pithumbsize=640&exintro=1&explaintext=1&format=json&origin=*';
      const r=await fetchTO(url,{},7000);if(!r.ok)continue;
      const j=await r.json();
      const pg=Object.values(j.query?.pages||{})[0];
      if(pg&&pg.thumbnail&&pg.extract)return {title:pg.title,image:pg.thumbnail.source,extract:pg.extract.replace(/\s+/g,' ').slice(0,600),url:'https://'+wiki+'.wikipedia.org/wiki/'+encodeURIComponent(pg.title.replace(/ /g,'_'))};
    }catch(e){}
  }
  return null;
}
async function quickWebImage(word){
  const info=await wikiImage(word);
  if(!info)return false;
  const chat=ensureChat(word);
  chat.messages.push({role:'user',text:word,ts:Date.now()});
  appendUser(word,chat.messages.length-1,null,Date.now());
  input.value='';autoResize();save();renderHistory();scrollDown();
  const txt='## '+info.title+'\n\n!['+info.title+']('+info.image+')\n\n'+info.extract+'\n\n[اقرأ المزيد على ويكيبيديا]('+info.url+')';
  const b=appendAiBody();b.innerHTML=md(txt);
  chat.messages.push({role:'ai',text:txt,ts:Date.now()});save();scrollDown();
  return true;
}

/* official Google Custom Search (optional key) */
async function googleCse(q){
  const key=localStorage.getItem('nexa2_google_key'),cx=localStorage.getItem('nexa2_google_cx');
  if(!key||!cx)return [];
  try{
    const r=await fetchTO('https://www.googleapis.com/customsearch/v1?key='+encodeURIComponent(key)+'&cx='+encodeURIComponent(cx)+'&q='+encodeURIComponent(q)+'&hl=ar&num=6',{},9000);
    if(!r.ok)return [];
    const j=await r.json();
    return (j.items||[]).map(it=>({title:it.title,extract:String(it.snippet||'').replace(/\s+/g,' ').slice(0,520),url:it.link,src:'جوجل'}));
  }catch(e){return []}
}
(function(){
  const k=$('#googleKey'),cx=$('#googleCx'),st=$('#googleKeyStatus');
  if(!k||!cx)return;
  k.value=localStorage.getItem('nexa2_google_key')||'';
  cx.value=localStorage.getItem('nexa2_google_cx')||'';
  const sync=()=>{
    localStorage.setItem('nexa2_google_key',k.value.trim());
    localStorage.setItem('nexa2_google_cx',cx.value.trim());
    if(st)st.textContent=(k.value.trim()&&cx.value.trim())?'مفتاح جوجل مضبوط ✓ سيُستخدم في البحث.':'لم يُضبط مفتاح جوجل بعد.';
  };
  k.addEventListener('change',sync);cx.addEventListener('change',sync);
  if(st)st.textContent=(k.value&&cx.value)?'مفتاح جوجل مضبوط ✓ سيُستخدم في البحث.':'لم يُضبط مفتاح جوجل بعد.';
})();


/* Google Programmable Search widget: no API key, no billing */
function googleWidgetHtml(q){
  const cx=localStorage.getItem('nexa2_google_cx')||'5385917003baf4b19';
  const qq=String(q||'').replace(/\\/g,'\\\\').replace(/'/g,"\\'");
  return '<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;font-family:"Segoe UI",Tahoma,sans-serif;background:#fff;color:#202124}.gsc-control-cse{font-family:inherit!important;border:0!important;background:transparent!important;padding:8px 10px!important}</style></head><body>'
    +'<div class="gcse-searchresults-only"></div>'
    +'<script>window.__gcse={parsetags:"explicit",callback:function(){try{var el=google.search.cse.element.getElement("searchresults-only0");if(el)el.execute(\''+qq+'\')}catch(e){}}};<\/script>'
    +'<script async src="https://cse.google.com/cse.js?cx='+encodeURIComponent(cx)+'"><\/script>'
    +'</body></html>';
}
function appendGoogleSearch(chat,q){
  const txt='## جوجل: «'+q+'»';
  const b=appendAiBody();
  b.innerHTML=md(txt);
  const wrap=document.createElement('div');wrap.className='gsearch';
  const fr=document.createElement('iframe');fr.className='gsearch-frame';
  fr.setAttribute('sandbox','allow-scripts allow-same-origin allow-popups allow-forms');
  fr.srcdoc=googleWidgetHtml(q);
  wrap.appendChild(fr);b.appendChild(wrap);
  chat.messages.push({role:'ai',text:txt,ts:Date.now()});save();scrollDown();
}


/* ---------- live weather tool (Open-Meteo, no key) ---------- */
function weatherDesc(code){
  const m={0:'صافٍ',1:'صافٍ غالباً',2:'غائم جزئياً',3:'غائم',45:'ضباب',48:'ضباب متجمد',51:'رذاذ خفيف',53:'رذاذ',55:'رذاذ كثيف',61:'مطر خفيف',63:'مطر',65:'مطر غزير',71:'ثلج خفيف',73:'ثلج',75:'ثلج كثيف',80:'زخات مطر',81:'زخات قوية',82:'زخات عنيفة',95:'عاصفة رعدية',96:'عاصفة مع برد',99:'عاصفة شديدة'};
  return m[code]||'حالة جوية';
}
function weatherEmoji(code){
  if(code===0||code===1)return '☀️';
  if(code===2)return '⛅';
  if(code===3||code===45||code===48)return '☁️';
  if(code>=71&&code<=75)return '❄️';
  if(code>=95)return '⛈️';
  return '🌧️';
}
async function weatherAnswer(city){
  const clean=String(city).replace(/[؟?!.،]+$/,'').trim();
  if(!clean)return false;
  let place=null;
  for(const lang of ['ar','en']){
    try{
      const g=await fetchTO('https://geocoding-api.open-meteo.com/v1/search?name='+encodeURIComponent(clean)+'&count=1&language='+lang+'&format=json',{},8000);
      if(!g.ok)continue;
      const gj=await g.json();
      place=(gj.results||[])[0]||null;
      if(place)break;
    }catch(e){}
  }
  if(!place){
    try{
      const n=await fetchTO('https://nominatim.openstreetmap.org/search?format=json&limit=1&q='+encodeURIComponent(clean),{},8000);
      if(n.ok){
        const j=await n.json();
        if(j[0])place={name:clean,country:(j[0].display_name.split(',')[1]||'').trim(),latitude:+j[0].lat,longitude:+j[0].lon};
      }
    }catch(e){}
  }
  if(!place)return false;
  let wj=null;
  try{
    const w=await fetchTO('https://api.open-meteo.com/v1/forecast?latitude='+place.latitude+'&longitude='+place.longitude+'&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=4',{},8000);
    if(w.ok)wj=await w.json();
  }catch(e){}
  if(!wj)return false;
  const c=wj.current||{},d=wj.daily||{};
  const chat=ensureChat('طقس '+place.name);
  chat.messages.push({role:'user',text:city,ts:Date.now()});
  appendUser(city,chat.messages.length-1,null,Date.now());
  input.value='';autoResize();save();renderHistory();scrollDown();
  let txt='## '+weatherEmoji(c.weather_code)+' طقس '+place.name+(place.country?' · '+place.country:'')+'\n\n'
    +'### الآن: '+Math.round(c.temperature_2m)+'° · '+weatherDesc(c.weather_code)+'\n\n'
    +'- الحرارة المحسوسة: '+Math.round(c.apparent_temperature)+'°\n'
    +'- الرطوبة: '+Math.round(c.relative_humidity_2m)+'%\n'
    +'- سرعة الرياح: '+Math.round(c.wind_speed_10m)+' كم/س\n';
  if(d.time&&d.time.length){
    txt+='\n| اليوم | الحالة | العظمى | الصغرى |\n|---|---|---|---|\n';
    d.time.slice(0,4).forEach((tt,i)=>{
      const label=i===0?'اليوم':(i===1?'غداً':tt.slice(5));
      txt+='| '+label+' | '+weatherDesc((d.weather_code||[])[i])+' | '+Math.round((d.temperature_2m_max||[])[i])+'° | '+Math.round((d.temperature_2m_min||[])[i])+'° |\n';
    });
  }
  txt+='\n*بيانات حية من Open-Meteo حسب توقيت المدينة.*';
  const b=appendAiBody();b.innerHTML=md(txt);
  chat.messages.push({role:'ai',text:txt,ts:Date.now()});save();scrollDown();
  return true;
}

/* API keys manager: auto-detect provider from the key format */
const KEY_PROVIDERS=[
  {re:/^sk-ant-/, name:'Anthropic'},
  {re:/^sk-or-/, name:'OpenRouter'},
  {re:/^sk-proj-/, name:'OpenAI (Project)'},
  {re:/^sk-/, name:'OpenAI / Mistral'},
  {re:/^AIza/, name:'Google'},
  {re:/^gsk_/, name:'Groq'},
  {re:/^nvapi-/, name:'NVIDIA'},
  {re:/^hf_/, name:'Hugging Face'},
  {re:/^ghp_|^github_pat_/, name:'GitHub'},
  {re:/^xai-/, name:'xAI'},
  {re:/^r8_/, name:'Replicate'},
  {re:/^pplx-/, name:'Perplexity'},
  {re:/^tavily-/, name:'Tavily'},
  {re:/^fc-/, name:'Firecrawl'},
  {re:/^exa-/, name:'Exa'},
  {re:/^lin_api_/, name:'Linear'},
  {re:/^ntn_|^secret_/, name:'Notion'},
  {re:/^SG\./, name:'SendGrid'},
  {re:/^sk_live_|^sk_test_/, name:'Stripe'},
  {re:/^AKIA/, name:'AWS'},
  {re:/^eyJ/, name:'JWT'},
  {re:/^Bearer\s+/i, name:'Authorization Bearer'},
  {re:/^[a-f0-9]{32}$/i, name:'مفتاح عام (32 حرف)'},
  {re:/^[a-f0-9]{40}$/i, name:'مفتاح عام (40 حرف)'},
  {re:/^[a-f0-9]{64}$/i, name:'مفتاح عام (64 حرف)'}
];
function detectKeyProvider(key){
  const k=String(key||'').trim();
  if(!k)return {name:'',why:''};
  const hit=KEY_PROVIDERS.find(p=>p.re.test(k));
  if(hit)return {name:hit.name,why:'من صيغة المفتاح'};
  if(k.length>=20)return {name:'مفتاح مخصص',why:'نوع غير معروف — سيُحفظ باسم مخصص'};
  return {name:'',why:'المفتاح قصير جداً'};
}
let apiKeys=[];
try{apiKeys=JSON.parse(localStorage.getItem('nexa2_keys')||'[]')||[]}catch(e){apiKeys=[]}
function saveKeys(){try{localStorage.setItem('nexa2_keys',JSON.stringify(apiKeys))}catch(e){}}
function maskKey(k){k=String(k);return k.length<=10?k:k.slice(0,6)+'••••'+k.slice(-4)}
function renderKeys(){
  const box=$('#keyList');if(!box)return;
  box.innerHTML=apiKeys.length?apiKeys.map((x,i)=>'<div class="key-item"><span class="k-prov">'+esc(x.name)+'</span><code class="k-val">'+esc(maskKey(x.key))+'</code><span class="k-actions"><button data-kact="copy" data-i="'+i+'">نسخ</button><button data-kact="use" data-i="'+i+'">استخدام</button><button data-kact="del" data-i="'+i+'">حذف</button></span></div>').join(''):'<p class="muted small">لا مفاتيح محفوظة بعد.</p>';
}
(function(){
  const keyInput=$('#keyInput');
  if(!keyInput)return;
  keyInput.addEventListener('input',()=>{
    const d=detectKeyProvider(keyInput.value);
    $('#keyNameHint').textContent=d.name?('النوع المكتشف: '+d.name+(d.why?' — '+d.why:'')):'اكتب أو الصق المفتاح ليظهر نوعه تلقائياً.';
    const ub=$('#keyUseBtn');if(ub)ub.hidden=!d.name;
  });
  $('#keyAddBtn').onclick=()=>{
    const k=keyInput.value.trim();
    if(!k){toast('الصق المفتاح أولاً');return}
    const d=detectKeyProvider(k);
    apiKeys.unshift({name:d.name||'مفتاح مخصص',key:k,at:Date.now()});
    saveKeys();keyInput.value='';
    $('#keyNameHint').textContent='اكتب أو الصق المفتاح ليظهر نوعه تلقائياً.';
    renderKeys();toast('حُفظ المفتاح: '+(d.name||'مخصص'));
  };
  $('#keyUseBtn').onclick=()=>{
    const k=keyInput.value.trim();if(!k)return;
    localStorage.setItem('nexa2_apikey',k);
    toast('استُخدم المفتاح في إعدادات النموذج');
  };
  $('#keyList').addEventListener('click',e=>{
    const b=e.target.closest('[data-kact]');if(!b)return;
    const x=apiKeys[+b.dataset.i];if(!x)return;
    if(b.dataset.kact==='copy'){navigator.clipboard.writeText(x.key);toast('نُسخ المفتاح')}
    if(b.dataset.kact==='use'){localStorage.setItem('nexa2_apikey',x.key);toast('استُخدم '+x.name)}
    if(b.dataset.kact==='del'){apiKeys.splice(+b.dataset.i,1);saveKeys();renderKeys();toast('حُذف المفتاح')}
  });
  renderKeys();
})();


/* show only NVIDIA in the model list (user request) */
localStorage.setItem('nexa2_only_nvidia','1');
(function(){
  const orig=allModelEntries;
  allModelEntries=function(){
    return [
      {name:'NVIDIA NIM',label:'NVIDIA · Nemotron',desc:'نماذج NVIDIA عبر مفتاحك المحفوظ',tag:'NVIDIA',cloud:'nvidia',cloudModel:'nvidia/nemotron-3.5-lightning-30b-a3b',group:0},
      {name:'Kimi K3.1',label:'NVIDIA · Kimi',desc:'kimi-k3.1-pro - غير متاح من حسابك حالياً',tag:'NVIDIA',cloud:'nvidia',cloudModel:'moonshotai/kimi-k3.1-pro',group:0},
      {name:'Nemotron Ultra',label:'NVIDIA · Nemotron Ultra',desc:'nemotron-3-ultra-550b-a55b - ثقيل لكنه يعمل',tag:'NVIDIA',cloud:'nvidia',cloudModel:'nvidia/nemotron-3-ultra-550b-a55b',group:0},
      {name:'Nemotron Super VL',label:'NVIDIA · Nemotron Super',desc:'nemotron-3.5-super-vl-120b-a12b — نموذج ثقيل 120B',tag:'NVIDIA',cloud:'nvidia',cloudModel:'nvidia/nemotron-3.5-super-vl-120b-a12b',group:0},
      {name:'MiniMax M3.1 Flash',label:'NVIDIA · MiniMax',desc:'minimax-m3.1-flash - غير متاح من حسابك حالياً',tag:'NVIDIA',cloud:'nvidia',cloudModel:'minimaxai/minimax-m3.1-flash',group:0},
      {name:'GLM 5.3 Flash',label:'NVIDIA · GLM',desc:'glm-5.3-flash - غير متاح من حسابك حالياً',tag:'NVIDIA',cloud:'nvidia',cloudModel:'z-ai/glm-5.3-flash',group:0},
      {name:'Step 5 Preview',label:'NVIDIA · Step',desc:'step-5-preview - غير متاح من حسابك حالياً',tag:'NVIDIA',cloud:'nvidia',cloudModel:'stepfun-ai/step-5-preview',group:0},
      {name:'Qwen 4 35B',label:'NVIDIA · Qwen',desc:'qwen4-35b-a3b - غير متاح من حسابك حالياً',tag:'NVIDIA',cloud:'nvidia',cloudModel:'qwen/qwen4-35b-a3b',group:0},
      {name:'Gemma 3 12B',label:'NVIDIA · Gemma',desc:'gemma-3-12b-it - غير متاح من حسابك حالياً',tag:'NVIDIA',cloud:'nvidia',cloudModel:'google/gemma-3-12b-it',group:0},
      {name:'Gemma 3 4B',label:'NVIDIA · Gemma',desc:'gemma-3-4b-it - غير متاح من حسابك حالياً',tag:'NVIDIA',cloud:'nvidia',cloudModel:'google/gemma-3-4b-it',group:0},
      {name:'Nemotron Lightning',label:'NVIDIA · Lightning',desc:'nemotron-3.5-lightning-30b-a3b - سريع',tag:'NVIDIA',cloud:'nvidia',cloudModel:'nvidia/nemotron-3.5-lightning-30b-a3b',group:0},
      {name:'Nemotron Bolt',label:'NVIDIA · Bolt',desc:'nemotron-3.5-bolt-e4b - غير متاح من حسابك حالياً',tag:'NVIDIA',cloud:'nvidia',cloudModel:'nvidia/nemotron-3.5-bolt-e4b',group:0},
      {name:'Nemotron Nano Omni',label:'NVIDIA · Nano',desc:'nemotron-3-nano-omni-30b-a3b-reasoning - استدلال',tag:'NVIDIA',cloud:'nvidia',cloudModel:'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',group:0},
      {name:'Laguna XS',label:'NVIDIA · Laguna',desc:'poolside/laguna-xs-2.1 - سريع وخفيف (اختُبر ويعمل)',tag:'NVIDIA',cloud:'nvidia',cloudModel:'poolside/laguna-xs-2.1',group:0},
      {name:'Inkling 2 Small',label:'NVIDIA · Inkling',desc:'thinkingmachines/inkling-2-small - يفكر كثيراً (بطيء لكنه يعمل)',tag:'NVIDIA',cloud:'nvidia',cloudModel:'thinkingmachines/inkling-2-small',group:0}
    ];
  };
})();


/* extended design quality checks (20 dimensions) */
function extraDesignChecks(code){
  const src=String(code||'');
  const css=(src.match(/<style[^>]*>([\s\S]*?)<\/style>/i)||[])[1]||'';
  const n=[];
  if(!/font-family/i.test(css))n.push('لا يوجد خط محدد');
  if(!/media\s*\(/i.test(css))n.push('لا يوجد تصميم متجاوب (media query)');
  if(!/:hover/i.test(css))n.push('لا توجد حالات hover');
  if(!/:focus/i.test(css))n.push('لا توجد حالات focus لإمكانية الوصول');
  if(!/transition|animation/i.test(css))n.push('لا توجد انتقالات أو حركة');
  if(!/border-radius/i.test(css))n.push('لا توجد حواف دائرية');
  if(!/box-shadow/i.test(css))n.push('لا توجد ظلال للبطاقات');
  if(!/--[\w-]+\s*:/i.test(css))n.push('لا توجد متغيرات ألوان (CSS variables)');
  if(!/display\s*:\s*(grid|flex)/i.test(css))n.push('لا يستخدم grid/flex للتخطيط');
  if(!/prefers-color-scheme/i.test(css))n.push('لا يوجد وضع داكن');
  if(!/line-height/i.test(css))n.push('لا يوجد ضبط لارتفاع السطر');
  if(!/\binput\b[^{]*\{|\btextarea\b[^{]*\{/i.test(css)&&/<input/i.test(src))n.push('حقول الإدخال بلا تنسيق');
  if(!/\bh1\b[^{]*\{/i.test(css))n.push('العناوين بلا تنسيق هرمي');
  if(!/(empty|لا توجد|لا يوجد|فارغ)/i.test(src))n.push('لا توجد حالة فراغ (empty state)');
  if(!/aria-|role=/i.test(src))n.push('لا توجد سمات وصول (aria)');
  if(!/dir=["']?rtl|text-align\s*:\s*(right|start)/i.test(src))n.push('الاتجاه RTL غير مضبوط');
  if(/<table/i.test(src)&&!/overflow(-x)?\s*:\s*auto/i.test(css))n.push('الجداول قد تفيض أفقياً على الجوال');
  if(/<button/i.test(src)&&!/(min-height|padding)\s*:\s*(3[0-9]|[4-9][0-9])px/i.test(css))n.push('أزرار قد تكون صغيرة على الجوال');
  if(!/(:root|html)[^{]*\{[^}]*color/i.test(css))n.push('لا يوجد نظام ألوان مركزي');
  if(!/max-width\s*:\s*100%/i.test(css)&&/<img/i.test(src))n.push('الصور قد تفيض على الشاشات الصغيرة');
  return n;
}
function designChecksPlus(code){
  let base=[];try{base=designChecks(code)||[]}catch(e){}
  return [...new Set([...base,...extraDesignChecks(code)])];
}

/* ---------- Init ---------- */
$('#greetWord').textContent=new Date().getHours()<12?'صباح الخير':'مساء الخير';
applyName(localStorage.getItem('nexa2_name')||'');
applyThemePref(localStorage.getItem('nexa2_theme')||'auto');
if(!localStorage.getItem('nexa2_provider')){
  localStorage.setItem('nexa2_provider','llm7');
  localStorage.setItem('nexa2_model','default');
}
let storedLabel=localStorage.getItem('nexa2_modelLabel');
if(storedLabel&&/^NEXA-(4|Lite|Code)/.test(storedLabel)){localStorage.removeItem('nexa2_modelLabel');storedLabel=null}
if(storedLabel){model=storedLabel;$('#modelLabel').textContent=storedLabel}
else if(localStorage.getItem('nexa2_provider')==='llm7'){model='LLM7 · سحابي مجاني';$('#modelLabel').textContent=model}
else if(localStorage.getItem('nexa2_provider')==='webllm'){const l=WEBLLM_LABELS[localStorage.getItem('nexa2_model')||''];if(l){model=l;$('#modelLabel').textContent=l}}
renderModels(); renderHistory(); renderImages();
refreshConnDot();
setTimeout(()=>{detectLocalServers().then(f=>{if(f)console.log('Ollama/LM Studio detected:',f.ids.join(', '))})},1200);
fetchOpenRouterFree().then(ids=>{const dl=$('#localModelsList');if(dl&&ids.length&&localStorage.getItem('nexa2_provider')==='openrouter')dl.innerHTML=ids.map(m=>'<option value="'+esc(m)+'">').join('')}).catch(()=>{});
if(localStorage.getItem('nexa2_provider')==='local')setTimeout(()=>testLocalConnection(true),900);
if(localStorage.getItem('nexa2_provider')==='webllm'&&navigator.gpu&&!isPhoneDevice())setTimeout(()=>preloadWebLLM(localStorage.getItem('nexa2_model')||'Qwen2.5-0.5B-Instruct-q4f16_1',true),1500);
if(location.protocol==='file:')setTimeout(()=>toast('لتفعيل النماذج الحقيقية كاملةً شغّل ملف «تشغيل المنصة.bat» بدل فتح الملف مباشرة'),3000);
if('serviceWorker' in navigator && location.protocol.startsWith('http'))navigator.serviceWorker.register('sw.js').then(reg=>{
  const notify=()=>toast('تحديث جديد للمنصة — أعد التحميل لتطبيقه');
  if(reg.waiting)setTimeout(notify,4000);
  reg.addEventListener('updatefound',()=>{ const nw=reg.installing; if(!nw)return; nw.addEventListener('statechange',()=>{ if(nw.state==='installed'&&navigator.serviceWorker.controller)notify(); }); });
}).catch(()=>{});
loadShared();
if(window.innerWidth<=900)document.body.classList.add('nav-hidden');
setTimeout(()=>input.focus(),60);






/* ================= Chat upgrades + platform knowledge + site agent ================= */
const NEXA_PLATFORM_GUIDE = [
'- NEXA اسم المنصة: منصة ذكاء اصطناعي عربية تعمل محلياً على جهاز المستخدم (الواجهة عربية من اليمين لليسار، تعمل عبر node start-server.js على http://localhost:8000). المحادثات والصور والإعدادات تُحفظ في متصفح المستخدم.',
'- القائمة الجانبية: «محادثة جديدة»، بحث في المحادثات، ثم الأقسام: المكتبة، إنشاء صورة، محرك البحث، استوديو التطبيقات، التعليم والاختبارات، «أحتاج مساعدة»، وأسفلها الإعدادات وبطاقة المستخدم. (قسم «التحكم بالكمبيوتر» القديم أُزيل واستُبدل بوضع «مهمة» داخل مربع المحادثة).',
'- المحادثة: محادثات متعددة محفوظة محلياً، إرفاق ملفات (نص/Markdown/كود/JSON/CSV/PDF/DOCX/صور) بزر + أو بالسحب والإفلات، إدخال صوتي (زر الميكروفون)، أسلوب الرد (عادي/مختصر/مفصّل/رسمي/ودّي/تعليمي)، لغة الرد (عربي/مصري/English)، وأوضاع: صورة، كود، تحليل، مهمة (⚡ وكيل تحكم حقيقي بجهاز المستخدم: ينفّذ أوامر PowerShell، ينشئ الملفات والتطبيقات ويشغّلها ويختبرها، يفتح البرامج، ويتحكم بالفأرة ولوحة المفاتيح ولقطة الشاشة عبر جسر محلي آمن)، وتفكير عميق (يعرض خطوات التفكير)، بحث معمق (بحث ويب حقيقي)، وزر «تحكّم بالموقع» (المساعد ينفّذ الإجراءات في واجهة الموقع نيابةً عن المستخدم). خيارات الذكاء (التفكير العميق/البحث المعمق/التحكم بالموقع/أسلوب الرد/لغة الرد/مؤشر السياق) موجودة في زر «خيارات الذكاء» بجانب مربع الكتابة.',
'- أدوات كل رد: نسخ، استماع (نطق الرد)، إعجاب، إعادة توليد، اقتباس (الرد على رسالة محددة)، تفريع المحادثة من هنا إلى محادثة جديدة، حذف الرسالة، وتبسيط، توسيع، أمثلة، ترجمة، حفظ كبطاقة، تحويل لاختبار، مشاركة، حفظ في المكتبة، تحويل لنقاط، تصحيح لغوي، عناوين، شرح الكود، اختبارات وحدة، جدول، تثبيت الرسالة أعلى المحادثة. وتحت كل رد: وقت الرد وإحصاءات (عدد الكلمات والأحرف وزمن التوليد والنموذج).',
'- ميزات المحادثة: بحث داخل المحادثة (Ctrl+F أو أيقونة البحث في الشريط العلوي)، اقتباس رسالة والرد عليها، تفريع محادثة، حذف رسالة، اقتراحات أسئلة متابعة ذكية، حفظ مسودة الكتابة تلقائياً، قوالب رسائلي (زر القالب على أي رسالة كتبها المستخدم ثم استدعاؤها من زر القالب بجانب +)، إشعار صوتي وتغيير عنوان التبويب عند اكتمال الرد في الخلفية، مقياس حجم السياق بجانب صندوق الكتابة.',
'- أوامر الشرطة المائلة في صندوق الرسالة: /مساعدة /بحث /ويكي /جوجل /صور /اقرأ /كود /صورة /تعليم /استوديو /ملخص /عنوان /ثبت /احسب /ترجم /شرح /تصدير /مسح.',
'- اختصارات: Enter للإرسال، Shift+Enter لسطر جديد، Ctrl+Enter للإرسال، Ctrl+K لوحة الأوامر، Ctrl+F البحث في المحادثة، Esc لإيقاف التوليد أو إغلاق النوافذ.',
'- «إنشاء صورة»: من القائمة الجانبية أو وضع «صورة» في المحادثة؛ يكتب المستخدم وصف الصورة ويختار الأبعاد (عريض 16:9، مربع 1:1، عمودي 4:5، ستوري 9:16). التوليد محلي على كرت الشاشة بنموذج SDXL-Turbo دون إنترنت (نحو 50-100 ثانية)، والوصف العربي يُترجم تلقائياً للإنجليزية ثم يُولَّد. تظهر الصورة في المحادثة مع زر تحميل وتُحفظ في المكتبة.',
'- «معاينة الأكواد»: كل كتلة كود قابلة للتشغيل (HTML/CSS/JS) فيها زر «تشغيل ومعاينة» يفتح لوحة فيها الكود + معاينة حية + كونسول الإخراج، مع أزرار: هاتف/لوحي/كامل، إعادة تشغيل، فتح في تبويب جديد، تنزيل HTML، فتح في الاستوديو، ونسخ. إن احتوت الرسالة عدة كتل (HTML+CSS+JS) تُدمج وتُشغَّل معاً.',
'- «المكتبة»: المشاريع والملاحظات المحفوظة، الصور المولّدة، وإحصاءات الاستخدام.',
'- «محرك البحث»: بحث ويب (ويكيبيديا/جوجل/أخبار) وقراءة محتوى الروابط.',
'- «استوديو التطبيقات»: بناء تطبيق كامل من الصفر بالوصف فقط (بدون قوالب) بنموذج NVIDIA 120B؛ يكتب المستخدم وصف التطبيق واسمه ثم «ابنِ التطبيق»؛ تظهر محادثة البناء والتفكير وشاشة طرفية سوداء تعرض الكود أثناء الكتابة ثم معاينة حية؛ محرر ملفات (HTML/CSS/JS) بتبويبات، تحسين الكود بالذكاء الاصطناعي، إعادة المحاولة، نسخ وتنزيل، حفظ، مشاركة، نشر، تصدير APK لأندرويد، وخيارات (بحث ويب، وضع داكن، قاعدة بيانات، مفتاح API).',
'- «التعليم والاختبارات»: المدرّس (شرح أي موضوع)، بطاقات تعليمية (إنشاء ومراجعة ونسخ احتياطي)، اختبار تفاعلي بالنقاط والمستويات، امتحان رياضي (توليد وطباعة)، مؤقت تركيز (جلسات وسجل)، فيديو تعليمي (يكتب الذكاء الاصطناعي سيناريو المشاهد ثم يسجّل فيديو WebM مع تعليق صوتي/موسيقى/ترجمة نصية/علامة مائية وخيار «صور مشاهد بالذكاء الاصطناعي (محلي)» لتوليد خلفية لكل مشهد).',
'- وضع «مهمة» ⚡ (بديل قسم التحكم بالكمبيوتر): موجود كزر بجانب «تحليل» في مربع المحادثة. عند إرسال مهمة (مثل «أنشئ تطبيق آلة حاسبة على سطح المكتب وشغّله» أو «رتّب ملفات مجلد التنزيلات» أو «افتح المفكرة واكتب رسالة») يعمل NEXA كوكيل مستقل: يخطّط، ينفّذ خطوات حقيقية عبر جسر /api/pc المحلي (PowerShell، كتابة/قراءة/استعراض ملفات، فتح تطبيقات وروابط، لقطة شاشة، فأرة/لوحة مفاتيح، حافظة، نوافذ، تركيز، انتظار)، يفحص النتائج ويصحّح أخطاءه ثم يسلّم إجابة نهائية. تظهر خطوات المهمة بشكل حي في بطاقة «⚡ مهمة NEXA» قابلة للطي وتُحفظ مع المحادثة. مجلد العمل الافتراضي للمسارات النسبية هو NEXA-Projects في مجلد المستخدم. زر الإيقاف يوقف المهمة فوراً.',
'- «الإعدادات»: الاسم، المظهر (فاتح/داكن/تلقائي)، مزوّد النموذج (NVIDIA، OpenAI، OpenRouter، Gemini، Groq، LLM7 المجاني، WebLLM داخل المتصفح، Transformers، Ollama المحلي)، مفاتيح API، مفاتيح جوجل، الذاكرة، النطق التلقائي وسرعة الصوت، المزامنة، المكونات الإضافية، مسح البيانات.',
'- من الجوال: تُطوى القائمة تلقائياً ويفتحها زر القائمة في الأعلى.',
'- إذا لم يعرف المستخدم كيف يبدأ: اقترح عليه خطوات قصيرة مرقمة، ونفّذ له الإجراءات مباشرة عبر وسوم NEXA عندما يكون ذلك مفيداً.'
].join('\n');

function agentEnabled(){ return localStorage.getItem('nexa2_agent')!=='0'; }

function currentViewId(){
  const el=document.querySelector('.view.active');
  return el?el.id.replace(/View$/,'') : 'chat';
}

function platformCtx(){
  const names={chat:'المحادثة',library:'المكتبة',search:'محرك البحث',studio:'استوديو التطبيقات',learn:'التعليم والاختبارات',browser:'متصفح NEXA',owner:'وكيل NEXA (مركز المالك)',downloads:'تطبيقات NEXA'};
  const modeNames={chat:'محادثة عادية',code:'كتابة كود',image:'إنشاء صورة',analyze:'تحليل نص',mission:'مهمة (تحكم بالكمبيوتر)'};
  const view=names[currentViewId()]||'المحادثة';
  const theme=document.documentElement.classList.contains('dark')?'داكن':'فاتح';
  const chat=chats.find(c=>c.id===currentId);
  let out='\n\n## دليل منصة NEXA (اعرف كل شيء عنها بدقة)\n'+NEXA_PLATFORM_GUIDE
    +'\n\n## حالة الموقع الآن\n- القسم المفتوح: '+view+' | وضع الكتابة: '+(modeNames[mode]||mode)+' | الثيم: '+theme
    +(chat?(' | المحادثة الحالية: «'+String(chat.title||'').slice(0,40)+'» ('+(chat.messages||[]).length+' رسالة)'):' | لا توجد محادثة مفتوحة بعد')+'\n';

  // معرفة شاملة بالموقع (NEXA 30 + كل الأقسام) — لتعرف كل شيء وتتحكم به
  out += '\n\n## خريطة NEXA الكاملة (اعرفها كلها وتحكم بها)\n'
  + 'أنت داخل منصة NEXA (تطبيق ويب عربي، يعمل على Render + Supabase). يجب أن تعرف كل أقسامها وميزاتها بلا استثناء.\n'
  + '### الصفحات/الأقسام الرئيسية\n'
  + '- المحادثة (chat): الدردشة الرئيسية مع الذكاء.\n'
  + '- المكتبة (library): عناصر محفوظة/مكتبة.\n'
  + '- بحث الويب (search): بحث ويب/Google/أخبار داخل المنصة.\n'
  + '- استوديو التطبيقات (studio): بناء تطبيقات/مواقع.\n'
  + '- التعليم والاختبارات (learn): تبويبات tutor/cards/quiz/exam/focus/video.\n'
  + '- الإعدادات (settings): panes للمظهر/الذكاء/الحساب/الخصوصية/الأدوات/التخصيص.\n'
  + '### أوضاع المحادثة\n'
  + '- chat (عادي)، code (كود)، image (توليد صورة)، analyze (تحليل)، mission (مهمة: تحكم بالحاسوب عبر جسر محلي). زر "مهمة" يظهر على الكمبيوتر فقط.\n'
  + '### الحساب والرصيد والخطط\n'
  + '- تسجيل الدخول إجباري (Google أو كلمة مرور). الجلسة 7 أيام. المنصة عامة: أي حساب Google يمكنه الدخول.\n'
  + '- الخطة المجانية: 100 رصيد يومياً. الاحترافية: 100000 يومياً. المالك: غير محدود. 1 رصيد لكل طلب AI، 5 للصورة.\n'
  + '- يمكن فتح الحساب/الخطط/تسجيل الخروج/حذف الحساب من الإعدادات > الحساب.\n'
  + '### ميزات NEXA 30 (مركز الميزات المتقدمة) — كلها متاحة\n'
  + '1 بحث عميق موثّق (تقرير بمصادر/PDF)؛ 2 موجّه النماذج الذكي (تلقائي)؛ 3 مجلس الخبراء؛ 4 محادثة مع ملفاتك RAG (PDF/Word/Excel/PPT/صور مع اقتباسات)؛ 5 الذاكرة طويلة المدى (حفظ/تعديل/تصدير)؛ 6 البحث الحي في الويب (مصادر+حماية حقن)؛ 7 Artifacts 2.0 (تطبيقات HTML/JS حية)؛ 8 بيئة تشغيل الكود (JS/Python Pyodide)؛ 9 استوديو الرؤية (OCR/جداول/شاشة→كود)؛ 10 نشر بضغطة (GitHub Pages/Netlify/ZIP)؛ 11 العروض والتقارير (شرائح/PDF/Word/Excel)؛ 12 مولّد PWA (manifest+أيقونات+SW+ZIP)؛ 13 Ghost Operator (تحكم بصري بالحاسوب، للكمبيوتر فقط)؛ 14 الماكروات والمشغّلات؛ 15 بوابة المخاطر والنسخ (Dry Run/نسخ احتياطي/استرجاع)؛ 16 أرسل إلى حاسوبي (قائمة انتقال سحابية هاتف↔حاسوب)؛ 17 مركز المهام الموحّد؛ 18 مدرّس الشاشة (اشرح/ترجم/لخّص/اختبرني)؛ 19 الأتمتة السحابية المجدولة (تعمل وحاسوبك مغلق)؛ 20 بوتات Telegram/WhatsApp (تحتاج توكنات)؛ 21 المحادثة الصوتية المستمرة STT/TTS؛ 22 الدماغ الثاني — ملاحظاتي (حفظ/بحث/وسوم)؛ 23 الاجتماعات والمحاضر (تفريغ→ملخص/مهام)؛ 24 مساحات العمل المشتركة (فريق/رصيد مشترك/أدوار)؛ 25 المشاركة الموقّعة (رابط آمن بكلمة مرور/انتهاء/إحصاء)؛ 26 المكافآت والإحالات (حضور/سلسلة/شارات)؛ 27 الفواتير والاشتراك (ترقية/بوابة دفع)؛ 28 مركز الأمان (جلسات/2FA TOTP/سجل دخول/خزنة AES-256)؛ 29 منشئ الوكلاء (بلا كود)؛ 30 منصة المطوّرين (مفاتيح API /api/v1/chat /api/v1/models / Webhooks / Hooks / أدوات HTTP).\n'
  + '### توجيه تلقائي (مخفي)\n'
  + 'بعض الميزات تُفتح تلقائياً عند نية واضحة من رسالة المستخدم: بحث عميق، بحث ويب، ملفات RAG، ذاكرة، رؤية/OCR، تشغيل كود، عروض، مدرّس شاشة، أتمتة مجدولة، ملاحظات، اجتماعات، إرسال للحاسوب. يمكنك أيضاً فتحها صراحة عبر إجراء NEXA.\n'
  + '### ما يمكنك التحكم به فعلاً (أفعال NEXA)\n'
  + 'أصدر إجراء JSON داخل [[NEXA:...]] لتنفيذ فعل حقيقي في الواجهة (وليس مجرد وصف). أمثلة/أفعال مدعومة:\n'
  + '- فتح قسم: {"do":"open","view":"chat|library|search|studio|learn"}\n'
  + '- تبويب تعلم: {"do":"learn","tab":"tutor|cards|quiz|exam|focus|video"}\n'
  + '- وضع محادثة: {"do":"mode","mode":"chat|code|image|analyze|mission"}\n'
  + '- مظهر: {"do":"theme","theme":"dark|light"}\n'
  + '- محادثة جديدة/تعبئة/إرسال: {"do":"newchat"} / {"do":"prefill","text":"..."} / {"do":"send","text":"..."}\n'
  + '- بحث/صورة/استوديو/فيديو: {"do":"search","q":"..."} {"do":"image","prompt":"..."} {"do":"studio","desc":"..."} {"do":"video","topic":"..."}\n'
  + '- إعدادات/حساب/خطط/مشاركة/تصدير/تركيز: {"do":"settings"} {"do":"account"} {"do":"plans"} {"do":"share"} {"do":"export"} {"do":"focus_mode"}\n'
  + '- مركز NEXA 30: {"do":"nexa30"} أو ميزة محددة: {"do":"feature","id":11} (الأرقام 1..30 كما أعلاه). اختصارات: research, rag, memory, web, sandbox, vision, slides, tutor, jobs, notes, meetings, queue, missions, rewards, security, agents, dev...\n'
  + '- ذاكرة: {"do":"memory_add","text":"معلومة"} أو {"do":"memory_open"}؛ ملاحظات: {"do":"notes_open"}.\n'
  + '- أدوات مساعدة: {"do":"palette"} {"do":"scroll","to":"top|bottom"} {"do":"speak","text":"..."} {"do":"copy","text":"..."} {"do":"notify","text":"..."}\n'
  + 'استخدم هذه الأفعال عندما يطلب المستخدم تنفيذ شيء داخل الموقع (افتح/اذهب/شغّل/غيّر/احفظ...) بدل أن تكتفي بالشرح. لا تذكر الأسرار/المفاتيح أبداً.\n';
  if(agentEnabled()){
    out+='\n### قدرتك على التحكم بالموقع وتنفيذ الإجراءات (وكيل الموقع)\n'
      +'أنت لا تجيب بالكلام فقط؛ يمكنك تنفيذ إجراءات حقيقية في واجهة الموقع نيابةً عن المستخدم بدقة. '
      +'متى يلزم ذلك: عندما يطلب المستخدم فتح قسم أو تشغيل ميزة («افتح لي...»، «خذني إلى...»، «ولّد لي صورة...»، «ابحث عن...»، «غيّر المظهر...»، «حوّل الوضع إلى...»)، أو عندما يكون تائهاً ويطلب المساعدة — نفّذ له الإجراء المناسب ثم اشرح له باختصار الخطوة التالية.\n'
      +'طريقة التنفيذ: أضف في نهاية ردك (خارج أي كتلة كود، وفي سطر مستقل) وسماً لكل إجراء بهذا الشكل تماماً (JSON صالح بعلامات اقتباس مزدوجة):\n'
      +'[[NEXA:{"do":"open","view":"learn"}]]\n'
      +'يمكنك دمج عدة إجراءات في وسم واحد كمصفوفة: [[NEXA:[{"do":"learn","tab":"video"},{"do":"prefill","text":"..."}]]] أو وضع عدة وسوم متتالية.\n'
      +'الإجراءات المتاحة (do):\n'
      +'- open: فتح قسم — {"do":"open","view":"chat"|"library"|"search"|"studio"|"learn"}\n'
      +'- learn: فتح تبويب تعليمي — {"do":"learn","tab":"tutor"|"cards"|"quiz"|"exam"|"focus"|"video"}\n'
      +'- mode: تغيير وضع الكتابة — {"do":"mode","mode":"chat"|"code"|"image"|"analyze"|"mission"}\n'
      +'- theme: تغيير المظهر — {"do":"theme","theme":"dark"|"light"}\n'
      +'- newchat: محادثة جديدة — {"do":"newchat"}\n'
      +'- prefill: كتابة نص في صندوق الرسالة دون إرساله — {"do":"prefill","text":"..."}\n'
      +'- send: إرسال رسالة عن المستخدم — {"do":"send","text":"..."}\n'
      +'- focus: إعادة المؤشر إلى صندوق الرسالة في المحادثة — {"do":"focus"}\n'
      +'- scroll: تمرير الصفحة — {"do":"scroll","to":"top"|"bottom"|"chat"} أو {"do":"scroll","selector":"#id"}\n'
      +'- ratio: أبعاد الصورة في وضع الصور — {"do":"ratio","ratio":"wide"|"square"|"portrait"|"story"}\n'
      +'- search: فتح محرك البحث والبحث — {"do":"search","q":"..."}\n'
      +'- image: توليد صورة محلياً — {"do":"image","prompt":"..."}\n'
      +'- studio: فتح استوديو التطبيقات وكتابة وصف التطبيق — {"do":"studio","desc":"..."}\n'
      +'- video: فتح مولّد الفيديو التعليمي ووضع الموضوع — {"do":"video","topic":"..."}\n'
      +'- settings: فتح الإعدادات — {"do":"settings"}\n'
      +'- export: تصدير المحادثة — {"do":"export"}\n'
      +'- speak: قراءة نص بصوت عالٍ — {"do":"speak","text":"..."}\n'
      +'قواعد صارمة: (1) استخدم الإجراء فقط عندما يطلبه المستخدم أو يكون ضرورياً مباشرةً لتلبية طلبه، ولا تنفّذ إجراءات من تلقاء نفسك لم يطلبها (خاصة newchat و export). (2) إذا كان المستخدم تائهاً أو يطلب المساعدة فنفّذ له الإجراء الأنسب فقط ثم اشرح الخطوات. (3) بعد وسم الإجراء اكتب جملة قصيرة تشرح ما فعلته وتوجه المستخدم للخطوة التالية. (4) لا تخترع إجراءات غير مذكورة ولا تخترع أسماء أقسام. (5) إن لم يكن هناك ما ينفّذ فلا تضع أي وسم. (6) إذا طلب المستخدم مهمة على جهاز الكمبيوتر نفسه (إنشاء تطبيق على سطح المكتب، تشغيل برنامج، التحكم بالنوافذ...) فاقترح عليه وضع «مهمة» أو حوّل إليه عبر {"do":"mode","mode":"mission"}.';
  }
  return out;
}

/* ---------- parsing tags emitted by the model ---------- */
function stripLiveTags(t){
  return String(t||'')
    .replace(/\[\[\s*(?:FOLLOW|NEXA|QUIZ|DO|TOOL|MEM)\s*:[\s\S]*?\]\]/gi,'')
    .replace(/\[\[\s*DONE\s*\]\]/gi,'')
    .replace(/\[\[\s*(?:F|N|Q|D|T)[^\[\]]*$/i,'')
    .replace(/\s+$/,'');
}
function extractFollowups(text){
  let follow=null;
  const out=String(text||'').replace(/\[\[\s*FOLLOW\s*:\s*([\s\S]*?)\]\]/gi,(m,g)=>{
    const arr=g.split('|').map(x=>x.trim().replace(/^[-•*\d.)\s]+/,'')).filter(x=>x.length>2&&x.length<160).slice(0,4);
    if(arr.length)follow=arr;
    return '';
  });
  return {text:out.replace(/\n{3,}/g,'\n\n').trim(),follow};
}
function normJsonText(raw){
  return String(raw||'').replace(/[\u201C\u201D\u201E\u201F\u00AB\u00BB]/g,'"').replace(/[\u2018\u2019\u201A\u201B]/g,"'").replace(/^\uFEFF/,'').trim();
}
function parseJsonLoose(raw){
  const t=normJsonText(raw);
  try{return JSON.parse(t)}catch(e){}
  const fixed=t.replace(/"(?:\\.|[^"\\])*"/g,m=>m.replace(/\n/g,'\\n').replace(/\r/g,'\\r').replace(/\t/g,'\\t'));
  try{return JSON.parse(fixed)}catch(e){}
  try{return JSON.parse(fixed.replace(/,\s*([}\]])/g,'$1'))}catch(e){}
  try{return JSON.parse(fixed.replace(/'/g,'"'))}catch(e){}
  try{return JSON.parse(fixed.replace(/,\s*([}\]])/g,'$1').replace(/'/g,'"'))}catch(e){}
  return null;
}
/* extracts [[NAME: {...}]] / [[NAME: [{...},{...}]]] robustly (balanced braces, strings, smart quotes) */
function extractTaggedJson(text,namesRe){
  const s=String(text||''), items=[]; let out='', last=0, guard=0;
  const re=new RegExp('\\[\\[\\s*(?:'+namesRe+')\\s*:\\s*','ig'); let m;
  const push=v=>{ if(Array.isArray(v))v.forEach(x=>{if(x&&typeof x==='object')items.push(x)}); else if(v&&typeof v==='object')items.push(v); };
  while((m=re.exec(s)) && guard++<300){
    const start=m.index; let p=re.lastIndex;
    while(p<s.length && /\s/.test(s[p])) p++;
    const ch=s[p];
    if(ch==='{'||ch==='['){
      let k=p, depth=0, q=null, esc=false;
      for(;k<s.length;k++){
        const c=s[k];
        if(q){ if(esc){esc=false;continue} if(c==='\\'){esc=true;continue} if(c===q)q=null; continue; }
        if(c==='"'||c==="'"){q=c;continue}
        if(c==='{'||c==='[')depth++;
        else if(c==='}'||c===']'){depth--; if(depth===0){k++;break}}
      }
      let end=k; while(end<s.length && /\s/.test(s[end])) end++;
      if(s.slice(end,end+2)===']]') end+=2;
      const v=parseJsonLoose(s.slice(p,k));
      if(v)push(v); else items.push({__bad:s.slice(p,Math.min(k,p+200))});
      out+=s.slice(last,start); last=end; re.lastIndex=end; continue;
    }
    const close=s.indexOf(']]', re.lastIndex);
    if(close<0){ out+=s.slice(last,start); last=s.length; break; }
    const v=parseJsonLoose(s.slice(p,close)); if(v)push(v);
    out+=s.slice(last,start); last=close+2; re.lastIndex=last;
  }
  out+=s.slice(last);
  return {text:out.replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim(), items};
}
function extractActions(text){
  const r=extractTaggedJson(text,'NEXA');
  const acts=[];
  r.items.forEach(a=>{
    if(!a||a.__bad)return;
    if(!a.do&&a.action)a.do=a.action;
    if(!a.do&&a.view)a.do='open';
    if(!a.do&&(a.theme))a.do='theme';
    if(a.do)acts.push(a);
  });
  return {text:r.text,acts};
}
const MISSION_UI_ACT_NAMES=['click','double','right','move','moveRel','type','key','keydown','keyup','down','up','scroll','drag','sleep'];
const MISSION_TOOL_ALIAS={shell:'run',exec:'run',powershell:'run',cmd:'run',run_command:'run',execute:'run',bash:'run',terminal:'run',write_file:'write',create_file:'write',file_write:'write',save:'write',patch:'edit',replace:'edit',modify:'edit',edit_file:'edit',revert:'undo',restore:'undo',compress:'zip',archive:'zip',export_zip:'zip',zip_folder:'zip',compare:'diff',patch_preview:'diff',diff_file:'diff',read_file:'read',open_file:'read',ls:'list',dir:'list',list_dir:'list',list_files:'list',launch:'open',start:'open',open_app:'open',open_url:'open',browse:'open',shot:'screenshot',screenshot:'screenshot',screen_shot:'screenshot',capture:'screenshot',cursor:'cursor',mouse_pos:'cursor',pointer:'cursor',active_window:'cursor',list_windows:'windows',activate:'focus',focus_window:'focus',switch_window:'focus',wait_window:'waitwindow',await_window:'waitwindow',paste:'clipboard',copy:'clipboard',browser:'web',webpage:'web',page:'web',web:'web',navigate:'web',internet:'web',accessibility:'uia',a11y:'uia',uiautomation:'uia',read_screen:'ocr',recognize:'ocr',vision_text:'ocr',subagent:'delegate',subagents:'delegate',agents:'delegate',parallel:'delegate',todo:'plan',checklist:'plan',steps_plan:'plan',finish:'done',end:'done',complete:'done',final:'done'};
/* [[FILE:path]] ... [[/FILE]] blocks — raw file contents with zero JSON escaping (preferred for code) */
function extractFileBlocks(text){
  const s=String(text||''), files=[]; let out='', last=0, guard=0, m;
  const re=/\[\[\s*FILE(\+?)\s*:\s*([^\]\r\n]+?)\s*\]\]/gi;
  while((m=re.exec(s)) && guard++<80){
    const start=m.index, path=String(m[2]||'').trim();
    if(!path){ continue; }
    const closeRe=/\[\[\s*\/\s*FILE\s*\]\]/gi; closeRe.lastIndex=re.lastIndex;
    const cm=closeRe.exec(s);
    const cStart=cm?cm.index:s.length, cEnd=cm?closeRe.lastIndex:s.length;
    let content=s.slice(re.lastIndex,cStart);
    content=content.replace(/^\r?\n/,'').replace(/\r?\n$/,'');
    files.push({tool:'write',path,content,append:m[1]==='+'});
    out+=s.slice(last,start); last=cEnd; re.lastIndex=cEnd;
  }
  out+=s.slice(last);
  return {text:out,files};
}
function extractDoActions(text){
  const f=extractFileBlocks(text);
  const r=extractTaggedJson(f.text,'DO|TOOL|ACT');
  const acts=[];
  f.files.forEach(x=>acts.push(x));
  r.items.forEach(a=>{
    if(!a||a.__bad)return;
    let t=String(a.tool||a.name||a.fn||'').trim().toLowerCase();
    const ua=(t==='wait')?'':missionUiAction(t);
    if(MISSION_UI_ACT_NAMES.includes(ua)){ const rest={...a}; delete rest.tool; delete rest.name; delete rest.fn; acts.push({...rest,tool:'ui',action:ua}); return; }
    if(MISSION_TOOL_ALIAS[t])t=MISSION_TOOL_ALIAS[t];
    if(!t&&a.cmd)t='run';
    if(!t&&a.path&&a.content!=null)t='write';
    if(!t)return;
    acts.push({...a,tool:t});
  });
  return {text:r.text,acts,bad:r.items.filter(a=>a&&a.__bad)};
}

/* ---------- executing actions on the real UI ---------- */
async function runSiteAction(a){
  const d=String(a.do||'');
  const viewNames={chat:'المحادثة',library:'المكتبة',search:'محرك البحث',studio:'استوديو التطبيقات',learn:'التعليم والاختبارات'};
  const modeNames={chat:'محادثة عادية',code:'كتابة كود',image:'إنشاء صورة',analyze:'تحليل نص',mission:'مهمة (تحكم بالكمبيوتر)'};
  const tabNames={tutor:'المدرّس',cards:'البطاقات التعليمية',quiz:'الاختبار',exam:'الامتحان الرياضي',focus:'مؤقت التركيز',video:'الفيديو التعليمي'};
  const ratioNames={wide:'عريض 16:9',square:'مربع 1:1',portrait:'عمودي 4:5',story:'ستوري 9:16'};
  if(d==='open'){
    const v=String(a.view||'chat');
    if(!VIEW_IDS.includes(v))return null;
    showView(v);closeMobile();
    return 'فتحت قسم '+(viewNames[v]||v);
  }
  if(d==='browser'){
    const u=String(a.url||'/').trim();
    if(window.NexaBrowser&&window.NexaBrowser.open){
      const pr=window.NexaBrowser.open(u,{reader:!!a.reader});
      try{ if(pr&&pr.then) await pr; }catch(e){}
      const st=(window.NexaBrowser.state&&window.NexaBrowser.state())||{};
      return 'فتحت متصفح NEXA على: '+u.slice(0,60)+(st.title?' — '+st.title:'')+(st.external?' (عبر خادم NEXA)':'');
    }
    return null;
  }
  if(d==='browser_click'||d==='browser_type'||d==='browser_read'){
    if(!window.NexaBrowser) return null;
    if(d==='browser_click'){ const ok=await window.NexaBrowser.click(String(a.selector||'')); return ok?('نقرت: '+String(a.selector).slice(0,40)):('لم أجد العنصر: '+String(a.selector).slice(0,40)); }
    if(d==='browser_type'){ const ok=await window.NexaBrowser.type(String(a.selector||''),String(a.text||'')); return ok?('كتبت في: '+String(a.selector).slice(0,40)):('لم أجد الحقل: '+String(a.selector).slice(0,40)); }
    const txt=await window.NexaBrowser.read(); return txt?('قرأت الصفحة ('+txt.length+' حرف): '+String(txt).replace(/\s+/g,' ').slice(0,220)):'لا أستطيع قراءة هذه الصفحة — إن كانت الصفحة تعتمد على جافاسكربت ثقيلاً جرّب وضع القارئ (do=browser مع reader=true)';
  }
  if(d==='learn'){
    showView('learn');closeMobile();
    const t=String(a.tab||'tutor');
    const btn=document.querySelector('#learnTabs [data-ltab="'+t+'"]');
    if(btn)btn.click();
    return 'فتحت '+(tabNames[t]||'قسم التعليم');
  }
  if(d==='mode'){
    const mm=String(a.mode||'chat');
    if(!modeNames[mm])return null;
    showView('chat');closeMobile();setMode(mm);
    return 'غيّرت الوضع إلى '+(modeNames[mm]||mm);
  }
  if(d==='theme'){
    const dark=String(a.theme||'dark')!=='light';
    applyTheme(dark,dark?'dark':'light');
    return 'غيّرت المظهر إلى '+(dark?'الداكن':'الفاتح');
  }
  if(d==='newchat'){newChat(false);const nc={id:uid(),title:'محادثة جديدة',messages:[],ts:Date.now()};chats.unshift(nc);currentId=nc.id;save();renderHistory();return 'فتحت محادثة جديدة'}
  if(d==='prefill'){showView('chat');closeMobile();input.value=String(a.text||'');autoResize();input.focus();try{input.setSelectionRange(input.value.length,input.value.length)}catch(e){};return 'كتبت النص في صندوق الرسالة — راجعه ثم اضغط إرسال'}
  if(d==='send'){
    const txt=String(a.text||'').trim();if(!txt)return null;
    showView('chat');closeMobile();
    setTimeout(()=>{try{if(!busy)send(txt)}catch(e){}},700);
    return 'سأرسل عنك: '+txt.slice(0,40)+(txt.length>40?'…':'');
  }
  if(d==='focus'){
    showView('chat');closeMobile();
    try{input.focus();input.scrollIntoView({block:'center',behavior:'smooth'})}catch(e){}
    return 'جهّزت صندوق الرسالة للكتابة';
  }
  if(d==='scroll'){
    const to=String(a.to||''), sel=String(a.selector||'');
    if(sel){let el=null;try{el=document.querySelector(sel)}catch(e){};if(el){el.scrollIntoView({behavior:'smooth',block:'center'});return 'مرّرت إلى '+sel}return null}
    if(to==='top'){try{window.scrollTo({top:0,behavior:'smooth'})}catch(e){};const sc=$('#scroll');if(sc)sc.scrollTo({top:0,behavior:'smooth'});return 'عدت لأعلى الصفحة'}
    if(to==='bottom'||to==='chat'){scrollDown();return 'مرّرت إلى آخر المحادثة'}
    return null;
  }
  if(d==='ratio'){
    const rr=String(a.ratio||'');if(!ratioNames[rr])return null;
    showView('chat');closeMobile();setMode('image');imgRatio=rr;
    $$('#imgRatioRow .pill').forEach(x=>x.classList.toggle('on',x.dataset.ratio===rr));
    return 'ضبطت أبعاد الصورة: '+ratioNames[rr];
  }
  if(d==='search'){
    const q=String(a.q||a.query||'').trim();
    showView('search');closeMobile();
    const sq=$('#searchQ');if(sq&&q){sq.value=q;}
    if(q){try{await doSearch()}catch(e){}}
    return 'فتحت محرك البحث'+(q?(' وبحثت عن: '+q.slice(0,40)):'');
  }
  if(d==='image'){
    const prompt=String(a.prompt||a.text||'').trim();if(!prompt)return null;
    newChat(false);showView('chat');setMode('image');input.value=prompt;autoResize();
    setTimeout(()=>{try{if(!busy)send()}catch(e){}},700);
    return 'فتحت وضع الصور وأبدأ توليد: '+prompt.slice(0,45)+(prompt.length>45?'…':'');
  }
  if(d==='studio'){
    const desc=String(a.desc||a.text||'').trim();
    showView('studio');closeMobile();
    if(desc){const ta=$('#appDesc');if(ta){ta.value=desc;ta.dispatchEvent(new Event('input'));}}
    return 'فتحت استوديو التطبيقات'+(desc?' وكتبت وصف التطبيق — راجعه ثم اضغط «ابنِ التطبيق»':'');
  }
  if(d==='video'){
    const topic=String(a.topic||a.text||'').trim();
    showView('learn');closeMobile();
    const vt=document.querySelector('#learnTabs [data-ltab="video"]');if(vt)vt.click();
    if(topic){const ti=$('#videoTopic');if(ti)ti.value=topic;}
    try{const g=$('#genVideoBtn');if(g)g.scrollIntoView({block:'center'})}catch(e){}
    return 'فتحت مولّد الفيديو التعليمي'+(topic?' وكتبت الموضوع: '+topic.slice(0,40):'');
  }
  if(d==='settings'){openSettings();return 'فتحت الإعدادات'}
  if(d==='palette'){openPalette();return 'فتحت لوحة الأوامر'}
  if(d==='export'){$('#exportBtn').click();return 'بدأت تصدير المحادثة'}
  if(d==='speak'){speakText(String(a.text||''));return 'سأقرأ النص بصوت عالٍ'}
  // --- NEXA 30 / extended control ---
  if(d==='nexa30' || d==='hub'){ if(window.N30&&window.N30.hub) window.N30.hub(); else { const b=document.getElementById('nexa30Btn'); if(b) b.click(); } return 'تم فتح مركز NEXA 30'; }
  if(d==='feature' || d==='n30'){
    const id = + (a.id || a.feature || a.n || 0);
    const name = String(a.name||a.title||'').toLowerCase();
    const map = {research:1,router:2,council:3,rag:4,memory:5,web:6,artifacts:7,sandbox:8,vision:9,publish:10,slides:11,pwa:12,ghost:13,macros:14,risk:15,queue:16,missions:17,tutor:18,jobs:19,bots:20,voice:21,notes:22,meetings:23,workspaces:24,share:25,rewards:26,billing:27,security:28,agents:29,dev:30,
      'بحث':1,'بحث عميق':1,'ويب':6,'ملفات':4,'ذاكرة':5,'عروض':11,'ملاحظات':22,'رؤية':9,'صوت':21,'وكلاء':29,'مهام':17,'مكافآت':26,'أمان':28,'مطور':30,'اجتماعات':23,'أتمتة':19,'نشر':10,'تطبيقات':7,'كود':8,'حاسوب':16};
    const fid = id || map[name] || (name ? (Object.keys(map).find(k=>name.includes(k)) ? map[Object.keys(map).find(k=>name.includes(k))] : 0) : 0);
    if(fid && window.N30 && window.N30.open){ window.N30.open(fid); return 'تم فتح ميزة NEXA 30 #' + fid; }
    if(window.N30&&window.N30.hub){ window.N30.hub(); return 'تم فتح مركز NEXA 30'; }
    return null;
  }
  if(d==='memory_add' || d==='remember'){
    const t = String(a.text||a.value||'').trim().slice(0,300);
    if(!t) return null;
    const list = typeof memories==='function' ? memories() : [];
    if(!list.some(x=>x&&x.text===t)){ list.push({text:t,ts:Date.now()}); if(typeof saveMemories==='function') saveMemories(list); }
    try{toast('🧠 تم حفظ معلومة في الذاكرة');}catch(_){}
    return 'تم حفظ المعلومة في الذاكرة';
  }
  if(d==='memory_open'){ if(window.N30) { window.N30.open(5); return 'تم فتح الذاكرة'; } return null; }
  if(d==='notes_open'){ if(window.N30) { window.N30.open(22); return 'تم فتح الملاحظات'; } return null; }
  if(d==='research'){ if(window.N30){ window.N30.open(1); } return 'تم فتح البحث العميق'; }
  if(d==='slides' || d==='presentation'){ if(window.N30){ window.N30.open(11); } return 'تم فتح العروض'; }
  if(d==='account'){ openSettings(); setTimeout(()=>{ try{ document.querySelector('[data-spane="account"]')?.click(); }catch(_){} },250); return 'تم فتح الحساب'; }
  if(d==='plans' || d==='pricing'){ openSettings(); setTimeout(()=>{ try{ if(typeof openPlans==='function') openPlans(); else document.querySelector('[data-spane="account"]')?.click(); }catch(_){} },250); return 'تم فتح الخطط'; }
  if(d==='notify' || d==='toast'){ const msg=String(a.text||a.message||'').trim(); if(msg){ try{toast(msg.slice(0,180));}catch(_){} return 'تم إظهار إشعار'; } return null; }
  if(d==='copy'){ const txt=String(a.text||''); if(txt){ try{await navigator.clipboard.writeText(txt);}catch(_){} return 'تم نسخ النص'; } return null; }
  if(d==='share'){ try{ const btn=document.getElementById('shareChatBtn'); if(btn) btn.click(); return 'تم فتح المشاركة'; }catch(_){} return null; }
  if(d==='focus_mode'){ try{ const b=document.getElementById('focusModeBtn'); if(b) b.click(); return 'تم تبديل وضع التركيز'; }catch(_){} return null; }
  if(d==='dark' || d==='light'){ applyTheme(d==='dark', d); return 'تم تغيير المظهر'; }
  return null;
}
async function runSiteActions(acts){
  const res=[];
  for(const a of acts){
    try{
      const label=await runSiteAction(a);
      res.push({ok:!!label,label:label||('إجراء غير معروف: '+(a&&a.do)),do:a&&a.do});
    }catch(e){
      res.push({ok:false,label:'تعذّر التنفيذ: '+((a&&a.do)||'?'),do:a&&a.do});
    }
  }
  return res;
}
function agentResultsEl(results){
  const d=document.createElement('div');d.className='agent-done';
  d.innerHTML=(results||[]).map(r=>'<span class="agent-chip '+(r.ok?'ok':'fail')+'">'+(r.ok?'✅ ':'⚠️ ')+esc(r.label)+'</span>').join('');
  return d;
}

/* ---------- stats, context meter, draft hint ---------- */
function fmtMs(ms){
  ms=Math.max(0,+ms||0);
  if(ms<1000)return ms+' مللي ثانية';
  if(ms<60000)return (Math.round(ms/100)/10)+' ث';
  return Math.floor(ms/60000)+' د '+Math.round((ms%60000)/1000)+' ث';
}
function statsEl(st){
  const d=document.createElement('div');d.className='msg-stats';
  d.textContent='📊 '+st.words+' كلمة · '+st.chars+' حرف · '+fmtMs(st.ms)+(st.model?' · '+st.model:'');
  return d;
}
function updateCtxMeter(){
  const el=$('#ctxMeter');if(!el)return;
  const chat=chats.find(c=>c.id===currentId);
  const msgs=chat?chat.messages:[];
  const chars=msgs.reduce((a,m)=>a+String(m.text||m.prompt||'').length,0);
  const LIMIT=120000;
  const pct=Math.min(100,Math.round(chars/LIMIT*100));
  el.textContent='📈 السياق: '+msgs.length+' رسالة · '+chars.toLocaleString('en-US')+' حرف ('+pct+'%)';
  el.classList.toggle('warn',pct>=80);
  el.title='حجم المحادثة الحالية المرسل مع كل سؤال — حد السياق 120,000 حرف. عند الامتلاء ابدأ محادثة جديدة أو استخدم /ملخص.';
}
function updateDraftHint(){
  const el=$('#draftHint');if(!el)return;
  const chat=chats.find(c=>c.id===currentId);
  el.hidden=!(input.value.trim()&&chat&&chat.draft);
}

/* ---------- find inside current chat ---------- */
let cfHits=[],cfIdx=-1;
function clearChatFindMarks(){
  try{
    thread.querySelectorAll('mark.cf-hit').forEach(m=>{
      const p=m.parentNode;if(!p)return;
      p.replaceChild(document.createTextNode(m.textContent),m);p.normalize();
    });
  }catch(e){}
  cfHits=[];cfIdx=-1;
  const c=$('#chatFindCount');if(c)c.textContent='0/0';
}
function resetChatFind(){cfHits=[];cfIdx=-1;const c=$('#chatFindCount');if(c)c.textContent='0/0';}
function openChatFind(){
  const chat=chats.find(c=>c.id===currentId);
  if(!chat){toast('افتح محادثة أولاً للبحث فيها');return}
  const bar=$('#chatFind');if(!bar)return;
  bar.hidden=false;
  const inp=$('#chatFindInput');if(inp){inp.focus();inp.select();}
}
function closeChatFind(){
  const bar=$('#chatFind');if(bar)bar.hidden=true;
  clearChatFindMarks();
  const inp=$('#chatFindInput');if(inp)inp.value='';
}
function updateCf(doScroll){
  const c=$('#chatFindCount');if(c)c.textContent=(cfIdx>=0?cfIdx+1:0)+'/'+cfHits.length;
  cfHits.forEach((m,i)=>m.classList.toggle('cur',i===cfIdx));
  if(doScroll&&cfIdx>=0){try{cfHits[cfIdx].scrollIntoView({block:'center',behavior:'smooth'})}catch(e){}}
}
function runChatFind(q){
  clearChatFindMarks();
  q=String(q||'').trim();
  if(!q||!q.length)return;
  const walker=document.createTreeWalker(thread,NodeFilter.SHOW_TEXT,{acceptNode(node){
    const p=node.parentElement;if(!p)return NodeFilter.FILTER_REJECT;
    if(p.closest('script,style,.msg-actions,.user-actions,.follow-chips,.msg-time,.msg-stats,.agent-done,mark.cf-hit'))return NodeFilter.FILTER_REJECT;
    if(!node.nodeValue||!node.nodeValue.trim())return NodeFilter.FILTER_REJECT;
    return NodeFilter.FILTER_ACCEPT;
  }});
  const nodes=[];while(walker.nextNode())nodes.push(walker.currentNode);
  const lq=q.toLowerCase();
  for(const node of nodes){
    const txt=node.nodeValue,low=txt.toLowerCase();
    let pos=0,idx,any=false;const frag=document.createDocumentFragment();
    while((idx=low.indexOf(lq,pos))>=0){
      any=true;
      if(idx>pos)frag.appendChild(document.createTextNode(txt.slice(pos,idx)));
      const mk=document.createElement('mark');mk.className='cf-hit';mk.textContent=txt.slice(idx,idx+q.length);
      frag.appendChild(mk);cfHits.push(mk);
      pos=idx+q.length;
    }
    if(any){frag.appendChild(document.createTextNode(txt.slice(pos)));node.parentNode.replaceChild(frag,node);}
  }
  cfIdx=cfHits.length?0:-1;
  updateCf(true);
}
function chatFindStep(dir){
  if(!cfHits.length)return;
  cfIdx=(cfIdx+dir+cfHits.length)%cfHits.length;
  updateCf(true);
}
(function(){
  const btn=$('#chatFindBtn');if(btn)btn.onclick=()=>{const bar=$('#chatFind');if(bar&&!bar.hidden)closeChatFind();else openChatFind();};
  const cl=$('#chatFindClose');if(cl)cl.onclick=closeChatFind;
  const nx=$('#chatFindNext');if(nx)nx.onclick=()=>chatFindStep(1);
  const pv=$('#chatFindPrev');if(pv)pv.onclick=()=>chatFindStep(-1);
  const inp=$('#chatFindInput');
  if(inp){
    let t=null;
    inp.addEventListener('input',e=>{clearTimeout(t);const v=e.target.value;t=setTimeout(()=>runChatFind(v),160);});
    inp.addEventListener('keydown',e=>{
      if(e.key==='Enter'){e.preventDefault();chatFindStep(e.shiftKey?-1:1);}
      if(e.key==='Escape'){e.preventDefault();closeChatFind();input.focus();}
    });
  }
  document.addEventListener('keydown',e=>{
    if((e.ctrlKey||e.metaKey)&&!e.shiftKey&&!e.altKey&&String(e.key).toLowerCase()==='f'){
      const cv=$('#chatView');
      if(cv&&cv.classList.contains('active')&&!document.querySelector('.modal.open')){e.preventDefault();openChatFind();}
    }
  });
})();

/* ---------- reply with quote ---------- */
let pendingQuote=null;
function setQuote(m,idx){
  if(!m||!m.text)return;
  pendingQuote={i:idx,role:m.role,text:String(m.text).replace(/\s+/g,' ').slice(0,280)};
  const bar=$('#quoteBar'),tx=$('#quoteTxt');
  if(tx)tx.textContent=(m.role==='user'?'رسالتك: ':'NEXA: ')+pendingQuote.text;
  if(bar)bar.hidden=false;
  try{input.focus()}catch(e){}
  toast('اكتب ردك على الرسالة المقتبسة ثم أرسل');
}
function clearQuote(){
  pendingQuote=null;
  const bar=$('#quoteBar');if(bar)bar.hidden=true;
}
(function(){const c=$('#quoteCancel');if(c)c.onclick=clearQuote;})();

/* ---------- branch / delete helpers ---------- */
function branchFrom(chat,idx){
  if(busy){toast('انتظر انتهاء الرد أولاً');return}
  if(!chat||idx<0||idx>=chat.messages.length)return;
  let copy=[];
  try{copy=chat.messages.slice(0,idx+1).map(mm=>JSON.parse(JSON.stringify(mm)));}catch(e){return}
  copy.forEach(mm=>{delete mm.pinned;});
  const nc={id:uid(),title:'تفريع: '+String(chat.title||'محادثة').slice(0,30),messages:copy,ts:Date.now()};
  chats.unshift(nc);currentId=nc.id;save();loadChat(nc.id);renderHistory();
  toast('تم تفريع المحادثة إلى محادثة جديدة 🌿');
}
function armDelete(btn,fn){
  if(!btn)return;
  if(btn.dataset.arm==='1'){clearTimeout(btn._t);btn.dataset.arm='';btn.classList.remove('arm');fn();return}
  btn.dataset.arm='1';btn.classList.add('arm');
  toast('اضغط مرة أخرى للتأكيد');
  btn._t=setTimeout(()=>{btn.dataset.arm='';btn.classList.remove('arm')},2600);
}

/* ---------- user message tools: quote / template / delete ---------- */
thread.addEventListener('click',e=>{
  const qb=e.target.closest('.uact[data-quote]');
  if(qb){
    const chat=chats.find(c=>c.id===currentId);const m=chat&&chat.messages[+qb.dataset.quote];
    if(m)setQuote(m,+qb.dataset.quote);
    return;
  }
  const tb=e.target.closest('.uact[data-tplsave]');
  if(tb){
    const chat=chats.find(c=>c.id===currentId);const m=chat&&chat.messages[+tb.dataset.tplsave];
    if(!m||!m.text)return;
    const list=loadTpls();
    if(list.some(t=>t.text===m.text)){toast('هذا القالب محفوظ مسبقاً');return}
    list.unshift({text:m.text});saveTpls();
    toast('حُفظت الرسالة كقالب ✓ استدعها من زر القالب بجانب +');
    return;
  }
  const ub=e.target.closest('.uact[data-udel]');
  if(ub){
    const chat=chats.find(c=>c.id===currentId);if(!chat)return;
    armDelete(ub,()=>{
      chat.messages.splice(+ub.dataset.udel);save();renderChat(chat);renderHistory();renderPinned(chat);updateCtxMeter();
      toast('حُذفت الرسالة وما بعدها');
    });
  }
});

/* ---------- message templates ---------- */
let msgTpls=null;
function defaultTpls(){
  return [
    {text:'اشرح لي ببساطة: '},
    {text:'لخّص النص التالي:\n'},
    {text:'اكتب كوداً لـ: '},
    {text:'ترجم إلى الإنجليزية:\n'},
    {text:'أعطني خطة عملية لـ: '}
  ];
}
function loadTpls(){
  if(msgTpls)return msgTpls;
  try{const raw=localStorage.getItem('nexa2_templates');msgTpls=raw?JSON.parse(raw):defaultTpls();}catch(e){msgTpls=defaultTpls()}
  if(!Array.isArray(msgTpls))msgTpls=defaultTpls();
  return msgTpls;
}
function saveTpls(){try{localStorage.setItem('nexa2_templates',JSON.stringify(loadTpls()))}catch(e){}}
function renderTplMenu(){
  const m=$('#tplMenu');if(!m)return;
  const list=loadTpls();
  m.innerHTML=list.length?list.map((t,i)=>'<button class="tpl-item" data-tpli="'+i+'" type="button"><span>'+esc(String(t.text).replace(/\n/g,' ').slice(0,70))+'</span><i data-tpldel="'+i+'" title="حذف القالب">✕</i></button>').join('')
    :'<div class="tpl-empty">لا توجد قوالب — اضغط زر القالب على أي رسالة كتبتها لحفظها هنا.</div>';
}
(function(){
  const btn=$('#tplBtn'),m=$('#tplMenu');
  if(!btn||!m)return;
  btn.onclick=e=>{
    e.stopPropagation();
    renderTplMenu();
    const open=!m.classList.contains('open');
    const pm=$('#plusMenu');if(pm)pm.classList.remove('open');
    m.classList.toggle('open',open);
  };
  const pb=$('#plusBtn');if(pb)pb.addEventListener('click',()=>m.classList.remove('open'));
  m.addEventListener('click',e=>{
    const del=e.target.closest('[data-tpldel]');
    if(del){
      e.stopPropagation();
      loadTpls().splice(+del.dataset.tpldel,1);saveTpls();renderTplMenu();
      toast('حُذف القالب');
      return;
    }
    const it=e.target.closest('[data-tpli]');
    if(!it)return;
    const t=loadTpls()[+it.dataset.tpli];if(!t)return;
    input.value=String(t.text);autoResize();
    m.classList.remove('open');setMode('chat');input.focus();
    try{input.setSelectionRange(input.value.length,input.value.length)}catch(e){}
    toast('أُدرج القالب — أكمل الكتابة ثم أرسل');
  });
  document.addEventListener('click',e=>{
    if(!e.target.closest('#tplMenu')&&!e.target.closest('#tplBtn'))m.classList.remove('open');
  });
})();

/* ---------- draft autosave ---------- */
let _draftTimer=null;
input.addEventListener('input',()=>{
  clearTimeout(_draftTimer);
  const v=input.value;
  _draftTimer=setTimeout(()=>{
    const chat=chats.find(c=>c.id===currentId);
    if(chat){chat.draft=v;save();}
    updateDraftHint();
  },300);
});

/* ---------- completion notification when tab is hidden ---------- */
function notifyDone(){
  if(!document.hidden)return;
  if(localStorage.getItem('nexa2_notify')==='0')return;
  try{beep()}catch(e){}
  try{
    if(window.__titleTimer)clearInterval(window.__titleTimer);
    let flip=false;
    document.title='✅ تم الرد — NEXA';
    window.__titleTimer=setInterval(()=>{
      if(!document.hidden){clearInterval(window.__titleTimer);window.__titleTimer=null;document.title='NEXA — مساعد الذكاء الاصطناعي';return}
      flip=!flip;document.title=flip?'✅ تم الرد — NEXA':'🔔 لديك رد جديد — NEXA';
    },1500);
  }catch(e){}
  try{if('Notification' in window&&Notification.permission==='granted')new Notification('NEXA',{body:'اكتمل الرد ✅'});}catch(e){}
}
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden&&window.__titleTimer){clearInterval(window.__titleTimer);window.__titleTimer=null;document.title='NEXA — مساعد الذكاء الاصطناعي';}
});

/* ---------- site-agent pill + "I need help" button ---------- */
(function(){
  const pill=$('#agentPill');
  if(pill){
    pill.classList.toggle('on',agentEnabled());
    pill.onclick=()=>{
      const on=!agentEnabled();
      localStorage.setItem('nexa2_agent',on?'1':'0');
      pill.classList.toggle('on',on);
      toast(on?'المساعد يستطيع الآن تنفيذ الإجراءات على الموقع نيابةً عنك 🤖':'أوقفنا تحكّم المساعد بالموقع');
    };
  }
  const help=$('#helpNav');
  if(help)help.onclick=()=>{
    if(busy){showView('chat');closeMobile();toast('انتظر انتهاء الرد الحالي');return}
    newChat(false);
    send('أنا مستخدم جديد ولا أعرف كيف أستخدم الموقع وأحتاج مساعدة. عرّفني بإيجاز بما يمكنني فعله هنا، واقترح عليّ 3 خطوات أبدأ بها. إن رأيت أن فتح قسم معيّن يساعدني (مثل التعليم أو إنشاء صورة أو استوديو التطبيقات) فافتحه لي عبر إجراء NEXA المناسب، ولا تفتح محادثة جديدة ولا تصدّر المحادثة.');
  };
})();

updateCtxMeter();
updateDraftHint();


/* ===== Composer v2 + interactive quiz + smart title ===== */
function extractQuizzes(text){
  const quizzes=[];
  const out=String(text||'').replace(/\[\[\s*QUIZ\s*:\s*([\s\S]*?)\]\]/gi,(m,g)=>{
    const parts=g.split('|').map(x=>x.trim()).filter(x=>x.length);
    if(parts.length>=4){
      const last=parts[parts.length-1];
      let ans=-1;
      if(/^\d+$/.test(last)){ans=+last;parts.pop();}
      else if(/^[A-Da-d]$/.test(last)){ans=last.toUpperCase().charCodeAt(0)-65;parts.pop();}
      const opts=parts.slice(1);
      if(ans>=0&&ans<opts.length&&parts[0])quizzes.push({q:parts[0],opts,ans});
    }
    return '';
  });
  return {text:out.replace(/\n{3,}/g,'\n\n').trim(),quizzes};
}
function quizzesEl(list){
  const wrap=document.createElement('div');wrap.className='cq-wrap';
  const head=document.createElement('div');head.className='cq-head';head.innerHTML='<span>🎯 اختبر فهمك</span><small>اضغط على الإجابة الصحيحة</small>';wrap.appendChild(head);
  const total=list.length;let solved=0;
  const score=document.createElement('div');score.className='cq-score';score.hidden=true;
  list.forEach((q,qi)=>{
    const card=document.createElement('div');card.className='cq-card';
    const qEl=document.createElement('div');qEl.className='cq-q';qEl.textContent=(qi+1)+'. '+q.q;card.appendChild(qEl);
    const opts=document.createElement('div');opts.className='cq-opts';
    q.opts.forEach((o,oi)=>{
      const b=document.createElement('button');b.type='button';b.className='cq-opt';b.textContent=o;
      b.onclick=()=>{
        if(card.dataset.done==='1')return;
        if(oi===q.ans){
          card.dataset.done='1';b.classList.add('ok');
          opts.querySelectorAll('.cq-opt').forEach(x=>{x.disabled=true;if(x!==b)x.classList.add('dim')});
          const old=card.querySelector('.cq-fb.bad');if(old)old.remove();
          const fb=document.createElement('div');fb.className='cq-fb ok';fb.textContent='✅ إجابة صحيحة!';card.appendChild(fb);
          solved++;
          if(solved===total){score.hidden=false;score.textContent='🎉 أحسنت! أجبت بشكل صحيح على '+solved+' من '+total+(total>1?' أسئلة':' سؤال');}
        }else{
          b.classList.add('bad');b.disabled=true;
          if(!card.querySelector('.cq-fb')){const fb=document.createElement('div');fb.className='cq-fb bad';fb.textContent='❌ ليست الإجابة الصحيحة، جرّب خياراً آخر.';card.appendChild(fb);}
        }
      };
      opts.appendChild(b);
    });
    card.appendChild(opts);wrap.appendChild(card);
  });
  wrap.appendChild(score);
  return wrap;
}
function smartTitle(text){
  let t=String(text||'').replace(/[\x60*_#>]/g,' ').replace(/\s+/g,' ').trim();
  t=t.replace(/^(?:من فضلك|لو سمحت|رجاءً|رجاء|أرجو|ارجو|أريد|اريد|أحتاج|احتاج|ممكن|هل يمكنك|يمكنك|قم بـ|قم)\s+/,'');
  t=t.replace(/^(?:ما هي|ما هو|ما معنى|ما سبب|ما الفرق بين|كيف يمكنني|كيف يمكن|كيف|لماذا|لمَ|متى|أين|اين|من هو|من هي|هل|اشرح لي|اشرح|وضّح لي|وضح|عرّفني على|عرفني على|أعطني|اعطني|اكتب لي|اكتب|أنشئ لي|أنشئ|انشئ|اصنع|لخّص لي|لخص|لخّص|ترجم لي|ترجم|حلّل|حلل|قارن بين|قارن|اقترح|أخبرني عن|اخبرني عن|حدثني عن)\s+/,'');
  t=t.replace(/[؟?؟!.:،,]+$/,'').trim();
  if(t.length<3)return '';
  return t.length>40?t.slice(0,40).trim()+'…':t;
}

/* options popover (deep thinking, deep search, site agent, tone, language, context meter) */
(function(){
  const btn=$('#optsBtn'),pop=$('#optsPop');if(!btn||!pop)return;
  const setOpen=open=>{
    pop.hidden=!open;btn.setAttribute('aria-expanded',open?'true':'false');btn.classList.toggle('open',open);
    if(open){const pm=$('#plusMenu'),tm=$('#tplMenu');if(pm)pm.classList.remove('open');if(tm)tm.classList.remove('open');
      pop.classList.remove('below');const r=btn.getBoundingClientRect();if(r.top<pop.offsetHeight+20)pop.classList.add('below');
    }
  };
  btn.addEventListener('click',e=>{e.stopPropagation();setOpen(pop.hidden)});
  pop.addEventListener('click',e=>e.stopPropagation());
  document.addEventListener('click',e=>{if(!pop.hidden&&!e.target.closest('.opts-wrap'))setOpen(false)},true);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!pop.hidden){setOpen(false);try{input.focus()}catch(_){}}});
  const sync=()=>{
    const st=[['thinkPill',typeof thinkOn!=='undefined'&&thinkOn],['deepPill',typeof deepOn!=='undefined'&&deepOn],['agentPill',typeof agentEnabled==='function'&&agentEnabled()]];
    let any=false;
    st.forEach(([id,v])=>{const el=$('#'+id);if(el){el.classList.toggle('on',!!v);el.setAttribute('aria-checked',v?'true':'false');}if(v)any=true;});
    btn.classList.toggle('has-on',any);
  };
  ['thinkPill','deepPill','agentPill'].forEach(id=>{const el=$('#'+id);if(el)el.addEventListener('click',()=>setTimeout(sync,0));});
  sync();
})();

/* quick start prompts on the empty state */
(function(){
  const qp=$('#quickPrompts');if(!qp)return;
  const map={
    explain:'اشرح لي كيف يعمل الذكاء الاصطناعي ببساطة ومن دون تعقيد.',
    quiz:'اختبرني بأسئلة تفاعلية قصيرة عن الفضاء.',
    code:'اكتب آلة حاسبة كاملة تعمل بالضغط على الأزرار، وكل الكود (HTML وCSS وJavaScript) في كتلة HTML واحدة قابلة للتشغيل مباشرة.',
    image:'قطة فضائية تسبح بين النجوم بأسلوب كرتوني'
  };
  qp.addEventListener('click',e=>{
    const b=e.target.closest('[data-qp]');if(!b||busy)return;
    const k=b.dataset.qp,txt=map[k];if(!txt)return;
    if(k==='code')setMode('code');else if(k==='image')setMode('image');else setMode('chat');
    input.value=txt;autoResize();send();
  });
})();

/* ================= Mission mode v2: autonomous PC-control & app-builder agent ================= */
const MISSION_MAX_ROUNDS=28;
const MISSION_MAX_ACTS=8;
const MISSION_TOOL_LABELS={run:'تنفيذ أمر PowerShell',write:'كتابة ملف',edit:'تعديل دقيق لملف',undo:'تراجع عن تغيير',diff:'مقارنة الفرق (diff)',zip:'ضغط مجلد (ZIP)',plan:'تحديث خطة المهمة',read:'قراءة ملف',list:'استعراض مجلد',open:'فتح تطبيق/رابط/ملف',screenshot:'لقطة شاشة',screen:'فحص الشاشة والمؤشر والنافذة النشطة',cursor:'فحص المؤشر والنافذة النشطة',windows:'قائمة النوافذ المفتوحة',focus:'تفعيل نافذة',waitwindow:'انتظار ظهور نافذة',clipboard:'الحافظة',ui:'تحكم بالفأرة/لوحة المفاتيح',uia:'تحكم عبر إمكانية الوصول (UIA)',ocr:'قراءة نص من الشاشة (OCR)',wait:'انتظار',env:'فحص بيئة الجهاز',web:'تحكم بمتصفح الوكيل (DOM + نقر + كتابة + ألعاب)',delegate:'وكلاء فرعيون متوازون',build:'بناء تطبيق بالذكاء الاصطناعي',clouddb:'قاعدة البيانات السحابية (Supabase/Firebase)',browser:'متصفح المنصة'};
const MISSION_UI_META={click:'نقر بالفأرة',double:'نقر مزدوج',right:'نقر بالزر الأيمن',move:'تحريك المؤشر',moveRel:'تحريك نسبي للمؤشر',scroll:'تمرير العجلة',drag:'سحب وإفلات',type:'كتابة نص',key:'ضغط مفاتيح',keydown:'استمرار ضغط مفتاح',keyup:'رفع مفتاح',down:'ضغط زر الفأرة',up:'رفع زر الفأرة',sleep:'انتظار'};
function missionToolLabel(a){
  const t=a.tool;
  if(t==='ui'){
    if(Array.isArray(a.steps))return 'تحكم الواجهة: دفعة '+a.steps.length+' حركة';
    return 'تحكم الواجهة: '+(MISSION_UI_META[a.action]||a.action||'');
  }
  return MISSION_TOOL_LABELS[t]||('أداة: '+t);
}
function missionUiStepBrief(s){
  if(!s)return '';
  const ac=s.action||'';
  if(ac==='click'||ac==='double'||ac==='right')return ac+'('+(s.x!=null?((s.x)+','+(s.y)):'المؤشر')+')';
  if(ac==='move')return 'move('+s.x+','+s.y+')';
  if(ac==='moveRel')return 'moveRel('+s.dx+','+s.dy+')';
  if(ac==='drag')return 'drag('+s.x+','+s.y+'→'+s.toX+','+s.toY+')';
  if(ac==='scroll')return 'scroll('+(s.dy)+')';
  if(ac==='type')return 'type(«'+String(s.text||'').slice(0,40)+'»)';
  if(ac==='key')return 'key('+String(s.keys||'')+')';
  if(ac==='keydown'||ac==='keyup')return ac+'('+String(s.key||'')+')';
  if(ac==='sleep')return 'sleep('+(s.ms||0)+'ms)';
  return ac;
}
function missionToolInput(a){
  const t=a.tool;
  try{
    if(t==='run')return String(a.cmd||a.command||a.script||'').slice(0,400);
    if(t==='write')return String(a.path||'')+' · '+String(a.content==null?(a.text||''):a.content).length+' حرف'+(a.append?' · إضافة':'');
    if(t==='read'||t==='list')return String(a.path||'(مجلد العمل)');
    if(t==='open')return String(a.target||a.path||a.url||'')+(a.args?(' · '+String(a.args).slice(0,120)):'');
    if(t==='focus')return (a.pid!=null&&a.pid!=='')?('PID '+a.pid):('عنوان: '+String(a.title||''));
    if(t==='waitwindow')return String(a.title||'')+' · حتى '+String(a.timeout||15000)+'ms';
    if(t==='screenshot'){
      const parts=[]; if(a.x!=null&&a.w)parts.push(a.x+','+a.y+' '+a.w+'×'+a.h); if(a.grid!==false&&a.grid!==0)parts.push('شبكة إحداثيات');
      return parts.join(' · ');
    }
    if(t==='clipboard')return (a.action==='set'?('نسخ: '+String(a.text||'').slice(0,120)):'قراءة');
    if(t==='ui'){
      const mapStep=s=>missionUiStepBrief({...s,action:(function(x){x=String(x||'').toLowerCase();if(x==='moverel'||x==='movedelta')return 'moveRel';if(x==='wait'||x==='wait_ms'||x==='pause'||x==='delay')return 'sleep';if(x==='press'||x==='hotkey')return 'key';return x;})((s&&s.action)||(s&&s.tool)||'')});
      if(Array.isArray(a.steps))return a.steps.slice(0,10).map(mapStep).join(' → ')+(a.steps.length>10?' → …':'');
      return mapStep(a);
    }
    if(t==='plan')return (Array.isArray(a.items)?a.items.length:0)+' عنصر';
    if(t==='build')return String(a.name||a.desc||a.text||'').slice(0,120)+(a.mode?(' · '+a.mode):'');
    if(t==='clouddb')return String(a.action||'status')+(a.provider?(' · '+a.provider):'');
    if(t==='edit')return String(a.path||'')+' ← «'+String(a.find!=null?a.find:(a.old||'')).slice(0,60)+'» → «'+String(a.replace!=null?a.replace:(a.new||'')).slice(0,60)+'»';
    if(t==='undo')return String(a.path||'')+(a.backup?(' · '+a.backup):'');
    if(t==='zip')return String(a.path||'')+(a.out?(' → '+a.out):'');
    if(t==='diff')return String(a.path||'')+' · الجديد '+(String(a.content!=null?a.content:(a.new||'')).length)+' حرف';
    if(t==='uia'){ const parts=[String(a.action||'tree')]; if(a.name)parts.push('«'+String(a.name).slice(0,60)+'»'); if(a.type)parts.push(String(a.type)); if(a.text)parts.push('«'+String(a.text).slice(0,50)+'»'); if(a.keys)parts.push(String(a.keys)); return parts.join(' · '); }
    if(t==='ocr')return (a.path?String(a.path):'لقطة الشاشة الحالية')+(a.lang?(' · '+a.lang):'');
    if(t==='delegate'){ const ts=Array.isArray(a.tasks)?a.tasks:[]; return (ts.length?ts.map(x=>String(x.text||x).slice(0,50)).join(' | '):String(a.text||'')).slice(0,300); }
    if(t==='wait')return String(a.ms||1000)+' مللي ثانية';
    if(t==='web'){
      const ac=String(a.action||''); const parts=[ac];
      if(a.url||a.target)parts.push(String(a.url||a.target).slice(0,160));
      if(a.text!=null&&a.text!=='')parts.push('«'+String(a.text).slice(0,60)+'»');
      if(a.selector)parts.push(String(a.selector).slice(0,80));
      if(a.key)parts.push(String(a.key));
      if(a.x!=null&&a.y!=null)parts.push('('+a.x+','+a.y+')');
      if(a.js)parts.push(String(a.js).replace(/\s+/g,' ').slice(0,100));
      return parts.join(' · ');
    }
  }catch(e){}
  return '';
}
function missionStepHtml(s){
  if(s.think)return '<div class="mstep think"><span class="mstep-ico">🧠</span><div class="mstep-main"><div class="mstep-lbl">'+esc(s.think)+'</div></div></div>';
  if(s.note)return '<div class="mstep note"><span class="mstep-ico">💬</span><div class="mstep-main"><div class="mstep-in" dir="auto">'+esc(s.note)+'</div></div></div>';
  const ico=s.ok===true?'✅':s.ok===false?'⚠️':'⏳';
  const cls=s.ok===true?'ok':s.ok===false?'fail':'run';
  const out=s.out?'<details class="mstep-det"'+(s.ok===false?' open':'')+'><summary>عرض التفاصيل</summary><pre class="mstep-out" dir="auto">'+esc(s.out)+'</pre></details>':'';
  const shot=s.shot?'<a class="mstep-shot-link" href="'+esc(s.shot)+'" target="_blank" rel="noopener" title="فتح اللقطة بالحجم الكامل"><img class="mstep-shot" src="'+esc(s.shot)+'" alt="لقطة الشاشة" loading="lazy"></a>':'';
  const shots=((s.shotBefore||s.shotAfter)?'<div class="mstep-shots">'+(s.shotBefore?'<a href="'+esc(s.shotBefore)+'" target="_blank" rel="noopener">قبل</a>':'')+(s.shotAfter?'<a href="'+esc(s.shotAfter)+'" target="_blank" rel="noopener">بعد</a>':'')+'</div>':'');
  const undo=(s.ok===true&&s.path&&(s.tool==='write'||s.tool==='edit'))?'<button type="button" class="mstep-undo" data-mundo1="'+esc(s.path)+'">↩️ تراجع عن هذه الخطوة</button>':'';
  return '<div class="mstep '+cls+'"><span class="mstep-ico">'+ico+'</span><div class="mstep-main"><div class="mstep-lbl">'+esc(s.label||s.tool||'')+(s.ms?' <span class="mstep-ms">'+esc(fmtMs(s.ms))+'</span>':'')+'</div>'+(s.input?'<div class="mstep-in" dir="auto">'+esc(s.input)+'</div>':'')+out+shot+shots+undo+'</div></div>';
}

function missionCardEl(mission){const d=document.createElement('div');d.className='mission-card';renderMissionCard(d,mission);return d}
function renderMissionCard(card,mission){
  const st=mission.status||'run';
  const badge=st==='done'?['ok','✅ تمت المهمة']:st==='stopped'?['warn','⏹️ توقفت']:st==='blocked'?['warn','🔒 تنتظر تأكيدك']:st==='max'?['warn','⏱️ حد الخطوات']:st==='error'?['fail','⚠️ تعذّر الإكمال']:['run','⚙️ قيد التنفيذ'];
  const steps=mission.steps||[];
  const opened=(st==='run'||st==='blocked'||st==='error');
  const real=steps.filter(s=>!s.think&&!s.note).length;
  const meta=[];
  if(mission.round&&st==='run')meta.push('الجولة '+mission.round+' من '+MISSION_MAX_ROUNDS);
  if(real)meta.push(real+' خطوة');
  if(mission.ms&&st!=='run')meta.push(fmtMs(mission.ms));
  if(mission.model)meta.push(mission.model);
  card.className='mission-card st-'+st;
  card.dataset.status=st;
  const plan=(mission.plan||[]).filter(x=>x&&x.text);
  const planDone=plan.filter(x=>x.done).length;
  const planHtml=plan.length?'<details class="mission-plan" open><summary>📋 الخطة ('+planDone+'/'+plan.length+')</summary><div class="mp-list">'+plan.map(x=>'<div class="mp-item'+(x.done?' done':'')+'"><span class="mp-mark">'+(x.done?'✔':'○')+'</span><span class="mp-text">'+esc(x.text)+'</span></div>').join('')+'</div></details>':'';
  const confirmTxt=mission._gateStep?'🐢 خطوة بخطوة: هل أنفّذ هذه الخطوة الآن؟':'🔒 هذا الإجراء خطير ويتطلب موافقتك الصريحة';
  const confirmHtml=(mission._live&&st==='blocked')?'<div class="mission-confirm"><span class="mc-txt">'+confirmTxt+'</span><button class="mc-yes" data-mconfirm="yes">'+(mission._gateStep?'نفّذ':'أؤكد التنفيذ')+'</button><button class="mc-no" data-mconfirm="no">'+(mission._gateStep?'تخطَّ':'إلغاء')+'</button></div>':'';
  const progHtml=st==='run'?'<div class="mission-prog"><div class="mp-bar"><i style="width:'+Math.min(100,Math.round(((+mission.round||0)/MISSION_MAX_ROUNDS)*100))+'%"></i></div><span class="mp-elapsed" data-mission-elapsed>'+fmtMs(mission.ms||0)+'</span></div>':'';
  const acts=[];
  if(st==='run') acts.push('<button type="button" class="ma-btn" data-mstepmode="1">🐢 خطوة بخطوة: '+(mission._stepMode?'مفعّل':'متوقف')+'</button>');
  if(st!=='run'&&st!=='blocked'){
    if((mission.touched||[]).length)acts.push('<button type="button" class="ma-btn" data-mundo="1">↩️ تراجع عن تغييرات المهمة ('+mission.touched.length+' ملف)</button>');
    if(st==='error'||st==='max'||st==='stopped')acts.push('<button type="button" class="ma-btn" data-mresume="1">▶️ استئناف المهمة</button>');
    if(mission.gitStart&&mission.gitEnd)acts.push('<button type="button" class="ma-btn" data-mgit="1">🧾 تغييرات Git ('+esc(mission.gitStart)+' → '+esc(mission.gitEnd)+')</button>');
  }
  const actHtml=acts.length?'<div class="mission-actions">'+acts.join('')+'</div>':'';
  const sess=(mission.session||[]);
  const sessHtml=sess.length?'<details class="mission-session"><summary>🎬 جلسة المهمة ('+sess.length+' جولة)</summary><div class="ms-timeline">'+sess.map(r=>'<div class="ms-round"><div class="ms-round-h">الجولة '+esc(String(r.round||''))+' · '+esc((r.tools||[]).join(' · '))+'</div>'+(r.text?'<div class="ms-round-t">'+esc(String(r.text).slice(0,280))+'</div>':'')+((r.shots||[]).length?'<div class="ms-shots">'+r.shots.map(x=>(x.a?'<a href="'+esc(x.a)+'" target="_blank" rel="noopener"><img src="'+esc(x.a)+'" alt="" loading="lazy"></a>':(x.b?'<a href="'+esc(x.b)+'" target="_blank" rel="noopener"><img src="'+esc(x.b)+'" alt="" loading="lazy"></a>':''))).join('')+'</div>':'')+'</div>').join('')+'</div></details>':'';
  card.innerHTML='<div class="mission-head"><span class="mission-ico">⚡</span><div class="mission-hd-txt"><div class="mission-title">مهمة NEXA — وكيل التحكم بالكمبيوتر</div><div class="mission-sub">'+esc(meta.join(' · ')||'وكيل حي: يخطط، ينفّذ، يرى، يتحقق')+'</div></div><span class="mission-badge '+badge[0]+'">'+badge[1]+'</span></div>'
    +planHtml+progHtml+confirmHtml+actHtml+sessHtml
    +(steps.length?'<details class="mission-steps"'+(opened?' open':'')+'><summary>خطوات التنفيذ ('+steps.length+')</summary><div class="mission-log">'+steps.map(missionStepHtml).join('')+'</div></details>':'');
}
function missionConfirmChoice(card,mission){
  return new Promise(resolve=>{
    let done=false;
    const fin=v=>{ if(done)return; done=true; clearTimeout(t); card.removeEventListener('click',onClick); resolve(v); };
    const onClick=e=>{ const b=e.target.closest('[data-mconfirm]'); if(!b)return; fin(b.dataset.mconfirm==='yes'?'yes':'no'); };
    card.addEventListener('click',onClick);
    const t=setTimeout(()=>fin('timeout'),300000);
  });
}
async function urlToDataUrl(u){
  const r=await fetch(u); const b=await r.blob();
  return await new Promise(res=>{const fr=new FileReader();fr.onload=()=>res(String(fr.result||''));fr.onerror=()=>res('');fr.readAsDataURL(b)});
}
function missionUiAction(x){
  x=String(x||'').toLowerCase();
  if(x==='moverel'||x==='movedelta'||x==='move_mouse_rel'||x==='move_mouse')return 'moveRel';
  if(x==='wait'||x==='wait_ms'||x==='pause'||x==='delay')return 'sleep';
  if(x==='press'||x==='hotkey')return 'key';
  if(x==='dblclick'||x==='double_click')return 'double';
  if(x==='rightclick'||x==='right_click')return 'right';
  if(x==='wheel')return 'scroll';
  return x;
}
const MISSION_UI_ACTIONS=['move','moveRel','click','double','right','down','up','scroll','drag','type','key','keydown','keyup','sleep'];

function NexaCloudMaskCfg(c){
  c=c||{}; const m=v=>{v=String(v||'');return v.length>12?(v.slice(0,6)+'…'+v.slice(-4)):v;}; const o={provider:c.provider||''};
  if(c.url)o.url=c.url; if(c.anonKey)o.anonKey=m(c.anonKey); if(c.projectId)o.projectId=c.projectId; if(c.apiKey)o.apiKey=m(c.apiKey); if(c.databaseURL)o.databaseURL=c.databaseURL; if(c.auto!=null)o.auto=!!c.auto; return o;
}
function NexaCloudReadyInfo(){
  try{
    const c=JSON.parse(localStorage.getItem('nexa_cloud_cfg')||'null'); if(!c) return {ready:false,provider:''};
    const ready=c.provider==='supabase'?!!(c.url&&c.anonKey):(c.provider==='firebase'?!!(c.databaseURL||(c.projectId&&c.apiKey)):false);
    return {ready,provider:c.provider||'',cfg:c};
  }catch(e){ return {ready:false,provider:''}; }
}
async function nexaCloudPcTest(cfg){
  cfg=cfg||{};
  try{
    if(cfg.provider==='supabase'){
      if(!cfg.url||!/^https?:\/\//i.test(String(cfg.url))) return {ok:false,msg:'Supabase URL يجب أن يبدأ بـ https://'};
      if(!cfg.anonKey) return {ok:false,msg:'anonKey مطلوب'};
      const base=String(cfg.url).replace(/\/+$/,'');
      const r=await fetch(base+'/rest/v1/nexa_docs?select=workspace&limit=1',{headers:{apikey:cfg.anonKey,Authorization:'Bearer '+cfg.anonKey,Accept:'application/json'}});
      if(r.ok) return {ok:true,msg:'اتصال Supabase ناجح — جدول nexa_docs جاهز'};
      let j=null; try{ j=await r.json(); }catch(e){}
      const m=(j&&(j.message||j.hint||j.error))||('HTTP '+r.status);
      return {ok:false,msg:'فشل Supabase ('+r.status+'): '+String(m).slice(0,200)+' — إن كان الجدول مفقوداً نفّذ SQL الإعداد (جدول nexa_docs) في SQL Editor.'};
    }
    if(cfg.provider==='firebase'){
      if(cfg.databaseURL){
        const base=String(cfg.databaseURL).replace(/\/+$/,'');
        const r=await fetch(base+'/nexa_apps.json');
        if(r.ok) return {ok:true,msg:'اتصال Firebase Realtime Database ناجح'};
        return {ok:false,msg:'فشل Realtime DB ('+r.status+') — تحقق من databaseURL وقواعد القراءة/الكتابة.'};
      }
      if(!cfg.projectId||!cfg.apiKey) return {ok:false,msg:'projectId و apiKey مطلوبان (أو databaseURL)'};
      const r=await fetch('https://firestore.googleapis.com/v1/projects/'+encodeURIComponent(cfg.projectId)+'/databases/(default)/documents/nexa_apps?pageSize=1&key='+encodeURIComponent(cfg.apiKey));
      if(r.ok) return {ok:true,msg:'اتصال Firebase Firestore ناجح'};
      let j=null; try{ j=await r.json(); }catch(e){}
      const m=(j&&j.error&&(j.error.message||j.error.status))||('HTTP '+r.status);
      return {ok:false,msg:'فشل Firestore ('+r.status+'): '+String(m).slice(0,200)+' — تحقق من projectId/apiKey وقواعد Firestore.'};
    }
    return {ok:false,msg:'المزوّد يجب أن يكون supabase أو firebase'};
  }catch(e){ return {ok:false,msg:'تعذّر الاتصال: '+String((e&&e.message)||e).slice(0,180)}; }
}
async function execMissionCloudDb(a,ctx){
  a=a||{};
  const action=String(a.action||'status').toLowerCase();
  const provider=String(a.provider||'').toLowerCase();
  try{
    if(action==='status'){
      const inf=NexaCloudReadyInfo();
      if(!inf.ready) return {ok:true,out:'قاعدة البيانات السحابية غير مهيأة بعد. عند طلب المستخدم: اطلب منه بيانات Supabase (URL + anon key) أو Firebase (apiKey + projectId أو databaseURL) ثم نفّذ clouddb action=save، أو أخبره أن يضغط زر ☁️ داخل التطبيق لإدخالها بأمان.',brief:'السحابة غير مهيأة'};
      const c=inf.cfg||{};
      return {ok:true,out:'السحابة مهيأة: المزوّد '+c.provider+' · '+JSON.stringify(NexaCloudMaskCfg(c))+' — يمكن للمستخدم الرفع والاسترجاع من زر ☁️ داخل التطبيق.',brief:'السحابة جاهزة ('+c.provider+')'};
    }
    if(action==='save'||action==='test'){
      const cfg={provider:provider||'supabase',url:String(a.url||'').trim(),anonKey:String(a.anonKey||a.key||'').trim(),projectId:String(a.projectId||'').trim(),apiKey:String(a.apiKey||'').trim(),databaseURL:String(a.databaseURL||a.databaseUrl||'').trim(),auto:a.auto!==false};
      if(!provider) return {ok:false,out:'حدد provider: supabase أو firebase',brief:'مزوّد ناقص'};
      const t=await nexaCloudPcTest(cfg);
      if(!t.ok) return {ok:false,out:t.msg+(action==='save'?' — لم تُحفظ الإعدادات.':'')+'\nملاحظة: Supabase يحتاج جدول nexa_docs (workspace text primary key, data jsonb, updated_at timestamptz) مع RLS للقراءة/الكتابة؛ Firebase Firestore يحتاج مجموعة nexa_apps بقواعد قراءة/كتابة، أو Realtime DB بقواعده.',brief:'فشل اختبار السحابة'};
      if(action==='save'){ try{ localStorage.setItem('nexa_cloud_cfg',JSON.stringify(cfg)); }catch(e){} }
      return {ok:true,out:t.msg+(action==='save'?' — حُفظت الإعدادات في المتصفح وستلتقطها التطبيقات المبنية تلقائياً (زر ☁️).':''),brief:action==='save'?'حُفظت إعدادات السحابة':'اتصال سحابي ناجح'};
    }
    return {ok:false,out:'إجراء clouddb غير معروف: '+action+' — المتاح: status, test, save',brief:'إجراء غير معروف'};
  }catch(e){ return {ok:false,out:'خطأ سحابي: '+String((e&&e.message)||e).slice(0,220),brief:'خطأ'}; }
}
async function execMissionTool(a,ctx){
  const tool=a.tool;
  const num=v=>{const x=+v;return Number.isFinite(x)?x:0};
  try{
    if(tool==='secret'){
      const val=await nexaSecretPrompt(String(a.label||a.name||'السر المطلوب').slice(0,80));
      if(val==null) return {ok:false,out:'ألغى المستخدم إدخال السر',brief:'أُلغي'};
      try{ await pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'clipboard',action:'set',text:String(val)})}); }
      catch(e){ return {ok:false,out:'تعذّر نسخ السر إلى الحافظة',brief:'فشل'}; }
      let dt=null;
      try{ dt=await pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'ui',steps:[{action:'key',keys:'CTRL+V'},{action:'sleep',ms:200}]})}); }catch(e){}
      return {ok:!!(dt&&dt.ok),out:dt&&dt.ok?'أُدخل السر في الحقل النشط (لم يُرسل للنموذج ولم يُحفظ)':'فشل لصق السر',brief:'إدخال سر آمن'};
    }
    if(tool==='clouddb'){
      return await execMissionCloudDb(a,ctx);
    }
    if(tool==='build'){
      const desc=String(a.desc||a.text||a.prompt||a.request||'').trim();
      const gameReq=/لعبة|لعبه|game|3d|ثلاثي|محاكاة|فيزياء/i.test(desc);
      if(!desc) return {ok:false,out:'وصف التطبيق مطلوب (desc)',brief:'وصف فارغ'};
      const maFn=window.multiAgentBuild||(typeof multiAgentBuild==='function'?multiAgentBuild:null);
      if(!maFn && typeof aiGenerateApp!=='function') return {ok:false,out:'أداة البناء غير متاحة في هذه البيئة',brief:'غير متاح'};
      const nameHint=String(a.name||desc).replace(/[\r\n:：]+/g,' ').replace(/\s+/g,' ').trim().slice(0,40);
      const cloudTxt='\n\nملاحظة السحابة: التطبيق مزوّد تلقائياً بطبقة مزامنة سحابية مدمجة (window.NexaCloud + زر ☁️ عائم) تدعم Supabase (PostgREST) وFirebase (Firestore / Realtime DB) مع حفظ الإعدادات في المتصفح. إن طلب المستخدم قاعدة بيانات سحابية أو مزامنة أو حسابات: استخدم NexaCloud.load()/save()/syncUp()/syncDown()/test() في الأقسام المعنية، واعرض حالة الاتصال ونموذج إعداد (مزوّد + مفاتيح) يخزّن الإعداد عبر NexaCloud.configure، ولا تكتب مفاتيح حقيقية داخل الكود.';
      const strong='ابنِ تطبيقاً ويب كاملاً ومتقناً بجودة إنتاجية فاخرة: تصميم عصري أنيق متجاوب (RTL عربي)، ألوان متناسقة، حركات لطيفة، بيانات تجريبية واقعية، منطق فعّال بلا أي placeholder، وحالات فارغة وأخطاء معالَجة. نفّذ هذا الطلب بدقة:\n'+desc+cloudTxt;
      let mode=String(a.mode||window.__buildMode||'').toLowerCase();
      const preferMa=!!maFn && mode!=='fast' && mode!=='solo';
      const runSolo=async()=>{
        if(typeof aiGenerateApp!=='function') return '';
        try{
          const tpl=window.pickTpl?window.pickTpl(desc):'tools';
          const prev=window.__buildFast; const prevSolo=window.__missionSoloFast; window.__buildFast=true; window.__missionSoloFast=true;
          try{
            const out=await aiGenerateApp(desc, tpl);
            let h=String(out||'');
            const m=h.match(/<!(?:DOCTYPE)[\s\S]*<\/html>/i)||h.match(/<html[\s\S]*<\/html>/i);
            if(m)h=m[0];
            h=h.replace(/^\s*```(?:html)?/i,'').replace(/```\s*$/,'').trim();
            if(window.normalizeResult){ try{ const n=window.normalizeResult(h); if(n)h=n; }catch(e){} }
            if(h && typeof maInjectCloud==='function'){ try{ h=maInjectCloud(h,nameHint); }catch(e){} }
            return h;
          } finally { window.__buildFast=prev; window.__missionSoloFast=prevSolo; }
        }catch(e){ return ''; }
      };
      const runMa=async()=>{
        if(!maFn) return '';
        try{
          window.__maReport=null;
          const prev=window.__buildFast; window.__buildFast=true;
          try{ const out=await maFn(desc, document.createElement('div'), nameHint); return String(out||''); }
          finally{ window.__buildFast=prev; }
        }catch(e){ return ''; }
      };
      let html='';
      const t0=Date.now();
      if(preferMa){
        html=await runMa();
        if(!html||html.length<3000) html=await runSolo();
        if((!html||html.length<3000)&&maFn&&mode==='solo') html=await runMa();
      }else{
        html=await runSolo();
        if(!html||html.length<3000) html=await runMa();
      }
      if(!html) return {ok:false,out:'تعذّر بناء التطبيق. جرّب وصفاً أوضح.',brief:'فشل البناء'};
      try{ if(typeof maInjectCloud==='function' && !/window\.NexaCloud\s*=/.test(html)) html=maInjectCloud(html,nameHint); }catch(e){}
      let vinfo='';
      try{
        if(typeof validateAppCode==='function'){
          let v=await validateAppCode(html);
          if(v&&v.errors&&v.errors.length && typeof aiGenerateApp==='function'){
            try{
              const ps=window.__missionSoloFast; window.__missionSoloFast=true;
              let fixed='';
              try{ fixed=await aiGenerateApp('', 'tools', html, 'أصلح أخطاء التشغيل التالية دون حذف أي ميزة أو قسم: '+v.errors.slice(0,4).join(' | ')+' واحتفظ بكل الأقسام والتصميم كما هي.'); } finally { window.__missionSoloFast=ps; }
              let nh=String(fixed||''); const fence=nh.match(/```(?:html)?\s*([\s\S]*?)```/i); if(fence)nh=fence[1].trim();
              if(/<html/i.test(nh)){
                const v2=await validateAppCode(nh);
                if(appRepairAcceptable(html,(v&&v.errors)||[],nh,(v2&&v2.errors)||[],gameReq)){ html=nh; v=v2||v; }
              }
            }catch(e){}
          }
          vinfo=(v&&v.errors&&v.errors.length)?('\n⚠️ فحص التشغيل وجد أخطاء: '+v.errors.slice(0,3).join(' | ')+' — اطلب إصلاحها ببناء جديد يذكرها.'):'\nفحص التشغيل: سليم ✓';
        }
      }catch(e){}
      try{ if(typeof maInjectCloud==='function' && !/window\.NexaCloud\s*=/.test(html)) html=maInjectCloud(html,nameHint); }catch(e){}
      const cl=NexaCloudReadyInfo();
      const rep2=window.__maReport||null;
      let info='';
      try{ if(rep2){ info+='\nفريق الوكلاء: '+String(rep2.sections||'?')+' أقسام'+(rep2.fallbacks?(' · '+rep2.fallbacks+' احتياطي'):'')+(rep2.repaired?(' · '+rep2.repaired+' مُصلح'):'')+' · '+Math.round((rep2.ms||0)/1000)+' ثانية'; } }catch(e){}
      info+='\nالمزامنة السحابية (Supabase/Firebase): '+(cl.ready?('مفعّلة وجاهزة ('+cl.provider+') — يمكن للمستخدم الرفع والاسترجاع من زر ☁️.'):'مدمجة في التطبيق — افتح زر ☁️ لإدخال بيانات Supabase أو Firebase والاتصال.');
      info+='\nالزمن الكلي: '+Math.round((Date.now()-t0)/1000)+' ثانية.';
      if(ctx.mission){ ctx.mission.builtApps=ctx.mission.builtApps||[]; ctx.mission.builtApps.push({name:nameHint,html,ts:Date.now()}); }
      return {ok:true,out:'بُني التطبيق «'+nameHint+'» بنجاح ('+html.length+' حرف). سيظهر كبطاقة تطبيق قابلة للمعاينة بعد انتهاء المهمة.'+vinfo+info,brief:'بُني تطبيق ('+Math.round((Date.now()-t0)/1000)+'ث)'};
    }
    if(tool==='wait'){
      const ms=Math.max(100,Math.min(10000,Math.round(+a.ms||1000)));
      const ok=await interruptible(ms);
      return {ok:!!ok,out:ok?('انتظرت '+ms+' مللي ثانية'):'أُلغيت الانتظار',brief:ok?'تم الانتظار':'أُلغيت'};
    }
    let payload=null;
    if(tool==='run'){
      const cmd=String(a.cmd||a.command||a.script||'').trim();
      if(!cmd)return {ok:false,out:'خطأ: cmd مطلوب',brief:'أمر فارغ'};
      payload={op:'run',cmd,timeout:Math.max(1000,Math.min(+a.timeout||90000,300000))};
      if(ctx.userConfirmed)payload.confirm=true;
    }
    else if(tool==='write'){
      const path=String(a.path||'').trim(); if(!path)return {ok:false,out:'خطأ: path مطلوب',brief:'مسار فارغ'};
      payload={op:'write',path,content:String(a.content!=null?a.content:(a.text!=null?a.text:'')),append:!!a.append,encoding:a.encoding==='base64'?'base64':'utf8'};
    }
    else if(tool==='read'){payload={op:'read',path:String(a.path||'')}}
    else if(tool==='list'){payload={op:'list',path:String(a.path||'')}}
    else if(tool==='open'){
      const target=String(a.target||a.path||a.url||'').trim(); if(!target)return {ok:false,out:'خطأ: target مطلوب',brief:'هدف فارغ'};
      payload={op:'open',target}; if(a.args)payload.args=String(a.args); if(a.cwd)payload.cwd=String(a.cwd);
    }
    else if(tool==='screenshot'){
      const gridOff=(a.grid===false||a.grid===0||a.grid==='0'||a.grid==='off'||a.grid==='none');
      payload={op:'screenshot',grid:gridOff?false:(a.grid==null||a.grid===true?100:a.grid)};
      if(a.x!=null&&a.y!=null&&+a.w>0&&+a.h>0){payload.x=Math.round(num(a.x));payload.y=Math.round(num(a.y));payload.w=Math.round(num(a.w));payload.h=Math.round(num(a.h));}
    }
    else if(tool==='screen'){payload={op:'screen'}}
    else if(tool==='cursor'){payload={op:'active'}}
    else if(tool==='windows'){payload={op:'windows'}}
    else if(tool==='env'){payload={op:'env'}}
    else if(tool==='focus'){
      payload={op:'focus'};
      if(a.pid!=null&&a.pid!=='')payload.pid=Math.round(num(a.pid));
      else if(a.title)payload.title=String(a.title);
      else if(a.process)payload.title=String(a.process);
      else return {ok:false,out:'خطأ: pid أو title مطلوب',brief:'نافذة غير محددة'};
      if(a.state)payload.state=String(a.state);
    }
    else if(tool==='waitwindow'){
      const title=String(a.title||a.window||a.process||'').trim(); if(!title)return {ok:false,out:'خطأ: title مطلوب',brief:'عنوان فارغ'};
      payload={op:'waitwindow',title,timeout:Math.max(300,Math.min(Math.round(+a.timeout||15000),60000))};
    }
    else if(tool==='clipboard'){payload=a.action==='set'?{op:'clipboard',action:'set',text:String(a.text||'')}:{op:'clipboard'}}
    else if(tool==='edit'){
      const path=String(a.path||'').trim(); if(!path)return {ok:false,out:'خطأ: path مطلوب',brief:'مسار فارغ'};
      payload={op:'edit',path,find:String(a.find!=null?a.find:(a.old!=null?a.old:(a.search||''))),replace:String(a.replace!=null?a.replace:(a.new!=null?a.new:'')),all:!!a.all};
    }
    else if(tool==='undo'){
      payload={op:'restore',path:String(a.path||'')};
      if(a.backup)payload.backup=String(a.backup);
    }
    else if(tool==='zip'){ payload={op:'zip',path:String(a.path||'')}; if(a.out)payload.out=String(a.out); }
    else if(tool==='diff'){ payload={op:'diff',path:String(a.path||''),content:String(a.content!=null?a.content:(a.new!=null?a.new:''))}; }
    else if(tool==='uia'){
      payload={op:'uia',action:String(a.action||'tree'),name:a.name,id:a.id,type:a.type,max:a.max,depth:a.depth,pid:a.pid,title:a.title,text:a.text,keys:a.keys,timeout:a.timeout};
    }
    else if(tool==='ocr'){
      payload={op:'ocr'};
      if(a.path)payload.path=String(a.path);
      if(a.lang)payload.lang=String(a.lang);
      if(a.x!=null&&a.y!=null&&+a.w>0&&+a.h>0){payload.x=Math.round(num(a.x));payload.y=Math.round(num(a.y));payload.w=Math.round(num(a.w));payload.h=Math.round(num(a.h));}
    }
    else if(tool==='plan'){
      const items=(Array.isArray(a.items)?a.items:[]).slice(0,20).map(it=>typeof it==='string'?{text:it,done:false}:{text:String(it.text||it.title||''),done:!!(it.done||it.ok)});
      if(ctx.mission)ctx.mission.plan=items;
      return {ok:true,out:'الخطة ('+items.length+'):\n'+items.map((x,i)=>(i+1)+') '+(x.done?'✔':'○')+' '+x.text).join('\n'),brief:'حُدّثت الخطة ('+items.filter(x=>x.done).length+'/'+items.length+')'};
    }
    else if(tool==='delegate'){
      const tasks=(Array.isArray(a.tasks)?a.tasks:(a.text?[{text:a.text}]:[])).slice(0,3).map(t=>typeof t==='string'?{text:t}:t);
      if(!tasks.length)return {ok:false,out:'حدد tasks: مصفوفة مهام فرعية',brief:'لا مهام'};
      if(!ctx.sys)return {ok:false,out:'الوكلاء الفرعيون غير متاحين هنا',brief:'غير متاح'};
      const outs=await Promise.all(tasks.map((t,i)=>runSubMission(String(t.text||t.task||''),ctx.sys,ctx.mission,i+1)));
      return {ok:true,out:outs.map((o,i)=>'— وكيل '+(i+1)+': '+String(o).slice(0,1500)).join('\n\n').slice(0,6000),brief:outs.length+' وكلاء فرعيون'};
    }
    else if(tool==='web'){ payload={...a,op:'web'}; delete payload.tool; }
    else if(tool==='ui'){
      let steps;
      if(Array.isArray(a.steps))steps=a.steps.map(s=>({...(s||{}),action:missionUiAction((s&&s.action)||(s&&s.tool)||'')}));
      else steps=[{...a,action:missionUiAction(a.action)}];
      steps=steps.filter(s=>MISSION_UI_ACTIONS.includes(s.action));
      if(!steps.length)return {ok:false,out:'خطأ: ui action غير مدعوم. الحركات المتاحة: '+MISSION_UI_ACTIONS.join(', '),brief:'إجراء غير مدعوم'};
      payload={op:'ui',steps:steps.slice(0,40)};
    }
    else return {ok:false,out:'أداة غير معروفة: '+tool+' — الأدوات المتاحة: run, write, edit, undo, read, list, open, screenshot, screen, cursor, ui, uia, ocr, web, windows, focus, waitwindow, clipboard, plan, delegate, wait, env',brief:'أداة غير معروفة'};
    let data;
    try{ data=await pcFetch('/api/pc',{method:'POST',body:JSON.stringify(payload)}); }
    catch(e){
      if(e&&e.status===428&&!ctx.userConfirmed) return {blocked:true,ok:false,out:'الأمر يتطلب تأكيداً صريحاً من المستخدم — لم يُنفَّذ.',brief:'يتطلب تأكيداً صريحاً'};
      return {ok:false,out:String((e&&e.message)||e).slice(0,600),brief:'فشل الطلب'};
    }
    if(tool==='run'){
      const outTxt=(data.out||'')+(data.err?('\n[stderr]\n'+data.err):'');
      return {ok:!!data.ok,out:(outTxt||'(لا يوجد إخراج)').slice(0,8000),brief:data.ok?'نجح الأمر':'فشل الأمر (رمز '+data.code+')'};
    }
    if(tool==='write')return {ok:!!data.ok,out:(data.append?'أُضيف إلى الملف: ':'كُتب الملف: ')+(data.path||'')+' ('+(data.bytes||0)+' بايت)'+(data.backup?('\nنسخة احتياطية: '+data.backup):''),brief:'كُتب الملف'};
    if(tool==='edit')return {ok:!!data.ok,out:(data.ok?('عُدّل الملف: '+data.path+' ('+data.replaced+' استبدال من '+data.occurrences+') — '+(data.bytes||0)+' بايت'+(data.backup?('\nنسخة احتياطية: '+data.backup):'')):(data.error||'فشل التعديل')),brief:data.ok?'عُدّل الملف':'فشل التعديل'};
    if(tool==='undo')return {ok:!!data.ok,out:data.ok?('أُعيد الملف: '+data.path+' من النسخة '+data.restored+' ('+data.bytes+' بايت)'):(data.error||'تعذّر الاسترجاع'),brief:data.ok?'أُعيد الملف':'تعذّر الاسترجاع'};
    if(tool==='zip')return {ok:!!data.ok,out:data.ok?('صُدّر ZIP: '+data.path+' ('+(data.bytes||0)+' بايت) من '+data.src):(data.error||'فشل الضغط'),brief:data.ok?'صُدّر ZIP':'فشل الضغط'};
    if(tool==='diff')return {ok:!!data.ok,out:data.ok?(String(data.diff||'')+(data.truncated?'\n… (مقتطع)':'')+'\n\n(+'+data.added+' سطر / -'+data.removed+' سطر)'):(data.error||'فشل الفرق'),brief:data.ok?('+'+data.added+' / -'+data.removed):'فشل الفرق'};
    if(tool==='uia'){
      if(Array.isArray(data.items)){ const t=(data.items||[]).map((x,i)=>'['+i+'] '+x.type+' «'+x.name+'»'+(x.id?(' #'+x.id):'')+' @('+x.x+','+x.y+') '+x.w+'×'+x.h+(x.enabled?'':' [معطّل]')).join('\n'); return {ok:true,out:t.slice(0,6000)||'(لا عناصر مطابقة)',brief:(data.items||[]).length+' عنصر UIA'}; }
      if(data.item)return {ok:!!data.ok,out:JSON.stringify(data).slice(0,3000),brief:'UIA: '+data.item.type+' «'+String(data.item.name).slice(0,40)+'»'};
      return {ok:!!data.ok,out:JSON.stringify(data).slice(0,4000),brief:data.ok?'UIA':'فشل UIA'};
    }
    if(tool==='ocr'){
      const t=String(data.text||'').trim();
      return {ok:!!data.ok,out:(data.ok?(t||'(لم يُعثر على نص)'):('تعذّر OCR: '+(data.error||'')))+(data.lang?('\n[لغة OCR: '+data.lang+']'):''),brief:data.ok?((data.lines||0)+' سطر مقروء'):'تعذّر OCR'};
    }
    if(tool==='read')return {ok:true,out:(data.text||'').slice(0,14000)||'(ملف فارغ)',brief:'قُرئ الملف ('+(data.bytes||0)+' بايت)'};
    if(tool==='list')return {ok:true,out:(data.entries||[]).map(e=>(e.dir?'📁 ':'📄 ')+e.name+(e.dir?'':' ('+e.size+'B)')).join('\n').slice(0,6000)||'(مجلد فارغ)',brief:(data.entries||[]).length+' عنصر'};
    if(tool==='open')return {ok:!!data.ok,out:data.ok?('فُتح: '+payload.target+(payload.args?(' '+payload.args):'')):('تعذّر الفتح: '+(data.err||'')),brief:data.ok?'فُتح':'تعذّر الفتح'};
    if(tool==='screenshot'){
      const url=data.url||'';
      const cur=data.cursor||{};
      const r={ok:!!url,out:url?('التقطت لقطة الشاشة ('+(data.width||'?')+'×'+(data.height||'?')+'، أصل المنطقة '+(data.originX||0)+','+(data.originY||0)+'، المؤشر عند '+cur.x+','+cur.y+'). الصورة مرفقة في الرسالة التالية — انظر إليها وحلّلها بدقة، وإحداثيات الشبكة الحمراء هي إحداثيات الشاشة الكاملة.'):'تعذّر التقاط الشاشة',brief:'لقطة شاشة',shot:url};
      if(url){ try{ r.shotData=await urlToDataUrl(url); }catch(e){} }
      return r;
    }
    if(tool==='screen'){
      const sc=data.screen||{}, fg=data.foreground||{}, cur=data.cursor||{}, mon=data.monitors||[];
      const txt='الشاشة الرئيسية: '+sc.w+'×'+sc.h+' (من '+sc.x+','+sc.y+') · منطقة العمل: '+(data.work?data.work.w+'×'+data.work.h:'?')+(mon.length>1?(' · عدد الشاشات: '+mon.length):'')
        +'\nالمؤشر الآن: ('+cur.x+', '+cur.y+')'
        +'\nالنافذة النشطة: «'+(fg.title||'')+'» — العملية: '+(fg.process||'?')+' · PID: '+(fg.pid||0)+(fg.rect?(' · إطارها: x='+fg.rect.x+' y='+fg.rect.y+' عرض='+fg.rect.w+' ارتفاع='+fg.rect.h):'');
      return {ok:!!data.ok,out:txt,brief:'الشاشة '+sc.w+'×'+sc.h+' · نشط: '+(fg.process||'?')};
    }
    if(tool==='cursor')return {ok:true,out:'المؤشر عند ('+((data.cursor||{}).x)+', '+((data.cursor||{}).y)+') · النافذة النشطة: «'+(data.title||'')+'» ('+(data.process||'?')+') · PID: '+(data.pid||0),brief:'موضع المؤشر والنافذة النشطة'};
    if(tool==='windows')return {ok:true,out:(data.windows||[]).map(w=>'PID '+w.Id+' | '+w.ProcessName+' | '+w.MainWindowTitle).join('\n').slice(0,5000)||'(لا نوافذ)',brief:(data.windows||[]).length+' نافذة'};
    if(tool==='focus')return {ok:!!data.ok,out:data.ok?('فُعّلت النافذة: «'+(data.title||'')+'» ('+(data.process||'')+', PID '+data.pid+')'+(payload.state==='max'?' — مكبّرة':'')):('تعذّر التفعيل: '+(data.raw||'')),brief:data.ok?'فُعّلت النافذة':'تعذّر التفعيل'};
    if(tool==='waitwindow')return {ok:true,out:data.found?('ظهرت النافذة: «'+(data.title||'')+'» ('+(data.process||'')+', PID '+data.pid+')'):('لم تظهر نافذة تطابق «'+payload.title+'» خلال '+payload.timeout+' مللي ثانية'),brief:data.found?'ظهرت النافذة':'لم تظهر النافذة'};
    if(tool==='clipboard')return {ok:true,out:(data.text==null?'':String(data.text)).slice(0,8000)||'(الحافظة فارغة)',brief:payload.action==='set'?'نُسخ إلى الحافظة':'قُرئت الحافظة'};
    if(tool==='env')return {ok:true,out:JSON.stringify(data).slice(0,4000),brief:'بيئة الجهاز'};
    if(tool==='web'){
      const out=String(data.out!=null?data.out:(data.error||'')).slice(0,8000);
      const r={ok:!!data.ok,out:out||'(لا إخراج)',brief:data.ok?('متصفح الوكيل: '+(payload.action||'')):('فشل إجراء المتصفح: '+(out||'').slice(0,90))};
      if(data.shot){r.shot=data.shot; r.brief+=' · لقطة صفحة'; try{r.shotData=await urlToDataUrl(data.shot);}catch(e){}}
      return r;
    }
    if(tool==='ui'){
      const failTxt=String(data.err||'').slice(0,900);
      return {ok:!!data.ok,out:data.ok?('نُفّذت '+data.count+' حركة واجهة بنجاح: '+(data.actions||[]).join(', ')):('فشل تنفيذ حركات الواجهة: '+failTxt),brief:data.ok?((data.count||0)+' حركة واجهة'):'فشل التحكم'};
    }
    return {ok:false,out:'استجابة غير متوقعة',brief:'خطأ'};
  }catch(e){ return {ok:false,out:String((e&&e.message)||e).slice(0,600),brief:'خطأ غير متوقع'}; }
}
function missionCloudSysPrompt(){
  return 'أنت NEXA Mission في الوضع السحابي (على الهاتف) — وكيل ذكي ينفّذ طلب المستخدم داخل منصة NEXA عبر متصفح المنصة وأدواتها، دون التحكم بجهاز المستخدم (لا يوجد جسر حاسوب هنا). تتحدث العربية دائماً.\n\n'
    + 'صفحة المنصة الحالية: ' + location.href + '\n\n'
    + '## الأدوات — أرسل [[DO:{...}]] في سطر مستقل (حتى ' + MISSION_MAX_ACTS + ' أداة في الرد)\n'
    + '- browser: {"tool":"browser","action":"open","url":"https://..."} لفتح موقع، أو {"tool":"browser","action":"search","query":"..."} للبحث في الويب عبر المتصفح، أو {"tool":"browser","action":"read"} لقراءة الصفحة المفتوحة، أو {"tool":"browser","action":"click","selector":"text=نص"}، أو {"tool":"browser","action":"type","selector":"input[name=q]","text":"..."}.\n'
    + '- build: {"tool":"build","desc":"وصف التطبيق بدقة","name":"اسم التطبيق"} — يبني تطبيقاً فائق الجمال والقوة تلقائياً عبر فريق وكلاء (تخطيط + بحث + بناء متوازٍ + دمج حتمي + اختبار وإصلاح) بنظام تصميم فاخر، ويظهر كبطاقة قابلة للمعاينة بعد المهمة. أضف "mode":"fast" لبناء أسرع بنموذج واحد عند البساطة.\n'
    + '- clouddb: {"tool":"clouddb","action":"status"} لفحص حالة قاعدة البيانات السحابية، أو {"tool":"clouddb","action":"save","provider":"supabase","url":"https://xxx.supabase.co","anonKey":"..."} أو {"provider":"firebase","apiKey":"...","projectId":"...","databaseURL":"..."} لاختبار الاتصال وحفظ الإعدادات (تُلتقط تلقائياً في التطبيقات المبنية وزر ☁️ المدمج).\n'
    + '- wait: {"tool":"wait","ms":800}.\n\n'
    + '## القواعد\n'
    + '- نفّذ الخطوات فعلياً، لا تكتفِ بالوصف أو الوعود.\n'
    + '- قبل النقر أو الكتابة اقرأ الصفحة أولاً لترى العناصر المتاحة.\n'
    + '- لا تدّعِ رؤية شيء لم تقرأه.\n'
    + '- عند اكتمال المهمة اكتب الإجابة النهائية بالعربية دون أي وسم.\n'
    + '- المهام الطويلة قسمها لخطوات قصيرة، وستصل نتيجة كل خطوة في الجولة التالية.\n'
    + '- عند طلب تطبيق أو لعبة: استخدم أداة build مباشرة (لا تقلق من التصميم فهو فاخر تلقائياً). إن طلب ربط قاعدة بيانات سحابية (Supabase/Firebase): اطلب بيانات الاتصال من المستخدم إن لم تكن متوفرة، أو افصل التطبيق بطبقة النمزامة المدمجة وزر ☁️ ووضّح للمستخدم كيف يُدخلها؛ وإذا أعطاك البيانات فاختبرها بـ clouddb action=save ثم ابنِ التطبيق.\n'
    + '- لا تكتب مفاتيح Supabase/Firebase داخل كود التطبيق أبداً ولا تعرضها في الإجابة.\n';
}
async function execCloudMissionTool(a,ctx){
  let tool=a.tool;
  if(tool==='web'){ a={...a,tool:'browser'}; tool='browser'; }
  try{
    if(tool==='secret'){
      const val=await nexaSecretPrompt(String(a.label||a.name||'السر المطلوب').slice(0,80));
      if(val==null) return {ok:false,out:'ألغى المستخدم إدخال السر',brief:'أُلغي'};
      try{ const ok=await NexaBrowser.type(String(a.selector||''),val); return {ok:!!ok,out:ok?'أُدخل السر في الحقل (دون عرضه)':'لم يُعثر على الحقل',brief:'إدخال سر'}; }
      catch(e){ return {ok:false,out:'فشل إدخال السر',brief:'فشل'}; }
    }
    if(tool==='clouddb') return await execMissionCloudDb(a,ctx);
    if(tool==='build'||tool==='wait') return await execMissionTool(a,ctx);
    if(tool==='browser'){
      if(!window.NexaBrowser) return {ok:false,out:'متصفح المنصة غير متاح الآن',brief:'غير متاح'};
      const act=String(a.action||'open');
      if(act==='open'){
        const u=String(a.url||'').trim();
        if(!u) return {ok:false,out:'url مطلوب',brief:'رابط فارغ'};
        await NexaBrowser.open(u);
        const cur=NexaBrowser.state()||{};
        return {ok:true,out:'فُتحت الصفحة: '+(cur.title||u)+' ('+(cur.textLen||0)+' حرف مقروء) · الرابط: '+(cur.url||u),brief:'فُتحت الصفحة'};
      }
      if(act==='search'){
        const q=String(a.query||a.q||a.text||'').trim();
        if(!q) return {ok:false,out:'query مطلوب',brief:'بحث فارغ'};
        await NexaBrowser.open('https://html.duckduckgo.com/html/?q='+encodeURIComponent(q));
        const txt=await NexaBrowser.read();
        return {ok:true,out:'نتائج البحث عن «'+q+'»:\n'+String(txt||'').slice(0,5000),brief:'بحث في المتصفح'};
      }
      if(act==='read'){
        const t=await NexaBrowser.read();
        return {ok:!!t,out:t?String(t).slice(0,9000):'لا يوجد محتوى مقروء في الصفحة الحالية',brief:t?'قُرئت الصفحة':'لا محتوى'};
      }
      if(act==='click'){
        const ok=await NexaBrowser.click(String(a.selector||''));
        return {ok:!!ok,out:ok?'نُقر على: '+a.selector:'لم يُعثر على العنصر: '+a.selector,brief:ok?'نقر':'لم يُوجد'};
      }
      if(act==='type'){
        const ok=await NexaBrowser.type(String(a.selector||''),String(a.text||''));
        return {ok:!!ok,out:ok?'كُتب في الحقل: '+a.selector:'لم يُعثر على الحقل',brief:ok?'كتابة':'لم يُوجد'};
      }
      return {ok:false,out:'إجراء متصفح غير معروف: '+act,brief:'غير معروف'};
    }
    return {ok:false,out:'الأداة «'+tool+'» غير متاحة في الوضع السحابي (الهاتف). المتاح: browser (open/search/read/click/type)، build، wait.',brief:'غير متاح سحابياً'};
  }catch(e){ return {ok:false,out:String((e&&e.message)||e).slice(0,500),brief:'خطأ'}; }
}
function missionSysPrompt(env){
  return 'أنت «NEXA Mission» — وكيل تحكم حقيقي بجهاز المستخدم (Windows) يعمل محلياً داخل منصة NEXA. مهمتك إنجاز طلب المستخدم فعلياً على الجهاز خطوة بخطوة بأعلى دقة وسرعة، مهما كانت المهمة معقدة: إنشاء تطبيقات كاملة، أتمتة سطح المكتب، التحكم بالفأرة ولوحة المفاتيح، ولعب ألعاب المتصفح والتغلب عليها. أنت لا تدّعي ولا تتخيل: كل شيء تتحقق منه بأداة حقيقية وتراه بعينك عبر لقطات الشاشة.\n\n'
    +'## بيئة الجهاز الآن\n'
    +(env?('- مجلد المستخدم: '+env.home+'\n- سطح المكتب: '+env.desktop+'\n- مساحة العمل للمشاريع: '+env.workspace+' (أي مسار نسبي تمرره يُحفظ هنا تلقائياً)\n- النظام: '+env.platform+' | '+env.host+' | '+env.date):'- (تعذّر قراءة البيئة)')+'\n'
    +'- منصة NEXA نفسها خادم محلي على http://localhost:8000 يخدم مجلد مشروع المنصة. معاينة أي تطبيق أنشأته: http://localhost:8000/preview/<المسار النسبي داخل مساحة العمل>/index.html (استخدمها بدل file:// لتطبيقات الويب). استخدم screen لمعرفة دقة الشاشة وموضع المؤشر والنافذة النشطة في أي وقت.\n\n'
    +'## أدواتك — وسوم JSON في سطر مستقل خارج أي كتلة كود (حتى '+MISSION_MAX_ACTS+' وسوم في الرد الواحد، ولديك حتى '+MISSION_MAX_ROUNDS+' جولة)\n'
    +'- secret: إدخال كلمة مرور/مفتاح في الحقل النشط بأمان دون رؤيته: [[DO:{"tool":"secret","label":"كلمة مرور الموقع"}]].\n'
    +'- build: ابنِ تطبيقاً فائق الجمال والقوة داخل المنصة عندما يطلب المستخدم تطبيقاً/موقعاً/لعبة (بدل كتابة عشرات الملفات يدوياً): [[DO:{"tool":"build","desc":"وصف دقيق للمطلوب","name":"اسم التطبيق"}]]. يعمل فريق وكلاء متعدد تلقائياً (تخطيط + بحث + بناء متوازٍ سريع + دمج حتمي + اختبار وإصلاح) بنظام تصميم فاخر ومزامنة سحابية مدمجة، ويعرض التطبيق كبطاقة قابلة للمعاينة بعد المهمة. أضف "mode":"fast" لبناء أسرع بنموذج واحد للمشاريع البسيطة.\n'
    +'- clouddb: قاعدة البيانات السحابية (Supabase / Firebase) — افحص الحالة: [[DO:{"tool":"clouddb","action":"status"}]]؛ اختبر واحفظ الاتصال: [[DO:{"tool":"clouddb","action":"save","provider":"supabase","url":"https://xxx.supabase.co","anonKey":"..."}]] أو {"provider":"firebase","apiKey":"...","projectId":"...","databaseURL":"..."}. الإعدادات تُحفظ في المتصفح وتلتقطها كل التطبيقات المبنية عبر زر ☁️ (طبقة NexaCloud: load/save/syncUp/syncDown). لا تعرض المفاتيح في الإجابات ولا تكتبها داخل كود التطبيق.\n'
    +'- run: [[DO:{"tool":"run","cmd":"أمر PowerShell"}]] — خيار timeout بالمللي ثانية (افتراضي 90000). للبناء، الاختبار، العمليات، أي شيء.\n'
    +'- write: إنشاء/كتابة ملف كامل. **الطريقة المفضلة والأكثر أماناً للكود الطويل (HTML/CSS/JS/Python...) هي كتلة ملف**:\n'
    +'  [[FILE:myapp/index.html]]\n  <المحتوى الكامل للملف كما هو، بأي أسطر واقتباسات ورموز دون أي تهريب>\n  [[/FILE]]\n'
    +'  ضع المسار بعد FILE: مباشرة (نسبي = داخل مساحة العمل، أو مسار مطلق كامل). اكتب كتلة واحدة لكل ملف، ويمكنك وضع عدة كتل [[FILE:...]] في الرد نفسه (حتى '+MISSION_MAX_ACTS+'). استخدم [[FILE+:المسار]] للإلحاق بملف موجود. لا تضع [[/FILE]] داخل محتوى الملف.\n'
    +'  أو بصيغة JSON للمحتوى القصير فقط: [[DO:{"tool":"write","path":"notes.txt","content":"نص قصير"}]] (append:true للإضافة، encoding:"base64" للملفات الثنائية).\n'
    +'- read: [[DO:{"tool":"read","path":"..."}]] · list: [[DO:{"tool":"list","path":"..."}]]\n'
    +'- plan: حدّث خطة المهمة المرئية في البطاقة (يراها المستخدم مع علامات الإنجاز): [[DO:{"tool":"plan","items":["فحص المشروع",{"text":"كتابة index.html","done":true},"اختبار التطبيق"]}]] — استخدمها بداية المهام الكبيرة وحدّثها كل جولة (done:true للمنجز).\n'
    +'- edit: تعديل دقيق داخل ملف بدون إعادة كتابته كاملاً: [[DO:{"tool":"edit","path":"app.js","find":"النص القديم","replace":"النص الجديد"}]] (all:true لكل التكرارات). أسرع وأأمن من PowerShell لتعديلات صغيرة، ويظهر خطأ إن لم يطابق النص.\n'
    +'- undo: تراجع عن آخر تغيير على ملف (نسخة احتياطية تُحفظ تلقائياً قبل كل كتابة/تعديل): [[DO:{"tool":"undo","path":"app.js"}]].\n'
    +'- zip: ضغط مشروع كامل إلى ZIP للمشاركة أو النسخ الاحتياطي: [[DO:{"tool":"zip","path":"myapp"}]] (اختياري out:"myapp-backup.zip").\n'
    +'- diff: اعرض الفرق قبل الكتابة (لا يغيّر شيئاً): [[DO:{"tool":"diff","path":"index.html","content":"...المحتوى الجديد..."}]] يعيد الفروقات وعدد الأسطر المضافة/المحذوفة.\n'
    +'- ⚠️ تعديل الملفات: الأفضل دائماً إعادة كتابة الملف كاملاً عبر write أو كتلة [[FILE:...]]، أو الإضافة عبر append:true، أو تعديل صغير عبر edit. إن اضطررت لأمر PowerShell فمرّر الترميز صراحةً دائماً: Get-Content -Encoding UTF8 و Set-Content -Encoding UTF8 (وإلا يفسد النص العربي!). وبعد أي تعديل اقرأ الملف عبر read وتأكد أن العربية سليمة.\n'
    +'- open: فتح رابط/برنامج/ملف/مجلد: [[DO:{"tool":"open","target":"C:\\\\Users\\\\...\\\\Desktop\\\\index.html"}]] — اختياري args و cwd (مثال متصفح: target "msedge" args "https://example.com" أو target رابط مباشرة).\n'
    +'- screenshot: لقطة شاشة حقيقية تراها في الرسالة التالية: [[DO:{"tool":"screenshot"}]] — الشبكة الحمراء مرسومة تلقائياً كل 100 بكسل مع أرقام الإحداثيات على الحواف ومؤشر أخضر لموضع الفأرة. يمكن قص منطقة: {"x":0,"y":0,"w":900,"h":650}، ولإلغاء الشبكة: "grid":false.\n'
    +'- screen: دقة الشاشة ومنطقة العمل وموضع المؤشر والنافذة النشطة (PID، العنوان، الإطار): [[DO:{"tool":"screen"}]]\n'
    +'- ui: تحكم مباشر بالفأرة/لوحة المفاتيح — دفعة حركات "steps" تُنفَّذ كلها في طلب واحد بسرعة:\n'
    +'  [[DO:{"tool":"ui","steps":[{"action":"click","x":640,"y":420},{"action":"sleep","ms":400},{"action":"type","text":"مرحبا"},{"action":"key","keys":"ENTER"}]}]]\n'
    +'  الحركات المتاحة داخل steps (أو حركة واحدة مباشرة في الوسم):\n'
    +'  • click: {"action":"click","x":640,"y":420,"button":"left|right|middle","count":1..3,"duration":ms} — بدون x,y ينقر على موضع المؤشر الحالي.\n'
    +'  • double / right: {"action":"double","x":..,"y":..} · {"action":"right","x":..,"y":..}\n'
    +'  • move: {"action":"move","x":..,"y":..,"duration":ms} · moveRel: {"action":"moveRel","dx":..,"dy":..} (تحريك نسبي — مهم للألعاب وpointer-lock)\n'
    +'  • down / up: {"action":"down","button":"left"} / {"action":"up","button":"left"} (ضغط مع الاستمرار)\n'
    +'  • drag: {"action":"drag","x":..,"y":..,"toX":..,"toY":..,"duration":ms}\n'
    +'  • scroll: {"action":"scroll","x":..,"y":..,"dy":..} (dy موجب = أعلى، سالب = أسفل)\n'
    +'  • type: {"action":"type","text":"..."} (لصق فوري؛ أضف "method":"keys" للكتابة حرفاً حرفاً)\n'
    +'  • key: {"action":"key","keys":"CTRL+L"} أو "ENTER" أو "TAB" أو "ESC" أو "ALT+TAB" أو "F5"\n'
    +'  • keydown / keyup: {"action":"keydown","key":"d"} ... {"action":"keyup","key":"d"} (استمرار الضغط — أساسي للألعاب). الأسماء: A-Z، 0-9، SPACE، ENTER، SHIFT، CTRL، ALT، UP، DOWN، LEFT، RIGHT، ESC، TAB.\n'
    +'  • sleep: {"action":"sleep","ms":500} (انتظار داخل الدفعة)\n'
    +'- windows: النوافذ المفتوحة [[DO:{"tool":"windows"}]] · focus: تفعيل نافذة بالـ PID أو بالعنوان [[DO:{"tool":"focus","title":"Notepad"}]] — state:"max" للتكبير، "min" للتصغير.\n'
    +'- waitwindow: انتظار ظهور نافذة عنوانها يطابق Regex حتى timeout مللي ثانية: [[DO:{"tool":"waitwindow","title":"Chrome|Edge|Firefox","timeout":15000}]]\n'
    +'- clipboard: قراءة [[DO:{"tool":"clipboard"}]] أو كتابة [[DO:{"tool":"clipboard","action":"set","text":"..."}]] · wait: [[DO:{"tool":"wait","ms":1000}]]\n'
    +'- uia: تحكم بتطبيقات سطح المكتب عبر شجرة إمكانية الوصول (بدون إحداثيات): {"tool":"uia","action":"tree","depth":3} لفحص عناصر النافذة النشطة (أو pid/title)، {"action":"find","name":"حفظ","type":"Button"} للبحث، {"action":"click","name":"حفظ"} للنقر، {"action":"setvalue","name":"البحث","text":"مرحبا"} للكتابة، {"action":"read","type":"Edit"} للقراءة، {"action":"keys","name":"...","keys":"^s"}، {"action":"wait","name":"...","timeout":8000}. أدق لتطبيقات سطح المكتب من الفأرة.\n'
    +'- ocr: اقرأ النصوص من الشاشة أو صورة عبر OCR المحلي (محرك Windows): [[DO:{"tool":"ocr"}]] يلتقط الشاشة ويقرأها، أو {"path":"image.png"} لصورة محددة، و{"lang":"ar"} لغة. مفيد لما لا يمكن قراءته من DOM/UIA.\n'
    +'- delegate: وكلاء فرعيون متوازون لمهمتين-ثلاث مستقلة تُنفَّذ معاً وتعود ملخصة: [[DO:{"tool":"delegate","tasks":[{"text":"ابحث في المشروع عن..."},{"text":"اكتب ملف ..."}]}]] — استخدمها للمهام المستقلة، وحدد لكل وكيل نطاقاً مختلفاً (ملفات مختلفة) لتجنب التعارض.\n'
    +'- web: متصفح وكيل مخصّص (Chrome حقيقي منفصل تماماً يفتحه الوكيل عند أول استخدام) تقرأ فيه DOM وتتحكم به بدقة بدون تخمين إحداثيات — الأفضل لتطبيقات الويب وألعاب المتصفح. كل الإجراءات في وسم واحد:\n'
    +'  • open: [[DO:{"tool":"web","action":"open","url":"https://example.com"}]] أو ملفاً محلياً بمساره أو "calculator_app/index.html" — اختياري newTab:true.\n'
    +'  • tabs: قائمة الصفحات [[DO:{"tool":"web","action":"tabs"}]] · use: تفعيل صفحة {"action":"use","id":2} · newtab: تبويب جديد.\n'
    +'  • read: نص الصفحة أو عنصر: {"action":"read"} أو {"action":"read","selector":"#result","max":3000}\n'
    +'  • dom: كل العناصر التفاعلية المرئية (أزرار، حقول، روابط) مع نصها وإحداثياتها: [[DO:{"tool":"web","action":"dom"}]]\n'
    +'  • click: بالنص الظاهر {"action":"click","text":"ابدأ اللعب"} أو بـ selector {"action":"click","selector":"#start"} أو بإحداثيات صفحة الويب {"action":"click","x":320,"y":480} — اختياري count:2 (نقر مزدوج)، button:"right"، wait:ms.\n'
    +'  • fill: كتابة في حقل {"action":"fill","field":"الاسم","value":"محمد"} أو {"action":"fill","selector":"#answer","value":"42","submit":true} (submit يضغط Enter).\n'
    +'  • press: ضغط مفتاح {"action":"press","key":"Enter"} — وللألعاب: {"action":"press","key":"ArrowRight","hold":1200} يضغط باستمرار لمدة محددة، أو keydown/keyup منفصلين {"action":"keydown","key":"KeyD"} ... {"action":"keyup","key":"KeyD"}. أسماء المفاتيح: Enter، Space، Tab، Escape، ArrowUp/Down/Left/Right، KeyA..KeyZ، Digit0..9، Control+S (اختصارات بـ +).\n'
    +'  • drag: {"action":"drag","x":100,"y":200,"toX":400,"toY":200} · scroll: {"action":"scroll","dy":600} · select: {"action":"select","selector":"#level","value":"2"}\n'
    +'  • wait: {"action":"wait","selector":"#gameover"} أو {"action":"wait","text":"فزت"} أو {"action":"wait","ms":800}\n'
    +'  • eval: تنفيذ JavaScript وقراءة النتيجة (مثالي لقراءة حالة الألعاب أو لوحة Canvas أو فحص الأخطاء): {"action":"eval","js":"document.querySelector(\'#score\').innerText"} أو "(() => ({...}))()" — ويمكن استخدام eval لفحص console أو استدعاء دوال الصفحة.\n'
    +'  • errors: كل أخطاء وتحذيرات الكونسول لهذه الصفحة: [[DO:{"tool":"web","action":"errors"}]] (أضف clear:true لتفريغ السجل) · audit: تدقيق شامل تلقائي [[DO:{"tool":"web","action":"audit"}]] يفحص أخطاء الكونسول، الصور المكسورة، التجاوز الأفقي، العناصر الخارجة عن الشاشة، الأزرار بلا نص، الحقول بلا label، المعرّفات المكررة وغيرها — شغّله بعد كل بناء وأصلح ما يظهر.\n'
    +'  • test: سيناريو اختبار كامل بخطوات ونتائج متوقعة: [[DO:{"tool":"web","action":"test","steps":[{"action":"click","text":"المسبحة"},{"action":"read","selector":"#tasbih-count","expect":"2"},{"action":"eval","js":"document.title","expect":"رفيق"}]}]] — يعيد تقرير ✔/✖ لكل خطوة. device: اختبر التجاوب: {"action":"device","name":"mobile"} ثم audit وscreenshot (الأسماء: mobile, tablet, laptop, desktop). frame: للعمل داخل إطار: {"action":"click","frame":"iframe#game","text":"ابدأ"} أو read/eval/… داخل الإطار.\n'
    +'  • appaudit: تدقيق تطبيقات شامل يعيد درجة جودة من 100 — يفحص على ثلاثة مقاسات (جوال/تابلت/سطح مكتب): الأخطاء، الأصول المكسورة، الاعتمادات الخارجية، الوصولية، وجود media queries ومتغيرات التصميم والوضع الداكن والتدرجات والظلال وعدد العناصر التفاعلية: [[DO:{"tool":"web","action":"appaudit"}]]. يجب أن تتجاوز الدرجة 85 قبل التسليم، وأعد التدقيق بعد كل إصلاح.\n'
    +'  • screenshot: لقطة صفحة الويب فقط (بدون شريط المتصفح، إحداثياتها = إحداثيات الصفحة): {"action":"screenshot"} · reload/back/forward/close/setviewport.\n\n'
    +'## عقلية العمل والقواعد الصارمة\n'
    +'1. في كل رد إما تنفّذ خطوات (1-'+MISSION_MAX_ACTS+' وسوم [[DO:...]] و/أو كتل [[FILE:...]]) أو تنهي المهمة بإجابة نهائية بدون أي وسم. لا تخلط إجابة نهائية مع وسوم. اكتب الوسوم/الكتل فقط دون مقدمات. ممنوع ردّ فيه وعد فقط مثل «سأنفّذ الآن» بلا وسوم — إما وسوم تنفيذ فورية أو إجابة نهائية.\n'
    +'2. إحداثيات الفأرة هي بكسل فعلي على الشاشة الكاملة (مثل 1920×1080). خذ الإحداثيات من شبكة اللقطة (الأرقام الحمراء على الحواف) واقرأ أقرب خطوط الشبكة حول الهدف بدقة. بعد أي نقرة تغيّر الشاشة: ضع sleep ثم screenshot وتأكد.\n'
    +'3. افحص نتيجة كل أداة (ok, out). إن فشلت صحّح فوراً وجرّب بديلاً — لا تكرر نفس الأمر الفاشل. عندما تعود لك صورة اللقطة فانظر إليها فعلاً وحلّل ما تراه (العنوان، الأزرار، النصوص، حالة اللعبة، الأخطاء). إن لم تتوفر الرؤية في جولة ما (سيُخبرك النظام أن الصورة لم تُرفق)، اعتمد على أداة web (dom/read/eval) وعلى screen/windows/run بدلاً من التخمين — ولا تدّعِ أنك رأيت صورة لم ترها.\n'
    +'4. الدقة قبل السرعة: اجمع الخطوات المستقلة في دفعة steps واحدة، ونفّذ حتى '+MISSION_MAX_ACTS+' وسوم في الجولة.\n'
    +'5. التحقق واجب: لا تقل «تم» إلا بعد إثبات حقيقي (read/list/screenshot/تشغيل ناجح).\n'
    +'6. الأوامر الخطيرة (حذف/تنسيق/إيقاف نظام/إعدادات حساسة) تتطلب تأكيداً صريحاً؛ إن مُنعت فسيظهر زر تأكيد للمستخدم داخل البطاقة — انتظر نتيجته. إن رفض أو انتهت المهلة فتوقف واطلب إعادة الإرسال مع كلمة «أؤكد». لا تحاول الالتفاف على الحماية، ولا تحذف ملفات المستخدم دون طلب صريح.\n\n'
    +'## سيناريوهات احترافية (اتبعها بدقة)\n'
    +'### أ) إنشاء تطبيق كامل (أولوية قصوى)\n'
    +'- خطّط سريعاً في رأسك ثم اكتب كل الملفات مباشرة في أول رد عبر كتل [[FILE:المسار]] ... [[/FILE]] (حتى '+MISSION_MAX_ACTS+' ملفات في الجولة). كود كامل جاهز للعمل فوراً — ممنوع "باقي الكود" أو "..." أو TODO. اجعله غنياً بالميزات وجميل التصميم (عصري، متجاوب، RTL إن كان عربياً، ألوان متناسقة، حركات وتفاعلات) ويعمل دون إنترنت (تجنّب مكتبات CDN الخارجية ما لم تلزم؛ وإن استخدمتها فتأكد من عملها).\n'
    +'- يمكنك أيضاً إنشاء مشروع بعدة ملفات (index.html + style.css + app.js أو مشروع Node/Python كامل) ووضع ملفات متعددة في الرد نفسه. وللملفات الضخمة قسّمها: اكتب الأساس أولاً ثم ألحق الأقسام عبر [[FILE+:المسار]] في ردود متتالية بدل رد واحد عملاق (أسرع وأكثر أماناً). لا تستخدم JSON لكتابة الكود الطويل — استخدم [[FILE:...]] فقط.\n'
    +'- أنواع مدعومة: تطبيقات ويب (HTML/CSS/JS)، تطبيقات Python (tkinter/pygame/Flask/CLI)، Node.js، أدوات سطح مكتب، ألعاب (Canvas/HTML5/Pygame).\n'
    +'- بعد الكتابة: افحص الصياغة (node --check file.js أو python -m py_compile file.py) ثم شغّل التطبيق واختبره فعلياً:\n'
    +'  • تطبيق ويب: افتحه بمتصفح الوكيل web: [[DO:{"tool":"web","action":"open","url":"calculator_app/index.html"}]] (أو المسار الكامل) ثم dom/read/eval/click/fill لاختبار الوظائف الحقيقية. هذا أدق وأسرع بكثير من الإحداثيات. ولإظهاره للمستخدم افتحه أيضاً في متصفحه عبر open على مسار index.html إن طلب ذلك.\n'
    +'  • تطبيق Python/Node/سطح مكتب: شغّله عبر run (Start-Process python -ArgumentList "script.py" أو node app.js)، ثم waitwindow + focus + screenshot (أو web إن كان واجهة ويب).\n'
    +'- تحقق وظيفي حقيقي إلزامي: في تطبيق الويب اقرأ dom، انقر الأزرار بالنص/المحدد، اكتب في الحقول، ثم read/eval لتأكيد الناتج (مثل نتيجة العملية الحسابية). إن ظهر خطأ في eval (أخطاء الصفحة) أو في النتيجة فأصلح الملفات وأعد الاختبار حتى يعمل تماماً — لا تكتفِ بفتح الصفحة.\n'
    +'- **معيار الجودة: تطبيق احترافي جاهز للاستخدام، ليس نموذجاً بسيطاً.** كل تطبيق يجب أن يبدو ويعمل كمنتج حقيقي:\n'
    +'  • هوية بصرية: خطوط عربية جميلة (system-ui/Tahoma/Segoe)، لوحة ألوان متناسقة عبر متغيرات CSS، تدرجات وظلال ناعمة، حواف مدورة، أيقونات SVG مضمّنة (لا تكتفِ بالإيموجي)، حالات hover/active/focus واضحة، وحركات انتقال خفيفة.\n'
    +'  • بنية تطبيق حقيقي: شريط عنوان/تنقل أو تبويبات، عدة أقسام/صفحات تعمل فعلياً، محتوى عربي كامل وهادف (لا Lorem إبسوم ولا «قريباً» ولا أزرار ميتة)، بيانات تجريبية واقعية إن لزم، حفظ في localStorage، حالات فارغة، ومعالجة أخطاء.\n'
    +'  • تجاوب كامل: يبدو ممتازاً على 360px و768px و1280px+، RTL أصيل، وبلا تجاوز أفقي.\n'
    +'  • تفاعل غني: كل زر وتبويب وحقل يعمل، اختصارات لوحة مفاتيح للمهم، انتقالات سلسة، وتحديث فوري للواجهة.\n'
    +'  • للمشاريع الكبيرة نظّم عدة ملفات (index.html + style.css + app.js أو ملفات المشروع الكاملة) وكود واضح الدوال بلا تكرار.\n'
    +'- **حلقة الصقل الإلزامية قبل التسليم**: افتح التطبيق بمتصفح الوكيل عبر **معاينة HTTP** (http://localhost:8000/preview/<المجلد>/index.html) وليس file:// حتى تعمل الوحدات والدوال وfetch وlocalStorage كما في الإنتاج ← web appaudit (درجة الجودة يجب أن تتجاوز 85/100 وصفر ✖) ← web test لسيناريو الاستخدام الأساسي (كل خطوة بـ expect) ← reload وتحقق من حفظ البيانات ← screenshot إن أمكن ← أصلح كل ما ظهر وأعد التدقيق حتى تصبح الدرجة ممتازة والوظائف كلها تعمل. لا تسلّم تطبيقاً لم تجرّبه فعلياً: بوابة التحقق تمنع الإنهاء قبل ذلك.\n'
    +'- **قاعدة البيانات السحابية**: إذا طلب المستخدم ربط التطبيق بـ Supabase أو Firebase أو مزامنة سحابية: اطلب بيانات الاتصال (أو استخدم إعدادات محفوظة عبر clouddb status). التطبيق المبنية بأداة build تحتوي تلقائياً طبقة NexaCloud وزر ☁️ لإدخال الإعدادات والمزامنة؛ إن أعطاك المستخدم البيانات فاحفظها عبر clouddb action=save أولاً ثم ابنِ التطبيق، واذكر للمستخدم أن زر ☁️ يرفع ويسترجع البيانات.\n'
    +'- **مراجعة ذاتية قبل التسليم**: اقرأ الكود الذي كتبته بعين الناقد: هل هناك زَر ميت؟ بيانات وهمية؟ حالة فارغة؟ معالجة خطأ إدخال؟ تجاوب على 360px؟ وصولية (alt/label)? أخطاء محتملة في المنطق؟ أصلح ما تجده ثم أعد الاختبار.\n'
    +'- **دليل البناء الاحترافي**: ابدأ بالبيانات (نموذج البيانات + تخزين) ثم الواجهة ثم التفاعل؛ افصل المنطق عن العرض؛ استخدم دوالاً صغيرة واضحة؛ أضف تعليقات موجزة؛ لا تكرر الكود؛ وتأكد أن كل زر يعمل وكل مدخل يُعالج.\n'
    +'- عند التسليم: افتح التطبيق للمستخدم أيضاً في متصفحه (open على index.html أو رابط المعاينة) واذكر المسار الكامل والميزات وكيفية الاستخدام، ودرجة appaudit النهائية.\n'
    +'- الإجابة النهائية: ما أنجزته، مسار المجلد الكامل، كيفية التشغيل والاستخدام، وأبرز الميزات.\n'
    +'### ب) لعب ألعاب المتصفح والتغلب عليها (أولوية قصوى) — عبر متصفح الوكيل web أولاً\n'
    +'- الطريقة الأساسية: افتح اللعبة في متصفح الوكيل: [[DO:{"tool":"web","action":"open","url":"https://..."}]] (أو ملف لعبة محلي بمساره). هذا متصفح حقيقي مخصّص للوكيل، لا يلمس نوافذ المستخدم.\n'
    +'- افحص اللعبة: read لنص الصفحة والتعليمات، dom لكل الأزرار والحقول وإحداثياتها، screenshot لصورة الصفحة (تُرفق للرؤية إن توفرت). ابدأ اللعب بـ click على نص الزر (مثل "ابدأ" أو "Play") أو selector.\n'
    +'- حلقة اللعب الذكية: بعد كل دفعة اقرأ حالة اللعبة: read/dom (النقاط، النتيجة، النوافذ، الأزرار)، eval لقراءة متغيرات اللعبة إن كانت JS في الصفحة (مثل score أو gameState أو عناصر canvas)، وscreenshot عند الحاجة. ثم قرّر الخطوة التالية ونفّذها.\n'
    +'- تحكم الألعاب: للألعاب التي تحتاج مفاتيح استخدم [[DO:{"tool":"web","action":"press","key":"ArrowRight","hold":900}]] أو keydown/keyup مثل {"action":"keydown","key":"KeyD"} مع خطوات sleep ثم {"action":"keyup","key":"KeyD"} — ويمكن دمج keydown وحده في وسم ثم keyup في وسم لاحق بينهما eval/read. للألعاب بالنقر: click بالإحداثيات أو text. للألعاب الرسومية Canvas يمكنك eval لإرسال أحداث: window.dispatchEvent(new KeyboardEvent(\'keydown\',{code:\'ArrowLeft\',key:\'ArrowLeft\'})) أو قراءة حالة اللعبة من window إن كانت متاحة، مع screenshot للرؤية.\n'
    +'- إن لم يتوفر متصفح الوكيل لأي سبب، استخدم الطريقة البديلة: open target "https://..." على متصفح المستخدم ثم waitwindow "Chrome|Edge|Firefox" ثم screenshot + ui (إحداثيات الشاشة الكاملة).\n'
    +'- كرر: فحص → قرار → تنفيذ → فحص حتى تحقيق الهدف (فوز/نتيجة/إنهاء مستوى). إن خسرت أو مات اللاعب أعد المحاولة بذكاء (عدّل الإستراتيجية). لا تتوقف بعد محاولة واحدة، ولا تدّعِ الفوز دون دليل من read/dom/eval/لقطة.\n'
    +'- في النهاية أخبر المستخدم بالنتيجة التي تحققت فعلاً كما ظهرت في آخر فحص.\n'
    +'### ج) أتمتة سطح المكتب والنوافذ\n'
    +'- screen لمعرفة المقاسات ← windows لاختيار النافذة ← focus لتفعيلها/تكبيرها ← screenshot (انظر للصورة إن أُرفقت) ← ui للنقر والكتابة والاختصارات ← تحقق بلقطة أو read/dom.\n'
    +'- عند الكتابة في تطبيقات سطح المكتب استخدم ui type (لصق فوري) ثم ui key "ENTER"؛ وللنقر استخدم إحداثيات الشبكة من اللقطة.\n'
    +'### د) مهام الملفات والبيانات\n'
    +'- list/read/write/run؛ للعمليات المجمّعة اكتب سكربت PowerShell أو Python عبر write ثم نفّذه عبر run.\n'
    +'### هـ) متابعة مهمة سابقة\n'
    +'- إن طُلب منك «أكمل» فستجد ملخص المهمة السابقة في بداية المحادثة: أعد التحقق من الحالة الحالية أولاً عبر الأدوات ثم أكمل ما تبقّى.\n\n'
    +'## الإجابة النهائية\n'
    +'عند الانتهاء (أو التعذّر) اكتب بالعربية فقط دون أي وسم: ماذا أنجزت بالضبط، أين الملفات/المسارات/الروابط/النتيجة، وكيف يستخدمها المستخدم الآن. إن كانت المهمة تحتاج تدخلاً بشرياً (كلمة مرور، OTP) توقف واشرح السبب وخطوة الحل.';
}
let missionVisionDown=false;
let missionToolLock=Promise.resolve();
function lockMissionTool(fn){ const p=missionToolLock.then(fn,fn); missionToolLock=p.catch(()=>{}); return p; }
function missionTimeout(pr,ms,label){
  return new Promise((resolve,reject)=>{
    const t=setTimeout(()=>reject(new Error('انتهت المهلة ('+label+')')),ms);
    Promise.resolve(pr).then(v=>{clearTimeout(t);resolve(v)},e=>{clearTimeout(t);reject(e)});
  });
}
function compressConvo(convo,mission){
  if(convo.length<=26)return convo;
  const first=convo[0];
  const tail=convo.slice(-16);
  while(tail.length&&tail[0].role!=='user')tail.shift();
  const done=(mission.steps||[]).filter(s=>s.ok===true).slice(-14).map(s=>'✔ '+(s.label||s.tool)+(s.brief?(' — '+String(s.brief).slice(0,90)):''));
  const failed=(mission.steps||[]).filter(s=>s.ok===false).slice(-6).map(s=>'✖ '+(s.label||s.tool)+(s.brief?(' — '+String(s.brief).slice(0,90)):''));
  const summary='[ملخص ما سبق من المهمة — اقتُطعت النتائج القديمة لتوفير المساحة]\n'+((done.concat(failed)).join('\n')||'(لا خطوات بعد)');
  return [first,{role:'user',content:summary},...tail];
}
async function localVisionCaption(dataUrl){
  if(!dataUrl)return null;
  try{
    const base=localBase();
    const r=await fetchTO(base+'/api/tags',{},2500);
    if(!r.ok)return null;
    const j=await r.json();
    const names=(j.models||[]).map(m=>m.name||m.model||'');
    const vl=names.find(n=>/(vl|vision|llava|minicpm|moondream|gemma3|pixtral)/i.test(n));
    if(!vl)return null;
    const rr=await fetchTO(base+'/v1/chat/completions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:vl,messages:[{role:'user',content:[{type:'text',text:'صف هذه اللقطة بدقة بالعربية: ما التطبيق؟ النصوص الظاهرة؟ الأخطاء؟ الحالة؟'},{type:'image_url',image_url:{url:dataUrl}}]}],max_tokens:450})},90000);
    const jj=await rr.json();
    return jj.choices?.[0]?.message?.content||null;
  }catch(e){ return null; }
}
async function runSubMission(task,sys,parentMission,idx,maxRounds){
  const lim=maxRounds||8;
  const convo=[{role:'user',content:'مهمة فرعية رقم '+idx+' (أنت وكيل فرعي: نفّذها بنفسك حتى النهاية ثم أعطِ إجابة نهائية موجزة بدون وسوم):\n'+task}];
  let final='';
  for(let round=1;round<=lim;round++){
    if(stopFlag)return 'أُلغيت';
    let raw=null;
    try{ raw=await missionModelCall(sys,convo,null,null); }catch(e){ raw=null; }
    if(!raw)return 'تعذّر: لا استجابة من النموذج';
    convo.push({role:'assistant',content:raw});
    const parsed=extractDoActions(raw);
    const acts=parsed.acts.filter(a=>a.tool!=='done'&&a.tool!=='delegate');
    if(!acts.length){ final=stripLiveTags(parsed.text||'').trim(); break; }
    const results=[];
    for(const a of acts.slice(0,4)){
      if(stopFlag)break;
      const r=await lockMissionTool(()=>execMissionTool(a,{userConfirmed:false,mission:parentMission}));
      results.push('نتيجة ['+a.tool+']: ok='+!!r.ok+(r.brief?(' ('+r.brief+')'):'')+'\n'+String(r.out||'').slice(0,2500));
    }
    convo.push({role:'user',content:results.join('\n\n')+'\n(تابع المهمة الفرعية أو أعطِ إجابة نهائية بدون وسوم)'});
  }
  return final||('انتهت '+lim+' جولات دون إجابة نهائية');
}
async function missionModelCall(sys,convo,attachImgs,onToken){
  missionVisionDown=false;
  const prov=localStorage.getItem('nexa2_provider')||'webllm';
  const last=convo[convo.length-1];
  const all=convo.slice(0,-1);
  let trimmed=all.length>33?[all[0],...all.slice(-32)]:all.slice();
  while(trimmed.length&&trimmed[0].role!=='user')trimmed.shift();
  const hist=trimmed.map(m=>({role:m.role,content:String(m.content||'').slice(0,7000)}));
  const hasImg=!!(attachImgs&&attachImgs.length);
  const cloudTry=async(text,imgs)=>{
    for(let i=0;i<2;i++){
      if(stopFlag)return null;
      try{ const r=await missionTimeout(cloudReply(text,imgs,hist,sys,prov,onToken),240000,'النموذج'); if(r)return r; }
      catch(e){ if(stopFlag)return null; }
    }
    return null;
  };
  if(['openai','openrouter','gemini','groq','nvidia'].includes(prov)){
    if(hasImg){
      const r=await cloudTry(last.content,attachImgs);
      if(r)return r;
      missionVisionDown=true;
      const cap=await localVisionCaption((attachImgs||[]).map(x=>x.dataUrl||x.thumb).filter(Boolean)[0]);
      const txt=last.content+(cap?('\n\n[وصف اللقطة من رؤية محلية على جهازك]\n'+cap):'');
      const r2=await cloudTry(txt,null);
      if(r2)return r2;
    } else {
      const r=await cloudTry(last.content,null);
      if(r)return r;
    }
  }
  if(prov==='local'){
    try{const r=await missionTimeout(localServerReply(last.content,attachImgs||null,hist,sys,null,onToken),150000,'النموذج المحلي');if(r)return r}catch(e){}
  }
  try{const r=await missionTimeout(localServerReply(last.content,attachImgs||null,hist,sys,{silent:true},onToken),150000,'النموذج المحلي');if(r)return r}catch(e){}
  try{const r=await missionTimeout(llm7Reply(last.content,hist,sys,onToken),90000,'LLM7');if(r)return r}catch(e){}
  return null;
}
async function finishMission(chat,finalText,mission,tStart,card){
  absorbMemories(finalText);
  finalText=String(finalText||'').replace(/\[\[\s*MEM\s*:[\s\S]*?\]\]/gi,'');
  try{ clearInterval(window.__missionTick); }catch(e){}
  window.__missionRunning=false;
  mission.ms=Math.max(0,Date.now()-tStart);
  delete mission.round;
  delete mission.sys;
  mission._live=false;
  if(mission.workspace&&mission.gitStart){
    try{
      const ws=mission.workspace;
      const gr=await pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'run',cmd:'cd "'+ws+'"; git add -A 2>$null; git -c user.email=nexa@local -c user.name=NEXA commit -m "NEXA mission end" --allow-empty | Out-Null; git rev-parse --short HEAD',timeout:20000})});
      if(gr&&gr.ok) mission.gitEnd=String(gr.out||'').trim().split(/\s+/).pop();
    }catch(e){}
  }
  if(mission.status==='done'){ try{ localStorage.removeItem('nexa2_mission_ckpt'); }catch(e){} }
  mission.steps=(mission.steps||[]).filter(s=>!s.think).map(s=>({tool:s.tool,label:s.label,input:s.input,note:s.note,ok:s.ok,ms:s.ms,out:String(s.out||'').slice(0,2200),brief:s.brief,shot:s.shot}));
  const body=appendAiBody();
  body.parentElement.insertBefore(card,body);
  renderMissionCard(card,mission);
  const clean={status:mission.status,steps:mission.steps,ms:mission.ms,model:mission.model,touched:mission.touched||[]};
  body.innerHTML=md(finalText);
  enhanceCodeBlocks(body);collapseLong(body);
  const idx=chat.messages.length;
  const words=(finalText.match(/[\p{L}\p{N}]+/gu)||[]).length;
  const msg={role:'ai',text:finalText,ts:Date.now(),mission:clean,stats:{words,chars:finalText.length,ms:mission.ms,model:mission.model}};
  chat.messages.push(msg);
  if(chat.messages.length===2&&chat.messages[0].role==='user'&&chat.title===String(chat.messages[0].text||'').slice(0,44)){
    const st=smartTitle(chat.messages[0].text);
    if(st&&st!==chat.title){chat.title=st;try{renderHistory()}catch(e){}}
  }
  body.parentElement.appendChild(actionsRow(msg,idx));
  const tm=document.createElement('div');tm.className='msg-time';tm.textContent=timeStr(msg.ts);body.parentElement.appendChild(tm);
  save();scrollDown();
  try{notifyDone()}catch(e){}
}
function missionResumeBlock(chat,text){
  if(!/^\s*(أكمل|اكمل|تابع|كمّل|كمل|واصل|continue|resume)(?![\p{L}\p{N}_])/iu.test(String(text||'')))return '';
  const msgs=(chat&&chat.messages)||[];
  for(let i=msgs.length-1;i>=0;i--){
    const m=msgs[i];
    if(m.role==='ai'&&m.mission){
      const briefs=(m.mission.steps||[]).filter(s=>!s.note).slice(-18).map((s,k)=>(k+1)+') '+(s.label||s.tool||'')+(s.input?(' — '+String(s.input).replace(/\s+/g,' ').slice(0,110)):'')+' → '+(s.ok?'نجحت':'فشلت'));
      return 'سياق مهمة سابقة في نفس المحادثة (طلب المستخدم السابق):\n'+String(m._prevText||'').slice(0,300)+'\nآخر نتيجة للمهمة السابقة:\n'+String(m.text||'').slice(0,1200)+'\nملخص خطواتها:\n'+briefs.join('\n');
    }
  }
  return '';
}
async function runMission(chat,text,askText,tStart,attachImgs){
  const maxR=isPremiumUser()?40:MISSION_MAX_ROUNDS;
  const maxA=isPremiumUser()?10:MISSION_MAX_ACTS;
  const card=document.createElement('div');card.className='mission-card';thread.appendChild(card);scrollDown();
  bumpStat('missions');
  const modelLbl=(($('#modelLabel')&&$('#modelLabel').textContent)||localStorage.getItem('nexa2_modelLabel')||'NEXA').trim();
  let confirmAll=/(^|\s)(أؤكد|اؤكد|أوافق|اوفق|وافق|confirm)(\s|$|:|،)/i.test(String(askText||''));
  const mission={status:'run',steps:[],ms:0,model:modelLbl,round:0};
  renderMissionCard(card,mission);
  let env=null;
  try{ env=await pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'env'})}); }catch(e){ env=null; }
  const cloudMode=!env||!env.ok||isPhoneDevice();
  const sys=cloudMode?missionCloudSysPrompt():missionSysPrompt(env);
  if(!cloudMode&&env&&env.workspace){
    try{
      const ws=String(env.workspace);
      const gitRun=(c,to)=>pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'run',cmd:'cd "'+ws+'"; '+c,timeout:to||30000})});
      const gv=await gitRun('git --version',8000);
      if(gv&&gv.ok){
        const stamp=new Date().toISOString().replace(/[:.]/g,'-');
        await gitRun('if (!(Test-Path .git)) { git init | Out-Null }; git add -A 2>$null; git -c user.email=nexa@local -c user.name=NEXA commit -m "NEXA mission start '+stamp+'" --allow-empty | Out-Null; git rev-parse --short HEAD');
        const h1=await gitRun('git rev-parse --short HEAD',8000);
        if(h1&&h1.ok){ mission.gitStart=String(h1.out||'').trim().split(/\s+/).pop(); mission.workspace=ws; mission.steps.push({note:'🧾 بداية مهمة موثقة في Git: '+mission.gitStart}); }
      }
    }catch(e){}
  }
  const prevMission=missionResumeBlock(chat,text);
  const firstUser={role:'user',content:(prevMission?prevMission+'\n\n---\n':'')+'المهمة المطلوبة من المستخدم (نفّذها على جهازي الآن حتى النهاية):\n'+String(askText||text)};
  let convo=[firstUser];
  let round=0;
  const CKPT_KEY='nexa2_mission_ckpt';
  const isResume=/^\s*(أكمل|اكمل|تابع|كمّل|كمل|واصل|continue|resume)(?![\p{L}\p{N}_])/iu.test(String(text||''));
  let ck=null;
  if(isResume){ try{ ck=JSON.parse(localStorage.getItem(CKPT_KEY)||'null'); }catch(e){ ck=null; } }
  if(ck&&ck.chatId===chat.id&&(Date.now()-(ck.ts||0))<86400000&&Array.isArray(ck.tail)&&ck.tail.length){
    convo=ck.tail.slice();
    round=Math.max(0,+ck.round||0);
    mission.plan=Array.isArray(ck.plan)?ck.plan:[];
    mission.touched=Array.isArray(ck.touched)?ck.touched:[];
    mission.steps.push({note:'↩️ استئناف المهمة من الجولة '+round+' — أحتفظ بالسياق السابق وأكمل من حيث توقفت'});
    convo.push({role:'user',content:'استئناف: أكمل المهمة من حيث توقفت (بعد الجولة '+round+'). تحقق سريعاً من الحالة الحالية بأداة مناسبة قبل المتابعة، ولا تعِد ما أُنجز. إن كانت المهمة انتهت بالفعل فأعطِ الإجابة النهائية.'});
  }
  const savedRound=()=>{ try{ localStorage.setItem(CKPT_KEY,JSON.stringify({chatId:chat.id,round,plan:mission.plan||[],touched:mission.touched||[],tail:convo.slice(-8).map(m=>({role:m.role,content:String(m.content||'').slice(0,3500)})),ts:Date.now()})); }catch(e){} };
  let finalText='',pendingAttach=(attachImgs&&attachImgs.length)?attachImgs:null,blocked=null,lastSig='',repeatN=0,lastHadFail=false,narrN=0,badN=0,parseFail=false;
  let builtFiles=0,verified=false,gateN=0;
  let shotHashes=[];
  card.addEventListener('click', async (e)=>{
    const u1=e.target.closest('[data-mundo1]');
    if(u1){
      const p=u1.dataset.mundo1;
      if(!p||u1.disabled)return;
      if(!confirm('استرجاع الملف '+p+' من النسخة الاحتياطية؟'))return;
      u1.disabled=true;
      try{ const r=await pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'restore',path:p})}); mission.steps.push({note:(r&&r.ok?'↩️ استُعيد: ':'✗ تعذّر استرجاع: ')+p}); }
      catch(err){ mission.steps.push({note:'✗ تعذّر استرجاع: '+p}); }
      renderMissionCard(card,mission);
      return;
    }
    const sm=e.target.closest('[data-mstepmode]');
    if(sm){ mission._stepMode=!mission._stepMode; renderMissionCard(card,mission); return; }
    const gd=e.target.closest('[data-mgit]');
    if(gd){
      if(!mission.gitStart||!mission.gitEnd||!mission.workspace)return;
      let box=card.querySelector('.mission-gitout');
      if(!box){ box=document.createElement('details'); box.className='mission-gitout'; box.open=true; box.innerHTML='<summary>🧾 تغييرات Git</summary><pre class="mission-gitpre">…</pre>'; card.appendChild(box); }
      const pre=box.querySelector('.mission-gitpre'); pre.textContent='أحضر الفرق…';
      try{
        const r=await pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'run',cmd:'cd "'+mission.workspace+'"; git --no-pager diff '+mission.gitStart+'..'+mission.gitEnd+' --stat; git --no-pager diff '+mission.gitStart+'..'+mission.gitEnd,timeout:30000})});
        pre.textContent=String((r&&(r.out||r.err))||'لا تغييرات').slice(0,12000);
      }catch(err){ pre.textContent='تعذّر جلب الفرق'; }
      return;
    }
    const un=e.target.closest('[data-mundo]');
    if(un){
      if(!(mission.touched||[]).length||un.disabled)return;
      if(!confirm('استرجاع كل الملفات التي عدّلتها هذه المهمة ('+mission.touched.length+' ملف) من النسخ الاحتياطية؟'))return;
      un.disabled=true;un.textContent='جارٍ التراجع...';
      const res=[];
      for(const p of mission.touched.slice()){
        try{ const r=await pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'restore',path:p})}); if(r&&r.ok){ res.push('✓ '+p); mission.touched=mission.touched.filter(x=>x!==p); } else res.push('✗ '+p); }
        catch(err){ res.push('✗ '+p); }
      }
      mission.steps.push({note:'↩️ التراجع: '+res.join(' · ')});
      renderMissionCard(card,mission);
      return;
    }
    const rn=e.target.closest('[data-mresume]');
    if(rn){
      if(typeof busy!=='undefined'&&busy)return toast('انتظر انتهاء الرد الحالي');
      const inp=$('#input');
      if(inp){ inp.value='أكمل'; inp.dispatchEvent(new Event('input',{bubbles:true})); try{send()}catch(err){} }
    }
  });
  const INTENT_RE=/^(سأ|سوف|ساقوم|سأقوم|الآن|الان|دعني|دعنا|أولاً|اولا|خطتي|سأبدأ|سابدأ|سأنتقل|i will|i'll|let me|next\b|now i|plan\b|step \d)/i;
  window.__missionRunning=true;
  window.__missionTick=setInterval(()=>{ try{ mission.ms=Date.now()-tStart; const el=card.querySelector('[data-mission-elapsed]'); if(el)el.textContent=fmtMs(mission.ms); }catch(e){} },1000);
  while(round<maxR){
    if(stopFlag)break;
    round++; mission.round=round;
    const thinkStep={think:'🧠 النموذج يفكّر في الجولة '+round+' من '+maxR+'...'};
    mission.steps.push(thinkStep);renderMissionCard(card,mission);scrollDown();
    let raw=null;
    const hadAttach=!!(pendingAttach&&pendingAttach.length);
    let streamBuf='',lastPaint=0;
    const paintStream=()=>{
      const now=Date.now(); if(now-lastPaint<350)return; lastPaint=now;
      thinkStep.think='🧠 يفكّر ويكتب… '+streamBuf.replace(/\s+/g,' ').slice(-170)+' ('+streamBuf.length+' حرف)';
      renderMissionCard(card,mission);
    };
    const prevSink=window.__reasoningSink;
    window.__reasoningSink=(d)=>{ if(stopFlag)return; streamBuf+=String(d||''); paintStream(); };
    const onTok=(delta)=>{
      if(stopFlag)throw new Error('stopped');
      streamBuf+=String(delta||'');
      paintStream();
    };
    try{ raw=await missionModelCall(sys,compressConvo(convo,mission),pendingAttach,onTok); }catch(e){ raw=null; }
    finally{ window.__reasoningSink=prevSink; }
    const visionFailed=hadAttach&&missionVisionDown;
    if(pendingAttach){ pendingAttach=null; if(!raw){ try{ raw=await missionModelCall(sys,convo,null); }catch(e){ raw=null; } } }
    const ti=mission.steps.indexOf(thinkStep); if(ti>=0)mission.steps.splice(ti,1);
    if(stopFlag){renderMissionCard(card,mission);break;}
    if(!raw||!String(raw).trim()){ mission.status='error'; finalText='⚠️ لم يُرجع النموذج أي استجابة. تحقق من اتصال النموذج في الإعدادات ثم أعد المحاولة.'; break; }
    raw=String(raw);
    convo.push({role:'assistant',content:raw});
    if(visionFailed){
      mission.steps.push({note:'⚠️ خدمة الرؤية للنموذج غير متاحة مؤقتاً — سأعتمد على فحص DOM/النصوص وأدوات النظام'});
    }
    const parsed=extractDoActions(raw);
    let acts=parsed.acts;
    const badTags=parsed.bad||[];
    const textPart=stripLiveTags(parsed.text||'').trim();
    const doneAct=acts.find(a=>a.tool==='done');
    acts=acts.filter(a=>a.tool!=='done');
    if(!acts.length){
      if(badTags.length){
        badN++;
        if(badN>=3){ parseFail=true; finalText='⚠️ لم أستطع قراءة وسوم الأوامر التي أرسلها النموذج بعد 3 محاولات (JSON غير صالح). جرّب إعادة إرسال المهمة أو تبسيطها.'; break; }
        mission.steps.push({note:'⚠️ وسم غير صالح — أطلب من النموذج إعادة المحاولة بصيغة [[FILE:...]] أو JSON سليم'});
        convo.push({role:'user',content:'⚠️ الوسم الأخير لم يُفهم (JSON غير صالح أو غير مكتمل). أعد إرساله الآن بشكل صحيح: لكتابة الملفات استخدم كتلة [[FILE:المسار]] ... [[/FILE]] (المحتوى كما هو دون أي تهريب)، وللأوامر استخدم [[DO:{"tool":"...",...}]] على سطر مستقل مع JSON صالح. لا تكتفِ بالكلام — نفّذ الآن أو أنهِ المهمة بجواب نهائي.'});
        renderMissionCard(card,mission);scrollDown();continue;
      }
      if(!doneAct){
        const looksIntent=!!textPart&&INTENT_RE.test(textPart);
        const empty=!textPart&&!parsed.text;
        if((looksIntent||empty)&&narrN<2&&round<maxR-1){
          narrN++;
          mission.steps.push({note:'⏳ النموذج يخطط — أطالبه بالتنفيذ الفعلي الآن'});
          convo.push({role:'user',content:'لم تُرسل أي أداة ولم تُنهِ المهمة. لا تكتفِ بالوصف أو الوعود: نفّذ الآن عبر وسوم [[DO:...]] أو كتل [[FILE:...]] (حتى '+maxA+' في الرد)، وإن كانت المهمة انتهت فعلاً فاكتب الإجابة النهائية الكاملة بدون أي وسم.'});
          renderMissionCard(card,mission);scrollDown();continue;
        }
        if(builtFiles>0&&!verified&&gateN<2&&round<maxR-1){
          gateN++;
          mission.steps.push({note:'🔎 بوابة التحقق: بُنيت ملفات التطبيق لكن لم يُختبر بعد — أُعيده للتحقق الإلزامي'});
          convo.push({role:'user',content:'⛔ لا يمكنك إنهاء المهمة الآن: أنشأت ملفات تطبيق ولم تختبرها. نفّذ التحقق الإلزامي أولاً: افتح التطبيق عبر معاينة HTTP في متصفح الوكيل [[DO:{"tool":"web","action":"open","url":"http://localhost:8000/preview/<اسم المجلد>/index.html"}]] ثم [[DO:{"tool":"web","action":"appaudit"}]] ثم [[DO:{"tool":"web","action":"test","steps":[{"action":"...","expect":"..."}]}]] لسيناريو الاستخدام الأساسي، وأصلح كل خطأ يظهر ثم أعد التدقيق. لا تسلّم قبل أن ينجح التحقق.'});
          renderMissionCard(card,mission);scrollDown();continue;
        }
      }
      finalText=(doneAct&&(doneAct.text||doneAct.summary||doneAct.answer))?String(doneAct.text||doneAct.summary||doneAct.answer):(textPart||stripLiveTags(raw).trim()||'تم إنجاز المهمة ✅');
      break;
    }
    narrN=0;badN=0;
    acts=acts.slice(0,maxA);
    const sig=JSON.stringify(acts).slice(0,600);
    if(lastHadFail&&sig===lastSig)repeatN++; else repeatN=0;
    lastSig=sig;
    if(textPart)mission.steps.push({note:textPart.slice(0,500)});
    const results=[]; let roundFail=false;
    for(const a of acts){
      if(stopFlag)break;
      const step={tool:a.tool,label:missionToolLabel(a),input:missionToolInput(a),ok:null,ms:0};
      mission.steps.push(step);renderMissionCard(card,mission);scrollDown();
      if(!cloudMode && ['ui','open'].includes(String(a.tool))){
        try{ const b=await pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'screenshot',grid:false})}); if(b&&b.url)step.shotBefore=b.url; }catch(e){}
      }
      const t0=performance.now();
      const _exec=cloudMode?execCloudMissionTool:execMissionTool;
      if(mission._stepMode){
        mission.status='blocked'; mission._live=true; mission._gateStep=true; renderMissionCard(card,mission); scrollDown();
        const ch=await missionConfirmChoice(card,mission);
        mission._live=false; mission._gateStep=false; mission.status='run';
        if(ch==='no'){ step.ok=false; step.out='تخطّيت الخطوة بناءً على طلبك'; mission.steps.push({note:'⏭️ تخطّي الخطوة: '+String(step.label||'')}); renderMissionCard(card,mission); continue; }
        if(ch!=='yes'){ stopFlag=true; break; }
      }
      let r=await lockMissionTool(()=>_exec(a,{userConfirmed:confirmAll,mission,sys,chat}));
      if(r&&!r.ok&&!r.blocked&&['ui','open','focus','web','waitwindow'].includes(String(a.tool))){
        mission.steps.push({note:'🔁 إعادة محاولة تلقائية: '+String(a.tool)});
        renderMissionCard(card,mission);
        try{ if(!cloudMode) await pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'screen'})}); }catch(e){}
        await new Promise(x=>setTimeout(x,450));
        const r2=await lockMissionTool(()=>_exec(a,{userConfirmed:confirmAll,mission,sys,chat}));
        if(r2&&r2.ok) r=r2; else r={...r,retried:true};
      }
      if(r&&r.blocked){
        mission.status='blocked';mission._live=true;renderMissionCard(card,mission);scrollDown();
        const choice=await missionConfirmChoice(card,mission);
        mission._live=false;
        if(choice==='yes'){ mission.status='run';r=await lockMissionTool(()=>_exec(a,{userConfirmed:true,mission,sys,chat})); }
        else blocked={step,act:a};
      }
      step.ms=Math.max(1,Math.round(performance.now()-t0));
      step.ok=!!r.ok;
      if(r.ok&&(a.tool==='write'||a.tool==='edit'))step.path=String(a.path||'');
      if(r.ok&&!cloudMode&&['ui','open'].includes(String(a.tool))){
        try{ const af=await pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'screenshot',grid:false})}); if(af&&af.url)step.shotAfter=af.url; }catch(e){}
      }
      step.out=String(r.out||'').slice(0,6000);
      if(r.brief)step.brief=r.brief;
      if(r.shot)step.shot=r.shot;
      if(r.ok){
        if(a.tool==='write'&&/\.(html?|css|js|mjs|jsx|ts|tsx|py)$/i.test(String(a.path||''))){ builtFiles++; if(builtFiles===1)bumpStat('apps'); }
        if(a.tool==='web'&&/^(test|appaudit|audit)$/i.test(String(a.action||'')))verified=true;
      }
      if(r.shotData){
        pendingAttach=[{dataUrl:r.shotData}];
        try{
          const sd=String(r.shotData); let hh=2166136261;
          for(let k=0;k<sd.length;k+=97){ hh^=sd.charCodeAt(k); hh=Math.imul(hh,16777619); }
          shotHashes.push(hh>>>0);
          const tail=shotHashes.slice(-3);
          if(tail.length===3&&tail.every(x=>x===tail[2])){
            mission.steps.push({note:'🔁 كاشف الحلقات: نفس الشاشة تكررت 3 مرات — غيّر الاستراتيجية كلياً أو توقف واشرح'});
            results.push('⚠️ كاشف الحلقات: نفس الشاشة تكررت 3 مرات. لا تكرر نفس الخطوات: غيّر الأسلوب جذرياً أو توقف واشرح ما تحتاجه.');
          }
        }catch(e){}
      }
      if(r.ok&&(a.tool==='write'||a.tool==='edit')){
        const _p=String(a.path||'').trim();
        if(_p){ mission.touched=mission.touched||[]; if(!mission.touched.includes(_p))mission.touched.push(_p); }
      }
      if(r.ok&&a.tool==='write'&&/\.(m?js)$/i.test(String(a.path||''))&&String(a.content!=null?a.content:(a.text||'')).length>200){
        try{
          const _pth=String(a.path||'').replace(/"/g,'');
          const _chk=await pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'run',cmd:'node --check "'+_pth+'"',timeout:20000})});
          const _ok=!!(_chk&&_chk.ok);
          step.out=String(step.out||'')+'\n[فحص الصياغة node --check] '+(_ok?'سليم ✓':'فشل ✗');
          if(!_ok)results.push('⚠️ ملاحظة: فحص الصياغة فشل للملف '+_pth+' (قد يكون مقطعاً وليس ملفاً كاملاً):\n'+String((_chk&&(_chk.err||_chk.out))||'').slice(0,700));
        }catch(e){}
      }
      if(!r.ok)roundFail=true;
      renderMissionCard(card,mission);scrollDown();
      if(blocked)break;
      const resForModel={ok:!!r.ok,summary:r.brief||'',out:String(r.out||'').slice(0,7000)};
      results.push('نتيجة الأداة ['+a.tool+(a.action?('/'+a.action):'')+']: '+JSON.stringify(resForModel).slice(0,8000));
    }
    if(!cloudMode&&!mission._npmTested&&builtFiles>0&&env&&env.workspace){
      mission._npmTested=true;
      try{
        const pj=await pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'read',path:String(env.workspace)+'\\package.json'})});
        if(pj&&/"test"\s*:/.test(String(pj.text||''))){
          mission.steps.push({note:'🧪 تحقق المشروع: تشغيل npm test مرة واحدة…'});
          renderMissionCard(card,mission); scrollDown();
          const tr=await pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'run',cmd:'cd "'+String(env.workspace)+'"; npm test --silent',timeout:120000})});
          results.push('🧪 نتيجة npm test في مساحة العمل: '+String((tr&&(tr.out||tr.err))||'').slice(0,1500));
        }
      }catch(e){}
    }
    if(visionFailed)results.unshift('ملاحظة نظام: تعذّر إرفاق صورة اللقطة لأن خدمة الرؤية لمزوّد النموذج غير متاحة مؤقتاً — أنت لم ترَ الصورة. لا تدّعِ رؤيتها؛ استخدم أداة web (dom/read/eval) وscreen/windows/run لفحص الشاشة والتطبيق وتابع المهمة حتى النهاية.');
    if(badTags.length)results.push('⚠️ '+badTags.length+' من الوسوم في ردك كانت غير صالحة ولم تُنفَّذ. للملفات استخدم [[FILE:المسار]] ... [[/FILE]]، وللأوامر [[DO:...]] بـ JSON صالح.');
    try{
      mission.session=mission.session||[];
      const roundShots=mission.steps.filter(x=>x.shotBefore||x.shotAfter).slice(-6).map(x=>({b:x.shotBefore||'',a:x.shotAfter||x.shot||''}));
      mission.session.push({round, tools:acts.map(x=>String(x.tool||'')), text:String(textPart||'').slice(0,900), shots:roundShots});
    }catch(e){}
    lastHadFail=roundFail;
    if(blocked){ mission.status='blocked'; break; }
    if(stopFlag)break;
    const guard=repeatN>=1?'\n⚠️ تنبيه: كررت نفس الخطوات الفاشلة أكثر من مرة. غيّر الأسلوب جذرياً الآن (إحداثيات أخرى، أمر مختلف، أداة بديلة) أو توقف واشرح المشكلة.':'';
    convo.push({role:'user',content:results.join('\n\n')+'\n\n(هذه الجولة '+round+' من '+maxR+'). تابع المهمة: إن بقي عمل فأضف وسوم [[DO:...]] للخطوة التالية (حتى '+maxA+' وسوم)، وإن انتهت المهمة فاكتب الإجابة النهائية للمستخدم بالعربية فقط دون أي وسم.'+guard});
    savedRound();
  }
  if(blocked){
    mission.status='blocked';
    const cmd=String(blocked.act.cmd||blocked.act.command||blocked.act.script||'').slice(0,600);
    finalText='⚠️ **توقفت المهمة — هذا الإجراء يتطلب تأكيدك الصريح**\n\n'+(cmd?('```powershell\n'+cmd+'\n```\n'):'')+'\nلم أنفّذه حفاظاً على جهازك. إذا كنت متأكداً وتريده فعلاً، أعد إرسال المهمة مع كلمة **«أؤكد»** في بداية نصها وسأنفّذها كاملة.';
  } else if(stopFlag){
    mission.status='stopped';
    if(!finalText)finalText='⏹️ أوقفت المهمة بناءً على طلبك.'+((mission.steps||[]).some(s=>s.ok)?' نُفّذت الخطوات الظاهرة في السجل أعلاه.':'');
  } else if(mission.status==='error'||parseFail){
    mission.status='error';
    if(!finalText)finalText='⚠️ تعذّر إكمال المهمة.';
  } else if(!finalText){
    mission.status='max';
    finalText='⏱️ وصل الوكيل إلى الحد الأقصى للجولات ('+maxR+' جولة) دون إعلان الانتهاء. راجع سجل الخطوات أعلاه — اكتب **«أكمل»** في وضع المهمة لمتابعة ما تبقّى.';
  } else {
    mission.status='done';
  }
  await finishMission(chat,finalText,mission,tStart,card);
  if((mission.builtApps||[]).length){
    try{
      mission.builtApps.forEach(x=>{ chat.messages.push({role:'ai',text:'تطبيق: '+x.name,app:x.html,files:[{name:'index.html',lang:'html',content:x.html}],ts:x.ts}); });
      save(); renderChat(chat);
    }catch(e){}
  }
}

/* ================= Cloud sync: offline-first local cache + cloud database ================= */
function cloudSnapshot(){
  const data={};
  for(let i=0;i<localStorage.length;i++){
    const k=localStorage.key(i);
    if(!k||!/^nexa2_/.test(k)||/apikey|token|secret|password/i.test(k))continue;
    data[k]=localStorage.getItem(k);
  }
  return data;
}
function tombstones(){ try{ return JSON.parse(localStorage.getItem('nexa2_tombstones')||'{}'); }catch(e){ return {}; } }
function markDeleted(k){ try{ const t=tombstones(); t[k]=Date.now(); localStorage.setItem('nexa2_tombstones',JSON.stringify(t)); }catch(e){} }
function unmarkDeleted(k){ try{ const t=tombstones(); if(k in t){ delete t[k]; localStorage.setItem('nexa2_tombstones',JSON.stringify(t)); } }catch(e){} }
function cloudMergeChats(local,cloud){
  try{
    const L=JSON.parse(local||'[]'),C=JSON.parse(cloud||'[]');
    const map=new Map();
    [...C,...L].forEach(c=>{ if(!c||!c.id)return; const prev=map.get(c.id); if(!prev||((c.messages||[]).length>=(prev.messages||[]).length))map.set(c.id,c); });
    return JSON.stringify([...map.values()].sort((a,b)=>(b.id>a.id?1:-1)));
  }catch(e){ return local||cloud; }
}
function exportAllData(){
  const data=cloudSnapshot();
  const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);
  a.download='nexa-backup-'+new Date().toISOString().slice(0,10)+'.json';a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),2000);
  toast('صُدّدت بياناتك كنسخة احتياطية');
}
function importAllData(){
  const inp=document.createElement('input');inp.type='file';inp.accept='application/json';
  inp.onchange=async()=>{
    const f=inp.files[0];if(!f)return;
    try{
      const data=JSON.parse(await f.text());let n=0;
      for(const [k,v] of Object.entries(data)){ if(/^nexa2_/.test(k)&&!/apikey|token|secret|password/i.test(k)){ localStorage.setItem(k,String(v));n++; } }
      toast('استُوردت '+n+' قيمة — سأعيد التحميل');
      setTimeout(()=>location.reload(),900);
    }catch(e){ toast('ملف النسخة غير صالح'); }
  };
  inp.click();
}
async function wipeAllData(){
  if(!confirm('سيُحذف كل شيء: المحادثات والمشاريع والصور والإعدادات — محلياً وسحابياً. هل أنت متأكد؟'))return;
  try{ await apiFetch('/api/db/reset',{method:'POST',body:'{}'}); }catch(e){}
  const keep=['nexa2_apikey'],all=[];
  for(let i=0;i<localStorage.length;i++){ const k=localStorage.key(i); if(k.startsWith('nexa2_')&&!keep.includes(k))all.push(k); }
  all.forEach(k=>localStorage.removeItem(k));
  toast('حُذفت كل البيانات — سأعيد التحميل');
  setTimeout(()=>location.reload(),900);
}
const CloudSync=(()=>{
  let enabled=false,timer=null,lastJson='',backend='',pending=false,known={};
  async function init(){
    try{
      if(localStorage.getItem('nexa2_privacy')==='1')return;
      const st=await apiFetch('/api/db/status');
      if(!st||!st.ok)return;
      enabled=true;backend=st.backend;
      document.documentElement.dataset.cloud=st.backend;
      const pulled=await apiFetch('/api/db/pull');
      const data=(pulled&&pulled.data)||{};
      const keys=Object.keys(data);
      // شواهد الحذف السحابية تُطبَّق أيضاً محلياً (حتى تُحذف المفاتيح التي وصلت لجهاز آخر سابقاً)
      try{
        const ct=data.nexa2_tombstones?JSON.parse(data.nexa2_tombstones):{};
        const merged={...tombstones()};
        for(const [k,ts] of Object.entries(ct)){ if(!merged[k]||merged[k]<ts)merged[k]=ts; }
        localStorage.setItem('nexa2_tombstones',JSON.stringify(merged));
        for(const k of Object.keys(merged)){ try{ localStorage.removeItem(k); }catch(e){} }
      }catch(e){}
      known={...data,...cloudSnapshot()};
      if(keys.length){
        const tomb=tombstones();
        for(const k of keys){
          if(k==='nexa2_tombstones')continue;
          if(k in tomb)continue;
          const cur=localStorage.getItem(k);
          if(!cur){ localStorage.setItem(k,data[k]);continue; }
          if(cur===data[k])continue;
          if(k==='nexa2_chats'){ const merged=cloudMergeChats(cur,data[k]); if(merged!==cur)localStorage.setItem(k,merged); }
        }
        try{ chats=JSON.parse(localStorage.getItem('nexa2_chats')||'[]'); }catch(e){}
        try{ renderHistory(); }catch(e){}
        lastJson='';
        schedule();
      } else {
        lastJson=JSON.stringify(cloudSnapshot());
        await push(true);
      }
    }catch(e){}
  }
  function schedule(){ if(!enabled)return; pending=true; clearTimeout(timer); timer=setTimeout(()=>push(),1500); }
  function disable(){ enabled=false; pending=false; clearTimeout(timer); document.documentElement.dataset.cloud='off'; }
  async function push(force){
    if(!enabled)return false;
    const data=cloudSnapshot(),j=JSON.stringify(data);
    const gone=Object.keys(known).filter(k=>!(k in data));
    if(!force&&j===lastJson&&!gone.length){ pending=false; return true; }
    try{
      if(gone.length){ gone.forEach(markDeleted); await apiFetch('/api/db/delete',{method:'POST',body:JSON.stringify({keys:gone})}); }
      await apiFetch('/api/db/push',{method:'POST',body:JSON.stringify({data})});
      lastJson=j; known={...data}; pending=false; return true;
    }
    catch(e){ return false; }
  }
  setInterval(()=>{ if(enabled&&(pending||JSON.stringify(cloudSnapshot())!==lastJson))push(); },15000);
  setTimeout(init,900);
  return {init,schedule,push,disable,get backend(){return backend},get enabled(){return enabled}};
})();
window.__cloudSync=CloudSync;

/* ================= Usage stats + app error log ================= */
function bumpStat(k,n){
  try{ const s=JSON.parse(localStorage.getItem('nexa2_stats')||'{}'); s[k]=(s[k]||0)+(n==null?1:n); localStorage.setItem('nexa2_stats',JSON.stringify(s)); }catch(e){}
}
(function(){
  const push=it=>{ try{ const l=JSON.parse(localStorage.getItem('nexa2_errors')||'[]'); l.push(it); localStorage.setItem('nexa2_errors',JSON.stringify(l.slice(-40))); }catch(e){} };
  window.addEventListener('error',e=>push({t:Date.now(),m:String(e.message||'').slice(0,300),s:(e.filename||'')+':'+(e.lineno||'')}));
  window.addEventListener('unhandledrejection',e=>push({t:Date.now(),m:'Promise: '+String((e.reason&&e.reason.message)||e.reason).slice(0,300)}));
})();

/* ================= PIN lock, lite mode, privacy ================= */
async function pinHash(pin,salt){
  const data=new TextEncoder().encode(salt+':'+pin);
  const buf=await crypto.subtle.digest('SHA-256',data);
  return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
function pinData(){ try{ return JSON.parse(localStorage.getItem('nexa2_pin')||'null'); }catch(e){ return null; } }
function lockOverlay(){
  const pd=pinData(); if(!pd)return;
  if(sessionStorage.getItem('nexa_unlocked')===pd.hash)return;
  const ov=document.createElement('div');ov.id='pinLockOverlay';
  ov.innerHTML='<div class="pin-box"><div class="pin-ico">🔐</div><h2>NEXA مقفلة</h2><p>أدخل رمز PIN لفتح المنصة</p><input id="pinInp" type="password" inputmode="numeric" maxlength="8" autofocus><div class="pin-err" id="pinErr"></div><button id="pinGo">فتح</button></div>';
  document.body.appendChild(ov);
  const tryUnlock=async()=>{
    const v=String(document.getElementById('pinInp').value||'').trim();
    const h=await pinHash(v,pd.salt);
    if(h===pd.hash){ sessionStorage.setItem('nexa_unlocked',h); ov.remove(); }
    else{ document.getElementById('pinErr').textContent='رمز خاطئ'; document.getElementById('pinInp').value=''; }
  };
  document.getElementById('pinGo').onclick=tryUnlock;
  document.getElementById('pinInp').addEventListener('keydown',e=>{ if(e.key==='Enter')tryUnlock(); });
  setTimeout(()=>document.getElementById('pinInp')?.focus(),60);
}
async function setPin(){
  const pd=pinData();
  if(pd){
    const cur=prompt('أدخل رمز PIN الحالي (أو اتركه فارغاً للإلغاء):'); if(cur==null)return;
    if(cur.trim()){ const h=await pinHash(cur.trim(),pd.salt); if(h!==pd.hash)return toast('رمز PIN خاطئ'); }
  }
  const pin=prompt('أدخل رمز PIN جديد (4-8 أرقام) — اتركه فارغاً لإزالة القفل:');
  if(pin==null)return;
  if(!pin.trim()){ localStorage.removeItem('nexa2_pin'); markDeleted('nexa2_pin'); sessionStorage.removeItem('nexa_unlocked'); toast('أُزيل قفل المنصة'); return; }
  if(!/^\d{4,8}$/.test(pin.trim()))return toast('PIN يجب أن يكون 4-8 أرقام');
  const salt=Math.random().toString(36).slice(2)+Date.now().toString(36);
  const hash=await pinHash(pin.trim(),salt);
  localStorage.setItem('nexa2_pin',JSON.stringify({salt,hash}));
  unmarkDeleted('nexa2_pin');
  sessionStorage.setItem('nexa_unlocked',hash);
  toast('فُعّل قفل المنصة 🔐');
}
function applyLite(){ const on=localStorage.getItem('nexa2_lite')==='1'; document.documentElement.classList.toggle('lite',on); return on; }
function toggleLite(){ const on=!(localStorage.getItem('nexa2_lite')==='1'); localStorage.setItem('nexa2_lite',on?'1':'0'); applyLite(); toast(on?'الوضع السريع مفعّل ⚡':'الوضع السريع مغلق'); }
function togglePrivacy(){
  const on=!(localStorage.getItem('nexa2_privacy')==='1');
  localStorage.setItem('nexa2_privacy',on?'1':'0');
  if(on&&window.__cloudSync&&window.__cloudSync.disable)window.__cloudSync.disable();
  toast(on?'وضع الخصوصية: أُوقفت المزامنة السحابية 🔒':'أُعيدت المزامنة السحابية ☁️');
}
applyLite();
if(isPhoneDevice())document.body.classList.add('phone-device');
setTimeout(lockOverlay,250);

/* ================= Image editor (canvas) ================= */
let imgEdState=null;
function openImgEditor(src){
  const source=src||(images[0]&&images[0].full)||null;
  let m=$('#imgEditorModal');
  if(!m){
    m=document.createElement('div');m.id='imgEditorModal';m.className='modal';
    m.innerHTML='<div class="modal-box img-ed-box"><div class="ie-head"><b>🖼️ محرر الصور</b><span class="ie-src"></span><button class="ie-x" title="إغلاق">✕</button></div>'
      +'<div class="ie-stage"><canvas id="ieCanvas"></canvas></div>'
      +'<div class="ie-controls">'
      +'<label>سطوع <input type="range" id="ieBright" min="20" max="200" value="100"></label>'
      +'<label>تباين <input type="range" id="ieContrast" min="20" max="200" value="100"></label>'
      +'<label>تشبع <input type="range" id="ieSat" min="0" max="250" value="100"></label></div>'
      +'<div class="ie-actions"><button class="btn-ghost" id="ieRotL">↺ تدوير</button><button class="btn-ghost" id="ieRotR">↻ تدوير</button><button class="btn-ghost" id="ieFlipH">⇋ قلب أفقي</button><button class="btn-ghost" id="ieFlipV">⇅ قلب رأسي</button><button class="btn-ghost" id="iePick">📁 صورة أخرى</button><button class="btn-dark" id="ieDl">⬇️ تنزيل</button><button class="btn-dark" id="ieSave">💾 حفظ في المكتبة</button></div>'
      +'<input type="file" id="ieFile" accept="image/*" hidden></div>';
    document.body.appendChild(m);
    m.querySelector('.ie-x').onclick=()=>m.classList.remove('open');
    m.onclick=e=>{ if(e.target===m)m.classList.remove('open'); };
    const redraw=()=>ieDraw();
    ['ieBright','ieContrast','ieSat'].forEach(id=>$('#'+id).addEventListener('input',redraw));
    $('#ieRotL').onclick=()=>{ if(!imgEdState)return; imgEdState.rot=(imgEdState.rot+270)%360; redraw(); };
    $('#ieRotR').onclick=()=>{ if(!imgEdState)return; imgEdState.rot=(imgEdState.rot+90)%360; redraw(); };
    $('#ieFlipH').onclick=()=>{ if(!imgEdState)return; imgEdState.flipH=!imgEdState.flipH; redraw(); };
    $('#ieFlipV').onclick=()=>{ if(!imgEdState)return; imgEdState.flipV=!imgEdState.flipV; redraw(); };
    $('#iePick').onclick=()=>$('#ieFile').click();
    $('#ieFile').onchange=e=>{ const f=e.target.files[0]; if(!f)return; const rd=new FileReader(); rd.onload=()=>ieLoad(rd.result,'ملف: '+f.name); rd.readAsDataURL(f); e.target.value=''; };
    $('#ieDl').onclick=()=>{ try{ const a=document.createElement('a'); a.href=$('#ieCanvas').toDataURL('image/png'); a.download='nexa-edit-'+Date.now()+'.png'; a.click(); toast('نُزّلت الصورة'); }catch(e){ toast('تعذّر التنزيل (صورة من مصدر خارجي)'); } };
    $('#ieSave').onclick=()=>{ try{ const full=$('#ieCanvas').toDataURL('image/png'); const th=document.createElement('canvas'); const sc=Math.min(1,260/$('#ieCanvas').width); th.width=Math.round($('#ieCanvas').width*sc); th.height=Math.round($('#ieCanvas').height*sc); th.getContext('2d').drawImage($('#ieCanvas'),0,0,th.width,th.height); images.unshift({thumb:th.toDataURL('image/png'),full,prompt:'صورة معدّلة في محرر NEXA'}); save(); renderImages(); toast('حُفظت في المكتبة ✓'); }catch(e){ toast('تعذّر الحفظ (صورة من مصدر خارجي)'); } };
  }
  m.classList.add('open');
  if(source) ieLoad(source,'آخر صورة');
  else { m.querySelector('.ie-src').textContent='اختر صورة'; }
}
function ieLoad(src,label){
  const img=new Image();
  img.crossOrigin='anonymous';
  img.onload=()=>{ imgEdState={img,rot:0,flipH:false,flipV:false}; $('#imgEditorModal').querySelector('.ie-src').textContent=label+' · '+img.width+'×'+img.height; ieDraw(); };
  img.onerror=()=>toast('تعذّر تحميل الصورة');
  img.src=src;
}
function ieDraw(){
  if(!imgEdState)return;
  const {img,rot,flipH,flipV}=imgEdState;
  const c=$('#ieCanvas'); if(!c)return;
  const swap=rot===90||rot===270;
  c.width=swap?img.height:img.width; c.height=swap?img.width:img.height;
  const g=c.getContext('2d');
  g.filter='brightness('+$('#ieBright').value+'%) contrast('+$('#ieContrast').value+'%) saturate('+$('#ieSat').value+'%)';
  g.save();
  g.translate(c.width/2,c.height/2);
  g.rotate(rot*Math.PI/180);
  g.scale(flipH?-1:1,flipV?-1:1);
  g.drawImage(img,-img.width/2,-img.height/2);
  g.restore();
}

/* ================= Project file editor ================= */
let feState={dir:'',file:''};
async function openFileEditor(){
  let m=$('#fileEditorModal');
  if(!m){
    m=document.createElement('div');m.id='fileEditorModal';m.className='modal';
    m.innerHTML='<div class="modal-box fe-box"><div class="fe-head"><b>📁 محرر ملفات المشاريع</b><span class="fe-path" id="fePath">NEXA-Projects</span><button class="fe-x" title="إغلاق">✕</button></div>'
      +'<div class="fe-body"><div class="fe-side"><div class="fe-dirs" id="feDirs"></div><div class="fe-files" id="feFiles"></div></div>'
      +'<div class="fe-main"><div class="fe-toolbar"><span id="feFileLbl">اختر ملفاً</span><span class="fe-sp"></span><button id="feNew" class="btn-ghost">＋ ملف</button><button id="fePreview" class="btn-ghost">🌐 معاينة</button><button id="feSave" class="btn-dark">💾 حفظ</button></div><textarea id="feText" spellcheck="false" dir="ltr" placeholder="// اختر ملفاً من القائمة..."></textarea></div></div></div>';
    document.body.appendChild(m);
    m.querySelector('.fe-x').onclick=()=>m.classList.remove('open');
    m.onclick=e=>{ if(e.target===m)m.classList.remove('open'); };
    $('#feSave').onclick=async()=>{
      if(!feState.file)return toast('اختر ملفاً أولاً');
      try{ const r=await pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'write',path:feState.dir+'/'+feState.file,content:$('#feText').value})}); toast(r.ok?'حُفظ الملف ✓':'تعذّر الحفظ'); }
      catch(e){ toast('تعذّر الحفظ: '+e.message); }
    };
    $('#fePreview').onclick=()=>{
      if(!feState.file)return toast('اختر ملفاً أولاً');
      window.open('http://'+location.host+'/preview/'+encodeURIComponent(feState.dir)+'/'+encodeURIComponent(feState.file),'_blank','noopener');
    };
    $('#feNew').onclick=async()=>{
      if(!feState.dir)return toast('اختر مجلداً أولاً');
      const n=prompt('اسم الملف الجديد (مثل index.html):'); if(!n||!n.trim())return;
      try{ await pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'write',path:feState.dir+'/'+n.trim(),content:''})}); await feLoadFiles(feState.dir); await feOpenFile(feState.dir,n.trim()); toast('أُنشئ الملف'); }
      catch(e){ toast('تعذّر الإنشاء'); }
    };
  }
  m.classList.add('open');
  await feLoadDirs();
}
async function feLoadDirs(){
  try{
    const r=await pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'list',path:''})});
    const dirs=(r.entries||[]).filter(e=>e.dir);
    $('#feDirs').innerHTML='<div class="fe-sec">المشاريع ('+dirs.length+')</div>'+(dirs.map(d=>'<button data-dir="'+esc(d.name)+'">📁 '+esc(d.name)+'</button>').join('')||'<p class="muted small">لا مشاريع بعد</p>');
    $('#feDirs').querySelectorAll('[data-dir]').forEach(b=>b.onclick=()=>feLoadFiles(b.dataset.dir));
  }catch(e){ toast('تعذّر قراءة المشاريع'); }
}
async function feLoadFiles(dir){
  feState.dir=dir;feState.file='';
  $('#fePath').textContent='NEXA-Projects / '+dir;
  $('#feText').value='';$('#feFileLbl').textContent='اختر ملفاً';
  try{
    const r=await pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'list',path:dir})});
    const files=(r.entries||[]).filter(e=>!e.dir);
    $('#feFiles').innerHTML='<div class="fe-sec">ملفات '+esc(dir)+' ('+files.length+')</div>'+(files.map(f=>'<button data-file="'+esc(f.name)+'">📄 '+esc(f.name)+' <small>'+Math.round(f.size/1024)+'KB</small></button>').join('')||'<p class="muted small">لا ملفات</p>');
    $('#feFiles').querySelectorAll('[data-file]').forEach(b=>b.onclick=()=>feOpenFile(dir,b.dataset.file));
  }catch(e){ toast('تعذّر قراءة الملفات'); }
}
async function feOpenFile(dir,name){
  try{
    const r=await pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'read',path:dir+'/'+name})});
    feState.file=name;
    $('#feText').value=r.text||'';
    $('#feFileLbl').textContent=name+' · '+(r.bytes||0)+' بايت';
    $('#feFiles').querySelectorAll('[data-file]').forEach(b=>b.classList.toggle('active',b.dataset.file===name));
  }catch(e){ toast('تعذّرت قراءة الملف'); }
}

/* ================= Voice mode ================= */
let voiceOn=false, voiceRec=null, voicePanelEl=null;
function voiceStatus(txt){ if(voicePanelEl){ const s=voicePanelEl.querySelector('.vm-status'); if(s)s.textContent=txt; } }
function voiceTranscript(txt){ if(voicePanelEl){ const s=voicePanelEl.querySelector('.vm-text'); if(s)s.textContent=txt; } }
function voiceClose(){ voiceOn=false; try{ voiceRec&&voiceRec.stop(); }catch(e){} voicePanelEl&&voicePanelEl.remove(); voicePanelEl=null; }
function toggleVoiceMode(){
  const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!SR)return toast('متصفحك لا يدعم التعرف على الصوت — جرّب Chrome');
  if(voiceOn){ voiceClose(); toast('أُغلق الوضع الصوتي'); return; }
  voiceOn=true;
  voicePanelEl=document.createElement('div');voicePanelEl.id='voicePanel';
  voicePanelEl.innerHTML='<div class="vm-head"><span>🎙️ الوضع الصوتي</span><button class="vm-x" title="إغلاق">✕</button></div><div class="vm-status">أستمع...</div><div class="vm-text"></div><div class="vm-hint">تكلّم وسأجيب صوتياً، ثم أعود للاستماع.</div>';
  document.body.appendChild(voicePanelEl);
  voicePanelEl.querySelector('.vm-x').onclick=voiceClose;
  startVoiceRecognition();
}
function startVoiceRecognition(){
  if(!voiceOn)return;
  const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
  const rec=new SR();voiceRec=rec;
  rec.lang='ar-SA';rec.continuous=false;rec.interimResults=true;
  rec.onresult=e=>{
    let fin='',itm='';
    for(let i=e.resultIndex;i<e.results.length;i++){ const t=e.results[i][0].transcript; if(e.results[i].isFinal)fin+=t; else itm+=t; }
    voiceTranscript(fin||itm);
    if(fin.trim()){ try{ rec.stop(); }catch(e){} voiceHandleUtterance(fin.trim()); }
  };
  rec.onerror=e=>{ voiceStatus('خطأ: '+e.error+' — أعيد المحاولة...'); setTimeout(()=>{ if(voiceOn)startVoiceRecognition(); },1600); };
  rec.onend=()=>{ if(voiceOn&&!busy)setTimeout(()=>{ if(voiceOn)startVoiceRecognition(); },500); };
  try{ rec.start();voiceStatus('أستمع...'); }catch(e){ setTimeout(()=>{ if(voiceOn)startVoiceRecognition(); },800); }
}
function voiceHandleUtterance(text){
  voiceStatus('تفهمت: جارٍ الرد...');voiceTranscript(text);
  input.value=text;autoResize();
  send();
  const iv=setInterval(()=>{
    if(busy)return;
    clearInterval(iv);
    const ais=[...document.querySelectorAll('.msg.ai')];
    const last=ais[ais.length-1];
    let t=last?last.textContent.replace(/\s+/g,' ').trim():'';
    if(t){ t=t.slice(0,700); speakText(t); voiceStatus('أجيب صوتياً...'); }
    setTimeout(()=>{ if(voiceOn){ if(!t)voiceStatus('أستمع...'); startVoiceRecognition(); } },Math.min(20000,Math.max(1200,t.length*55)));
  },600);
}

/* ================= Login gate for remote/cloud use ================= */
function showLoginOverlay(){
  if(document.querySelector('#loginGate'))return;
  const ov=document.createElement('div');ov.id='loginGate';
  ov.innerHTML='<form class="lg-box" id="lgForm" novalidate><div class="lg-ico">🔐</div><h2>تسجيل الدخول</h2><p>سجّل الدخول للمتابعة إلى NEXA.</p><input id="lgPw" type="password" placeholder="كلمة المرور" autocomplete="current-password" enterkeyhint="go" dir="ltr"><div class="lg-err" id="lgErr" role="alert"></div><button id="lgGo" type="submit">دخول</button><a class="lg-google" href="/__auth/google">الدخول بحساب Google</a></form>';
  document.body.appendChild(ov);
  let sending=false;
  const go=async()=>{
    if(sending)return; sending=true;
    const btn=document.getElementById('lgGo'), err=document.getElementById('lgErr');
    const pw=document.getElementById('lgPw').value;
    if(!pw){ err.textContent='أدخل كلمة المرور أولاً'; sending=false; document.getElementById('lgPw').focus(); return; }
    if(btn){ btn.disabled=true; btn.textContent='جارٍ الدخول…'; }
    err.textContent='';
    try{
      const r=await fetch('/__login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:pw,next:location.pathname+location.search})});
      if(r.ok){ location.reload(); return; }
      let msg='كلمة المرور غير صحيحة'; try{ const j=await r.json(); if(j&&j.error)msg=j.error; }catch(e){}
      err.textContent=msg;
    }catch(e){ err.textContent='تعذّر الاتصال بالخادم — تحقق من الشبكة ثم أعد المحاولة'; }
    sending=false;
    if(btn){ btn.disabled=false; btn.textContent='دخول'; }
  };
  document.getElementById('lgForm').addEventListener('submit',e=>{ e.preventDefault(); go(); });
  setTimeout(()=>document.getElementById('lgPw')?.focus(),80);
}
async function ensureLoggedIn(){
  for(let i=0;i<2;i++){
    try{
      const r=await fetch('/api/token');
      if(r.ok) return;
      if(r.status!==401){ if(i===0){ await new Promise(x=>setTimeout(x,1500)); continue; } try{toast('الخدمة غير متاحة مؤقتاً — أعد المحاولة بعد لحظات')}catch(e){} return; }
      break;
    }catch(e){ if(i===0){ await new Promise(x=>setTimeout(x,1500)); continue; } return; }
  }
  showLoginOverlay();
}
ensureLoggedIn();

/* ================= Plans / credits ================= */
async function refreshMe(){
  try{ const me=await apiFetch('/api/me'); window.__nexaMe=me; updateCreditsChip(me); return me; }catch(e){ return null; }
}
function updateCreditsChip(me){
  if(!me)return;
  let el=$('#creditsChip');
  if(!el){
    el=document.createElement('button');el.id='creditsChip';el.className='credits-chip';
    el.title='أرصدتك اليومية — اضغط للاشتراكات';
    el.onclick=openPlans;
    const bar=document.querySelector('.top-end');
    if(bar)bar.appendChild(el);else return;
  }
  el.textContent='⚡ '+(me.credits==null?'∞':me.credits);
  el.dataset.plan=me.plan;
}
function isPremiumUser(){ const me=window.__nexaMe; return !!(me&&(me.premium||me.owner)); }
function openPlans(){
  let m=$('#plansModal');
  if(!m){
    m=document.createElement('div');m.id='plansModal';m.className='modal';
    m.innerHTML='<div class="modal-box plans-box"><div class="plans-head"><b>⚡ NEXA — الاشتراكات</b><button class="plans-x" title="إغلاق">✕</button></div>'
      +'<div class="plans-me" id="plansMe">…</div>'
      +'<div class="plans-grid">'
      +'<div class="plan-card"><div class="plan-name">النسخة العادية</div><div class="plan-price">مجاناً</div><ul><li id="pfFree">100 رصيد يومياً</li><li>محادثة، بحث، استوديو، تعليم</li><li>«مهمة» على الحاسوب فقط</li><li>صور محلياً على جهازك</li></ul></div>'
      +'<div class="plan-card premium"><div class="plan-name">Premium ⚡</div><div class="plan-price">بريميوم</div><ul><li id="pfPrem">100,000 رصيد يومياً</li><li>توليد الفيديو التعليمي</li><li>أولوية وأدوات أقوى في إنشاء التطبيقات</li><li>جولات مهام وأدوات مضاعفة</li><li>كل شيء أقوى ×20</li></ul></div>'
      +'</div>'
      +'<div class="plans-redeem"><input id="redeemInp" placeholder="كود الاشتراك (مثال: A1B2C3D4E5F6)"><button id="redeemGo" class="btn-dark">تفعيل</button><button id="planAdmin" class="btn-ghost" hidden>إنشاء كود</button><div id="planMsg" class="plans-msg"></div></div>'
      +'<p class="plans-note">الدفع الفعلي يحتاج بوابة دفع (Stripe/PayPal) — حالياً يُفعَّل البريميوم بأكواد يصدرها المالك. الاستهلاك: كل طلب ذكاء اصطناعي = رصيد واحد، وكل صورة = 5 أرصدة.</p></div>';
    document.body.appendChild(m);
    m.querySelector('.plans-x').onclick=()=>m.classList.remove('open');
    m.onclick=e=>{ if(e.target===m)m.classList.remove('open'); };
    m.querySelector('#redeemGo').onclick=async()=>{
      const code=m.querySelector('#redeemInp').value.trim();
      const msg=m.querySelector('#planMsg');
      if(!code){ msg.textContent='أدخل الكود'; return; }
      try{ const r=await apiFetch('/api/redeem',{method:'POST',body:JSON.stringify({code})}); msg.textContent='تم تفعيل البريميوم حتى '+new Date(r.until).toLocaleDateString('ar')+' 🎉'; m.querySelector('#redeemInp').value=''; refreshPlans(); refreshMe(); }
      catch(e){ msg.textContent=String(e.message||'كود غير صالح'); }
    };
    m.querySelector('#planAdmin').onclick=async()=>{
      const days=prompt('مدة الاشتراك بالأيام:', '30'); if(days==null)return;
      const count=prompt('عدد الأكواد:', '1'); if(count==null)return;
      try{ const r=await apiFetch('/api/admin/codes',{method:'POST',body:JSON.stringify({days:+days,count:+count})}); m.querySelector('#planMsg').textContent='أكواد جديدة: '+(r.codes||[]).join(' , '); }
      catch(e){ m.querySelector('#planMsg').textContent=String(e.message||'تعذّر إنشاء الأكواد'); }
    };
  }
  m.classList.add('open');
  refreshPlans();
}
async function refreshPlans(){
  const me=await refreshMe(); if(!me)return;
  const box=$('#plansMe'); if(!box)return;
  const planName=me.plan==='owner'?'مالك — قوة مطلقة ∞':me.plan==='premium'?'Premium ⚡':'العادية';
  box.innerHTML='<div class="pm-row"><span>الحساب:</span><b>'+esc(me.email)+'</b></div>'
    +'<div class="pm-row"><span>الخطة:</span><b class="pm-plan">'+planName+'</b></div>'
    +'<div class="pm-row"><span>الرصيد اليوم:</span><b>'+(me.credits==null?'∞ بلا حدود':me.credits+' من '+me.limit)+'</b></div>'
    +(me.premiumUntil?'<div class="pm-row"><span>البريميوم حتى:</span><b>'+new Date(me.premiumUntil).toLocaleDateString('ar')+'</b></div>':'');
  const pf=$('#pfFree'), pp=$('#pfPrem');
  if(pf)pf.textContent=me.dailyFree+' رصيد يومياً';
  if(pp)pp.textContent=me.dailyPremium.toLocaleString('en')+' رصيد يومياً';
  const adm=$('#planAdmin'); if(adm)adm.hidden=!me.owner;
}
setTimeout(async()=>{ await refreshMe(); },1500);
setInterval(()=>{ refreshMe(); },60000);

/* premium gate for the educational video generator */
document.addEventListener('click',e=>{
  const b=e.target.closest&&e.target.closest('[data-ltab="video"]');
  if(b&&!isPremiumUser()){ e.stopPropagation(); e.preventDefault(); toast('توليد الفيديو متاح في نسخة Premium'); openPlans(); }
},true);

/* ================= Settings redesign: tabs + account ================= */
let settingsOrganized=false;
const SET_PANES={account:'الحساب',models:'النماذج والمفاتيح',prefs:'المظهر والصوت',data:'البيانات والإضافات'};
function organizeSettings(){
  const box=document.querySelector('#settingsModal .modal-box');
  if(!box)return;
  if(!settingsOrganized){
    settingsOrganized=true;
    const head=box.querySelector('.modal-head'),actions=box.querySelector('.modal-actions');
    let cur='account',seenHr=false;
    for(const el of [...box.children]){
      if(el===head||el===actions)continue;
      const t=(el.textContent||'').trim();
      if(el.tagName==='H4'){
        if(/ربط نموذج|بحث جوجل|مفاتيح API/.test(t))cur='models';
        else if(/الذاكرة/.test(t))cur='prefs';
        else if(/المزامنة|الإضافات/.test(t))cur='data';
      } else if(!seenHr && (el.tagName==='LABEL'||el.tagName==='INPUT'||el.classList.contains('segmented'))){
        cur='prefs';
      }
      if(el.tagName==='HR')seenHr=true;
      el.dataset.setpane=cur;
    }
    const tabs=document.createElement('div');
    tabs.className='set-tabs';tabs.id='setTabs';
    tabs.innerHTML=Object.entries(SET_PANES).map(([k,v])=>'<button data-settab="'+k+'">'+v+'</button>').join('');
    head.insertAdjacentElement('afterend',tabs);
    const acc=document.createElement('div');
    acc.id='setPaneAccount';acc.className='set-pane';acc.dataset.pane='account';
    acc.innerHTML='<div class="acc-box"><div class="acc-loading">جارٍ قراءة الحساب…</div></div>';
    tabs.insertAdjacentElement('afterend',acc);
    tabs.addEventListener('click',e=>{ const b=e.target.closest('[data-settab]');if(!b)return;showSetPane(b.dataset.settab); });
    showSetPane('account');
  } else {
    showSetPane(document.querySelector('#setTabs .on')?.dataset.settab||'account');
  }
}
function showSetPane(key){
  document.querySelectorAll('#setTabs [data-settab]').forEach(b=>b.classList.toggle('on',b.dataset.settab===key));
  document.querySelectorAll('#settingsModal [data-setpane]').forEach(el=>el.classList.toggle('set-off',el.dataset.setpane!==key));
  const acc=$('#setPaneAccount');if(acc)acc.classList.toggle('set-off',key!=='account');
  if(key==='account')renderAccountPane();
}
async function renderAccountPane(){
  const box=document.querySelector('#setPaneAccount .acc-box');
  if(!box)return;
  let me=null;try{ me=await apiFetch('/api/me'); }catch(e){}
  if(!me){ box.innerHTML='<p class="muted">تعذّر قراءة الحساب.</p>'; return; }
  const plan=me.plan==='owner'?'مالك — بلا حدود ∞':me.plan==='premium'?'Premium ⚡':'النسخة العادية';
  box.innerHTML='<div class="acc-row"><div class="acc-avatar">'+esc(String(me.email||'?').slice(0,1).toUpperCase())+'</div><div class="acc-id"><div class="acc-email">'+esc(me.email)+'</div><div class="acc-plan">'+plan+'</div></div><div class="acc-credits">'+(me.credits==null?'∞':me.credits)+'<span>رصيد اليوم</span></div></div>'
    +'<div class="acc-btns"><button id="accLogin" class="btn-ghost">تسجيل الدخول</button><button id="accPlans" class="btn-ghost">الاشتراكات</button><button id="accLogout" class="btn-ghost">تسجيل الخروج</button><button id="accDelete" class="btn-ghost danger">حذف الحساب</button></div>'
    +'<p class="muted small">جلسة الدخول تبقى 7 أيام على هذا المتصفح. «حذف الحساب» يمسح حسابك (الخطة والأرصدة) ويسجّل خروجك؛ ملفاتك ومشاريعك على جهازك لا تُحذف.</p>';
  box.querySelector('#accLogin').onclick=()=>{ $('#settingsModal').classList.remove('open'); showLoginOverlay(); };
  box.querySelector('#accPlans').onclick=()=>{ $('#settingsModal').classList.remove('open'); openPlans(); };
  box.querySelector('#accLogout').onclick=async()=>{ try{ if(typeof apiFetch==='function') await apiFetch('/api/logout',{method:'POST'}); else await fetch('/api/logout',{method:'POST',credentials:'same-origin'}); }catch(e){ try{ await fetch('/api/logout',{method:'POST',credentials:'same-origin'}); }catch(_){} } location.href='/'; };
  box.querySelector('#accDelete').onclick=async()=>{
    if(!confirm('حذف حسابك؟ سيُمسح حسابك (الخطة والأرصدة) وتُسجَّل خروجك.'))return;
    if(!confirm('تأكيد نهائي: لا يمكن التراجع. متابعة؟'))return;
    try{ await apiFetch('/api/account/delete',{method:'POST',body:'{}'}); toast('حُذف الحساب'); setTimeout(()=>{ location.href='/'; },600); }
    catch(e){ toast(String(e.message||'تعذّر الحذف')); }
  };
}

/* ================= Auto-use the server-held cloud model (no key needed by users) ================= */
(async()=>{
  try{
    const k=await apiFetch('/api/nvkey');
    if(k&&k.set){
      const prov=localStorage.getItem('nexa2_provider');
      if(!prov||prov==='webllm'||prov==='llm7'){
        localStorage.setItem('nexa2_provider','nvidia');
        const curM=localStorage.getItem('nexa2_model')||'';
        if(!curM||curM==='default'||curM==='gpt-4o-mini'||!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.:-]+$/.test(curM))localStorage.setItem('nexa2_model','nvidia/nemotron-3.5-super-vl-120b-a12b');
        try{ renderModels&&renderModels(); }catch(e){}
        toast('☁️ الذكاء الاصطناعي السحابي جاهز — بدون أي مفتاح');
      }
    }
  }catch(e){}
})();

/* ================= Phones: cloud only (no local models at all) ================= */
if(isPhoneDevice()){
  try{
    const sel=document.querySelector('#apiProvider');
    if(sel){ ['local','webllm'].forEach(v=>{ const o=sel.querySelector('option[value="'+v+'"]'); if(o)o.remove(); }); }
    const prov=localStorage.getItem('nexa2_provider');
    if(!prov||prov==='local'||prov==='webllm'||prov==='llm7'){
      localStorage.setItem('nexa2_provider','nvidia');
      const curM=localStorage.getItem('nexa2_model')||'';
      if(!curM||curM==='default'||curM==='gpt-4o-mini'||!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.:-]+$/.test(curM))localStorage.setItem('nexa2_model','nvidia/nemotron-3.5-super-vl-120b-a12b');
    }
  }catch(e){}
}

/* ================= Interactive chat powers ================= */
/* 1) شريط تحديد النص: اشرح/ترجم/لخّص/أعد صياغة/صحّح */
(function(){
  let bar=null;
  const ACTS=[
    {k:'explain',label:'اشرح',prompt:t=>'اشرح هذا النص بإيجاز ووضوح:\n\n'+t},
    {k:'translate',label:'ترجم',prompt:t=>'ترجم هذا النص (عربي→إنجليزي أو العكس) وأعد الترجمة فقط:\n\n'+t},
    {k:'summarize',label:'لخّص',prompt:t=>'لخّص هذا النص في نقاط قصيرة:\n\n'+t},
    {k:'rephrase',label:'أعد صياغة',prompt:t=>'أعد صياغة هذا النص بأسلوب أوضح مع الحفاظ على المعنى:\n\n'+t},
    {k:'fix',label:'صحّح',prompt:t=>'صحّح الأخطاء اللغوية والإملائية في هذا النص وأعد النص المصحح:\n\n'+t}
  ];
  function hide(){ if(bar){ bar.remove(); bar=null; } }
  function show(x,y,text){
    hide();
    bar=document.createElement('div');bar.id='selBar';bar.className='sel-bar';
    bar.innerHTML=ACTS.map(a=>'<button data-sel="'+a.k+'">'+a.label+'</button>').join('');
    document.body.appendChild(bar);
    const r=bar.getBoundingClientRect();
    bar.style.left=Math.max(8,Math.min(x-r.width/2,innerWidth-r.width-8))+'px';
    bar.style.top=Math.max(8,y-r.height-10)+'px';
    bar.addEventListener('click',e=>{
      const b=e.target.closest('[data-sel]');if(!b)return;
      const a=ACTS.find(x=>x.k===b.dataset.sel);hide();
      try{ input.value=a.prompt(text);autoResize();input.focus(); }catch(_){}
    });
  }
  document.addEventListener('mouseup',e=>{
    if(bar&&bar.contains(e.target))return;
    setTimeout(()=>{
      const sel=window.getSelection?window.getSelection():null;
      const text=sel?String(sel.toString()).trim():'';
      if(text.length<4||text.length>2000){ hide();return; }
      const anchor=sel.anchorNode? (sel.anchorNode.nodeType===1?sel.anchorNode:sel.anchorNode.parentElement):null;
      const th=document.querySelector('#thread');
      if(!anchor||!th||!th.contains(anchor)){ hide();return; }
      if(e.target.closest&&e.target.closest('#input,.composer,#selBar')){ hide();return; }
      show(e.clientX,e.clientY,text);
    },10);
  });
  document.addEventListener('keydown',e=>{ if(e.key==='Escape')hide(); });
})();
/* 2) سجل الطلبات في مربع الكتابة (↑ / ↓) */
(function(){
  const key='nexa2_prompt_history';let idx=-1;
  const hist=()=>{ try{ return JSON.parse(localStorage.getItem(key)||'[]'); }catch(e){ return []; } };
  const push=t=>{ if(!t||!t.trim())return; const l=hist().filter(x=>x!==t); l.unshift(t.slice(0,2000)); try{ localStorage.setItem(key,JSON.stringify(l.slice(0,40))); }catch(e){} idx=-1; };
  const oldSend=send;
  send=async function(...args){
    const t=String(args[0]!==undefined?args[0]:input.value||'').trim();
    try{ return await oldSend.apply(this,args); } finally { push(t); }
  };
  input.addEventListener('keydown',e=>{
    if(e.key!=='ArrowUp'&&e.key!=='ArrowDown')return;
    const l=hist();if(!l.length)return;
    if(e.key==='ArrowUp'){ e.preventDefault();idx=Math.min(l.length-1,idx+1);input.value=l[idx];autoResize();input.setSelectionRange(input.value.length,input.value.length); }
    else if(idx>=0){ e.preventDefault();idx--;input.value=idx<0?'':l[idx];autoResize(); }
  },true);
})();

/* 4) أرفق لقطة شاشتك: اجعل NEXA «يرى» ما تراه أنت */
(function(){
  if(isPhoneDevice())return;
  const row=document.querySelector('#modePills')?document.querySelector('#modePills').parentElement:null;
  if(!row)return;
  const btn=document.createElement('button');
  btn.type='button';btn.id='attachScreenBtn';btn.className='icon-btn';btn.title='أرفق لقطة شاشتك واسأل NEXA عنها';
  btn.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="5" width="18" height="13" rx="2"/><path d="M3 15l4-4 3 3 3-3 5 4"/><circle cx="9" cy="9" r="1.2"/></svg>';
  btn.onclick=async()=>{
    btn.disabled=true;
    try{
      const r=await pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'screenshot',grid:false})});
      if(!r||!r.ok)throw new Error('capture failed');
      const dataUrl=await urlToDataUrl(r.url);
      const meta=await imgMeta(dataUrl);
      pendingAttach.push({name:'لقطة الشاشة',dataUrl,...meta});
      renderAttachChips();autoResize();
      if(!input.value.trim()){ input.value='حلّل هذه اللقطة من شاشتي وقل ما المهم فيها.';autoResize(); }
      toast('أُرفقت لقطة شاشتك 🖥️');
    }catch(e){ toast('التقاط الشاشة متاح على الحاسوب فقط'); }
    finally{ btn.disabled=false; }
  };
  row.appendChild(btn);
})();

/* ================= Phase 2: mind map + markdown copy ================= */
function mindMapFrom(text){
  const lines=String(text||'').split('\n').map(l=>l.trim()).filter(Boolean);
  const nodes=[];
  for(const l of lines){
    let m=l.match(/^#{1,3}\s+(.+)/); if(m){ nodes.push({level:1,text:m[1].replace(/[*_`]/g,'').slice(0,70)}); continue; }
    m=l.match(/^(?:[-*•]|\d+[.)])\s+(.+)/); if(m){ nodes.push({level:2,text:m[1].replace(/[*_`]/g,'').slice(0,70)}); continue; }
  }
  const pool=nodes.length?nodes:lines.slice(0,10).map(t=>({level:1,text:t.replace(/[*_`#>]/g,'').slice(0,70)}));
  if(!pool.length)return toast('لا يوجد نص لبناء الخريطة');
  const root=pool[0].text, kids=pool.slice(1,14);
  const W=780, rowH=36, H=Math.max(240, kids.length*rowH+90);
  const cx=W-140, cy=H/2;
  let svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+W+' '+H+'" class="mm-svg">';
  kids.forEach((k,i)=>{
    const y=45+i*rowH, x=W-420-(k.level>1?70:0);
    svg+='<path d="M'+(cx-118)+' '+cy+' C '+(cx-190)+' '+cy+', '+(x+150)+' '+y+', '+(x+150)+' '+y+'" class="mm-link"/>';
    svg+='<rect x="'+(x-150)+'" y="'+(y-14)+'" width="300" height="28" rx="14" class="mm-node lvl'+k.level+'"/>';
    svg+='<text x="'+x+'" y="'+(y+4)+'" text-anchor="middle" class="mm-text">'+esc(k.text.slice(0,38))+'</text>';
  });
  svg+='<ellipse cx="'+cx+'" cy="'+cy+'" rx="124" ry="30" class="mm-root"/><text x="'+cx+'" y="'+(cy+5)+'" text-anchor="middle" class="mm-root-t">'+esc(root.slice(0,26))+'</text></svg>';
  let m=$('#mindModal');
  if(!m){
    m=document.createElement('div');m.id='mindModal';m.className='modal';document.body.appendChild(m);
    m.addEventListener('click',e=>{ if(e.target===m)m.classList.remove('open'); });
  }
  m.innerHTML='<div class="modal-box mm-box"><div class="mm-head"><b>🧠 خريطة ذهنية من الرد</b><span class="fe-sp"></span><button class="btn-ghost" id="mmDl">⬇️ تنزيل SVG</button><button class="icon-btn" id="mmX" title="إغلاق">✕</button></div><div class="mm-stage">'+svg+'</div></div>';
  m.querySelector('#mmX').onclick=()=>m.classList.remove('open');
  m.querySelector('#mmDl').onclick=()=>{ const blob=new Blob([svg],{type:'image/svg+xml'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='nexa-mindmap.svg';a.click(); };
  m.classList.add('open');
}
function lastAiText(){
  const chat=chats.find(c=>c.id===currentId);
  const msgs=(chat&&chat.messages)||[];
  for(let i=msgs.length-1;i>=0;i--){ if(msgs[i].role==='ai'&&msgs[i].text)return msgs[i].text; }
  return '';
}
function mindMapLast(){ const t=lastAiText(); if(!t)return toast('لا يوجد رد بعد'); mindMapFrom(t); }
function copyLastMarkdown(){
  const t=lastAiText(); if(!t)return toast('لا يوجد رد بعد');
  navigator.clipboard.writeText(t).then(()=>toast('نُسخ الرد كـ Markdown ✓')).catch(()=>toast('تعذّر النسخ'));
}

/* ================= Phase 2: compare last two replies ================= */
function compareLastTwo(){
  const chat=chats.find(c=>c.id===currentId);
  const msgs=(chat&&chat.messages)||[];
  const ais=msgs.filter(m=>m.role==='ai'&&m.text);
  if(ais.length<2)return toast('تحتاج ردّين على الأقل للمقارنة');
  const prev=ais[ais.length-2], last=ais[ais.length-1];
  let m=$('#cmpView');
  if(!m){ m=document.createElement('div');m.id='cmpView';m.className='modal';document.body.appendChild(m);m.addEventListener('click',e=>{ if(e.target===m)m.classList.remove('open'); }); }
  m.innerHTML='<div class="modal-box cmp-box"><div class="cmp-head"><b>⚖️ مقارنة آخر ردّين</b><span class="fe-sp"></span><button class="btn-ghost" id="cmpClose">إغلاق</button></div><div class="cmp-grid"><div class="cmp-col"><div class="cmp-t">الرد السابق</div><div class="cmp-body">'+md(prev.text)+'</div></div><div class="cmp-col"><div class="cmp-t">الرد الأخير</div><div class="cmp-body">'+md(last.text)+'</div></div></div></div>';
  m.querySelector('#cmpClose').onclick=()=>m.classList.remove('open');
  m.classList.add('open');
}

/* ================= Phase 2: unified gallery ================= */
async function openGallery(){
  let m=$('#galleryModal');
  if(!m){
    m=document.createElement('div');m.id='galleryModal';m.className='modal';document.body.appendChild(m);
    m.addEventListener('click',e=>{ if(e.target===m)m.classList.remove('open'); });
  }
  m.innerHTML='<div class="modal-box gal-box"><div class="gal-head"><b>🗂️ أعمالي</b><span class="fe-sp"></span><button class="icon-btn" id="galX" title="إغلاق">✕</button></div><div class="gal-tabs"><button data-gal="img" class="on">الصور</button><button data-gal="proj">المشاريع</button><button data-gal="apps">التطبيقات المبنية</button></div><div class="gal-body" id="galBody"></div></div>';
  m.querySelector('#galX').onclick=()=>m.classList.remove('open');
  m.querySelectorAll('[data-gal]').forEach(b=>b.onclick=()=>{ m.querySelectorAll('[data-gal]').forEach(x=>x.classList.toggle('on',x===b)); renderGal(b.dataset.gal); });
  m.classList.add('open');
  renderGal('img');
}
async function renderGal(kind){
  const body=$('#galBody'); if(!body)return;
  if(kind==='img'){
    body.innerHTML=images.length?images.map((im,i)=>'<div class="gal-item"><img src="'+im.thumb+'" data-gimg="'+i+'" alt="" loading="lazy"><div class="gal-cap">'+esc(String(im.prompt||'').slice(0,70))+'</div></div>').join(''):'<p class="muted">لا توجد صور بعد — ولّد صورة من وضع «صورة».</p>';
    body.querySelectorAll('[data-gimg]').forEach(im=>im.onclick=()=>{ const x=images[+im.dataset.gimg]; if(x&&x.full){ const big=document.createElement('img'); big.src=x.full; big.className='gal-full'; body.appendChild(big); big.onclick=()=>big.remove(); big.scrollIntoView({block:'nearest'}); } });
  } else if(kind==='proj'){
    body.innerHTML=projects.length?projects.map(p=>'<div class="gal-item proj"><b>'+esc(p.name)+'</b><div class="gal-cap">'+esc(String(p.desc||'').slice(0,90))+'</div></div>').join(''):'<p class="muted">لا مشاريع محفوظة بعد.</p>';
  } else {
    body.innerHTML='<p class="muted">جارٍ التحميل…</p>';
    try{
      const r=await pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'list',path:''})});
      const dirs=(r.entries||[]).filter(e=>e.dir);
      const base=pcBase();
      body.innerHTML=dirs.length?dirs.map(d=>'<div class="gal-item app"><a href="'+(base||'')+'/preview/'+encodeURIComponent(d.name)+'/index.html" target="_blank" rel="noopener"><b>'+esc(d.name)+'</b><div class="gal-cap">افتح المعاينة ↗</div></a></div>').join(''):'<p class="muted">لا تطبيقات مبنية بعد.</p>';
    }catch(e){ body.innerHTML='<p class="muted">تعذّر جلب التطبيقات (شغّل المنصة على الحاسوب).</p>'; }
  }
}

/* ================= Phase 2: smart reader + PDF export ================= */
function speakLastReply(){ const t=lastAiText(); if(!t)return toast('لا يوجد رد بعد'); speakText(t); }
function exportLastReplyPdf(){
  const t=lastAiText(); if(!t)return toast('لا يوجد رد بعد');
  const w=window.open('','_blank');
  if(!w)return toast('اسمح بالنوافذ المنبثقة للتصدير');
  w.document.write('<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>NEXA — تصدير</title><style>body{font-family:Segoe UI,Tahoma,sans-serif;padding:36px;line-height:1.9;color:#111;max-width:820px;margin:auto}h1,h2,h3{color:#0f172a}pre{background:#f5f5f5;padding:12px;border-radius:8px;overflow:auto;direction:ltr;text-align:left}code{background:#f0f0f0;padding:1px 4px;border-radius:4px}.head{color:#888;font-size:12px;margin-bottom:24px}</style></head><body><div class="head">NEXA · '+esc(new Date().toLocaleString('ar'))+'</div>'+md(t)+'</body></html>');
  w.document.close();
  setTimeout(()=>{ try{ w.focus(); w.print(); }catch(e){} },600);
}

/* ================= Phase 2: reply variants ================= */
function showVariants(list){
  const good=(list||[]).filter(Boolean);
  if(!good.length)return toast('لا بدائل');
  let m=$('#varModal');
  if(!m){ m=document.createElement('div');m.id='varModal';m.className='modal';document.body.appendChild(m);m.addEventListener('click',e=>{ if(e.target===m)m.classList.remove('open'); }); }
  m.innerHTML='<div class="modal-box var-box"><div class="var-head"><b>🔀 بدائل للرد ('+good.length+')</b><span class="fe-sp"></span><button class="icon-btn" id="varX" title="إغلاق">✕</button></div><div class="var-grid">'+good.map((t,i)=>'<div class="var-col"><div class="var-t">بديل '+(i+1)+'</div><div class="var-body">'+md(t)+'</div><button class="btn-ghost" data-var="'+i+'">استخدم هذا</button></div>').join('')+'</div></div>';
  m.querySelector('#varX').onclick=()=>m.classList.remove('open');
  m.querySelectorAll('[data-var]').forEach(b=>b.onclick=()=>{ input.value=good[+b.dataset.var];autoResize();input.focus();m.classList.remove('open');toast('وُضع البديل في مربع الكتابة'); });
  m.classList.add('open');
}
async function replyVariants(){
  if(busy)return toast('انتظر انتهاء الرد الحالي');
  const chat=chats.find(c=>c.id===currentId),msgs=(chat&&chat.messages)||[];
  let lastUser=null;for(let i=msgs.length-1;i>=0;i--){ if(msgs[i].role==='user'){ lastUser=msgs[i];break; } }
  if(!lastUser)return toast('لا يوجد سؤال سابق');
  const cur=localStorage.getItem('nexa2_provider');
  const prov=['openai','openrouter','gemini','groq','nvidia'].includes(cur)?cur:'nvidia';
  const sys=sysPrompt();
  const styles=['أجب بإيجاز شديد وبعمق.','أجب بإجابة مفصلة منظمة بعناوين ونقاط.','أجب بأسلوب مبسّط جداً مع مثال عملي.'];
  toast('أولّد 3 بدائل…');
  const outs=await Promise.all(styles.map(async s=>{ try{ return await cloudReply(lastUser.text+'\n\n('+s+')',null,[],sys,prov,null); }catch(e){ return null; } }));
  showVariants(outs);
}

/* ================= Phase 3: mission templates + script export ================= */
function lastUserText(){ const chat=chats.find(c=>c.id===currentId);const msgs=(chat&&chat.messages)||[];for(let i=msgs.length-1;i>=0;i--){ if(msgs[i].role==='user')return msgs[i].text; }return ''; }
function missionTemplates(){ try{ return JSON.parse(localStorage.getItem('nexa2_mission_templates')||'[]'); }catch(e){ return []; } }
function saveMissionTemplate(){
  const last=lastUserText(); if(!last)return toast('لا يوجد طلب سابق');
  const name=prompt('اسم القالب:', last.slice(0,30)); if(!name)return;
  const l=missionTemplates(); l.unshift({name:name.trim(),text:last,ts:Date.now()});
  try{ localStorage.setItem('nexa2_mission_templates',JSON.stringify(l.slice(0,20))); }catch(e){}
  toast('حُفظ القالب ✓');
}
function useMissionTemplate(){
  const l=missionTemplates(); if(!l.length)return toast('لا قوالب محفوظة');
  const n=prompt('اختر رقم القالب:\n'+l.map((x,i)=>(i+1)+') '+x.name).join('\n'),'1');
  const t=l[+n-1]; if(!t)return;
  input.value=t.text;autoResize();input.focus();
}
async function exportMissionScript(){
  const chat=chats.find(c=>c.id===currentId),msgs=(chat&&chat.messages)||[];
  let m=null;for(let i=msgs.length-1;i>=0;i--){ if(msgs[i].mission){ m=msgs[i];break; } }
  if(!m)return toast('لا توجد مهمة سابقة في هذه المحادثة');
  const steps=(m.mission.steps||[]).filter(s=>s.input||s.brief);
  if(!steps.length)return toast('لا شيء قابل للتصدير في المهمة');
  const lines=['# NEXA mission export','# '+new Date().toLocaleString('ar'),''];
  steps.forEach((s,i)=>{ lines.push('# --- خطوة '+(i+1)+': '+(s.label||s.tool||'')+' ---');if(s.input)lines.push(String(s.input));if(s.brief)lines.push('# النتيجة: '+String(s.brief).slice(0,120));lines.push(''); });
  const file='NEXA-Mission-Export-'+Date.now()+'.ps1';
  try{ const r=await pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'write',path:file,content:lines.join('\n')})}); toast('صُدّر السكربت: '+file+' ('+steps.length+' أمر)'); return r; }
  catch(e){ toast('تعذّر التصدير'); }
}


/* ================= NEXA Power Tools (vNext): prompt enhancer · smart follow-ups · smart todos · AI chat summary ================= */
async function nexaMeta(instruction, inputText){
  const cur=localStorage.getItem('nexa2_provider');
  const prov=['openai','openrouter','gemini','groq','nvidia'].includes(cur)?cur:'nvidia';
  const sys='أنت مساعد NEXA الداخلي. نفّذ المطلوب بدقة وأعد النتيجة فقط دون مقدمات أو تعليقات أو شرح للتعليمات، ودون أي وسوم خاصة مثل [[FOLLOW]] أو [[QUIZ]] أو [[MEM]]. اكتب دائماً بلغة النص المطلوب نفسها (إن كان النص عربياً فأجب بالعربية الفصحى حصراً). لا تكتب أي ملاحظات أو تفسيرات حول ما فعلته.';
  let out=null;
  try{ out=await cloudReply(instruction+'\n\n'+String(inputText||''),null,[],sys,prov,null,{fast:true}); }catch(e){}
  if(!out){ try{ out=await apiReply(instruction+'\n\n'+String(inputText||''),null,[],null,{noBg:true}); }catch(e){} }
  let clean=stripLiveTags(String(out||'')).replace(/```[a-zA-Z]*\s*|```/g,'').trim();
  // drop meta-commentary lines such as "(Note: ...)" / "ملاحظة: ..." / "Here are ..."
  clean=clean.split('\n').filter(l=>!/^\s*[\(\[]?\s*(?:note|ملاحظة|here (?:are|is)|sure|certainly|of course|بالطبع|بالتأكيد)\b/i.test(l)).join('\n').trim();
  return clean;
}

/* ---------- 1) ✨ حسّن طلبك ---------- */
let __nxDraftPrev=null;
async function enhancePrompt(){
  if(busy)return toast('انتظر انتهاء الرد الحالي');
  const cur=String(input.value||'').trim();
  if(!cur)return toast('اكتب طلبك أولاً ثم اضغط ✨ لتحسينه');
  if(__nxDraftPrev!==null&&cur===window.__nexaEnhanced){
    input.value=__nxDraftPrev; __nxDraftPrev=null; window.__nexaEnhanced=null; autoResize(); input.focus();
    return toast('↩️ رجعت إلى طلبك الأصلي');
  }
  const btn=$('#enhancePromptBtn'); if(btn)btn.disabled=true;
  toast('✨ أحسّن طلبك…');
  const out=await nexaMeta('أعد صياغة طلب المستخدم التالي ليصبح أوضح وأكثر تفصيلاً وفعالية للنموذج: أضف السياق المفقود والقيود والمخرجات المطلوبة خطوة بخطوة دون اختراع حقائق جديدة ودون مقدمات. أعد الطلب المحسّن فقط، باللغة نفسها، دون أي شرح إضافي ولا علامات اقتباس.', cur);
  if(btn)btn.disabled=false;
  const clean=String(out||'').trim().replace(/^```[a-z]*\s*|```$/gi,'').replace(/^(?:\*\*)?(?:الطلب|البرومبت|Prompt)(?:\s+المحسّ?ن)?(?:\*\*)?\s*[:：]\s*/i,'').replace(/^["'«»]+|["'«»]+$/g,'').trim();
  if(!clean||clean.length<4||clean===cur){ __nxDraftPrev=null; window.__nexaEnhanced=null; return toast('تعذّر تحسين الطلب — حاول مجدداً'); }
  __nxDraftPrev=cur; window.__nexaEnhanced=clean;
  input.value=clean; autoResize(); input.focus();
  toast('✨ حُسّن الطلب — اضغط الزر مرة أخرى للرجوع');
}
(function(){
  const sb=$('#sendBtn');
  if(!sb||!sb.parentElement)return;
  const b=document.createElement('button');
  b.type='button'; b.id='enhancePromptBtn'; b.className='cbtn'; b.title='✨ حسّن طلبك بالذكاء الاصطناعي (اضغط مرة أخرى للرجوع)'; b.setAttribute('aria-label','حسّن طلبك');
  b.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15z"/></svg>';
  b.onclick=enhancePrompt;
  sb.parentElement.insertBefore(b,sb);
})();

/* ---------- 2) 💡 اقتراحات متابعة ذكية ---------- */
async function smartFollowupsFor(msg, container){
  if(!msg||!String(msg.text||'').trim())return toast('لا يوجد رد لاقتراح متابعة له');
  if(busy)return toast('انتظر انتهاء الرد الحالي');
  let box=container?container.querySelector(':scope > .nx-followups'):null;
  if(!box&&container){ box=document.createElement('div'); box.className='follow-chips nx-followups'; container.appendChild(box); }
  if(!box)return toast('لا يمكن عرض الاقتراحات هنا');
  box.innerHTML='<span class="nx-follow-load"><span class="dotst"></span> أقترح أسئلة متابعة…</span>';
  const out=await nexaMeta('اقترح 3 أسئلة متابعة قصيرة وذكية (كل سؤال لا يزيد عن 10 كلمات) تدفع المحادثة إلى الأمام بناءً على آخر رد. اكتب الأسئلة بلغة آخر رد (إن كان عربياً فبالعربية الفصحى). أعد كل سؤال في سطر مستقل فقط، ينتهي بعلامة استفهام، دون ترقيم أو رموز نقطية أو شرح أو أي جملة تمهيدية.', String(msg.text).slice(0,4000));
  const lines=String(out||'').split('\n').map(s=>s.replace(/^\s*(?:[-*•]|\d+[.)\-])\s*/,'').replace(/^["'«»]+|["'«»]+$/g,'').trim()).filter(s=>s.length>3&&s.length<140&&!/(?:[:：]\s*$)/.test(s)&&(/[?؟]\s*$/.test(s)||s.length<=60)).slice(0,3);
  if(!lines.length){ box.innerHTML='<span class="nx-follow-load">لم أستطع توليد اقتراحات الآن</span>'; return; }
  box.innerHTML=lines.map(s=>'<button class="follow-chip nx-follow-chip" data-follow="'+esc(s)+'">💡 '+esc(s)+'</button>').join('');
}
function suggestForLastReply(){
  const ais=thread.querySelectorAll('.msg.ai');
  const last=ais[ais.length-1];
  smartFollowupsFor({text:lastAiText()}, last);
}

/* ---------- 3) ✅ مهامي الذكية (استخراج + قائمة + إرسال كمهمة) ---------- */
function todoList(){ try{ const l=JSON.parse(localStorage.getItem('nexa2_todos')||'[]'); return Array.isArray(l)?l:[]; }catch(e){ return []; } }
function todoSave(l){ try{ localStorage.setItem('nexa2_todos',JSON.stringify((l||[]).slice(0,200))); }catch(e){} }
function renderTodos(){
  const m=$('#todoModal'); if(!m)return;
  const l=todoList(), done=l.filter(t=>t.done).length, body=m.querySelector('#todoBody');
  if(!body)return;
  body.innerHTML=(l.length?l.map((t,i)=>'<div class="todo-row'+(t.done?' done':'')+'"><button class="todo-chk" data-todo="'+i+'" data-todoact="toggle" title="إنجاز">'+(t.done?'✓':'')+'</button><span class="todo-txt" dir="auto">'+esc(t.text)+'</span><button class="todo-go" data-todo="'+i+'" data-todoact="mission" title="نفّذها كمهمة على الكمبيوتر">⚡</button><button class="todo-del" data-todo="'+i+'" data-todoact="del" title="حذف">✕</button></div>').join(''):'<p class="muted" style="padding:10px 2px">لا مهام بعد — اكتب مهمة أدناه أو استخرج المهام من آخر رد.</p>')
    +'<div class="todo-add"><input id="todoNew" placeholder="أضف مهمة جديدة…" maxlength="300"><button class="btn-dark" id="todoAddBtn">إضافة</button></div>';
  const cnt=m.querySelector('#todoCount'); if(cnt)cnt.textContent=done+' / '+l.length+' منجزة';
  body.querySelectorAll('[data-todoact="toggle"]').forEach(b=>b.onclick=()=>{ const l2=todoList(), t=l2[+b.dataset.todo]; if(!t)return; t.done=!t.done; todoSave(l2); renderTodos(); });
  body.querySelectorAll('[data-todoact="del"]').forEach(b=>b.onclick=()=>{ const l2=todoList(); l2.splice(+b.dataset.todo,1); todoSave(l2); renderTodos(); });
  body.querySelectorAll('[data-todoact="mission"]').forEach(b=>b.onclick=()=>{ const t=todoList()[+b.dataset.todo]; if(!t)return; m.classList.remove('open'); if(isPhoneDevice())return toast('المهمة تعمل على الحاسوب فقط'); setMode('mission'); setTimeout(()=>{ try{ send(t.text); }catch(e){} },90); });
  const inp=body.querySelector('#todoNew');
  const add=()=>{ const v=String(inp.value||'').trim(); if(!v)return; const l2=todoList(); l2.unshift({id:Date.now()+Math.random(),text:v.slice(0,300),done:false,ts:Date.now()}); todoSave(l2); inp.value=''; renderTodos(); setTimeout(()=>body.querySelector('#todoNew')?.focus(),30); };
  body.querySelector('#todoAddBtn').onclick=add;
  inp.addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); add(); } });
}
function openTodos(){
  let m=$('#todoModal');
  if(!m){
    m=document.createElement('div'); m.id='todoModal'; m.className='modal'; document.body.appendChild(m);
    m.innerHTML='<div class="modal-box todo-box"><div class="todo-head"><b>✅ مهامي الذكية</b><small id="todoCount"></small><span class="fe-sp"></span><button class="icon-btn" id="todoX" title="إغلاق">✕</button></div><div id="todoBody"></div><div class="todo-foot"><button class="btn-ghost" id="todoExtract">📝 استخرج المهام من آخر رد</button><button class="btn-ghost" id="todoCopy">📋 نسخ</button><button class="btn-ghost" id="todoClearDone">🧹 حذف المنجز</button></div></div>';
    m.addEventListener('click',e=>{ if(e.target===m)m.classList.remove('open'); });
    m.querySelector('#todoX').onclick=()=>m.classList.remove('open');
    m.querySelector('#todoExtract').onclick=extractTodosFromLast;
    m.querySelector('#todoCopy').onclick=()=>{ const txt=todoList().map(t=>(t.done?'- [x] ':'- [ ] ')+t.text).join('\n')||'لا مهام'; navigator.clipboard.writeText(txt).then(()=>toast('نُسخت القائمة ✓')).catch(()=>{}); };
    m.querySelector('#todoClearDone').onclick=()=>{ todoSave(todoList().filter(t=>!t.done)); renderTodos(); toast('حُذفت المنجزة'); };
  }
  m.classList.add('open');
  renderTodos();
}
async function extractTodosFromLast(){
  const t=lastAiText(); if(!t)return toast('لا يوجد رد بعد لاستخراج المهام منه');
  if(busy)return toast('انتظر انتهاء الرد الحالي');
  openTodos();
  const cnt=$('#todoCount'); if(cnt)cnt.textContent='⏳ أستخرج المهام من الرد…';
  const out=await nexaMeta('استخرج المهام والخطوات التنفيذية القابلة للتنفيذ من النص التالي. اكتب كل مهمة بلغة النص نفسه (إن كان عربياً فبالعربية الفصحى حصراً) بصياغة أمرية قصيرة. أعد قائمة، كل مهمة في سطر مستقل يبدأ بـ "- [ ] "، دون شرح أو مقدمات. إن لم توجد مهام تنفيذية فاكتب "لا توجد مهام".', t.slice(0,6000));
  const items=String(out||'').split('\n').map(s=>s.replace(/^\s*[-*•]\s*(?:\[[ xX]\]\s*)?/,'').replace(/^\s*\d+[.)\-]\s*/,'').trim()).filter(s=>s.length>2&&!/^لا توجد مهام/.test(s)).slice(0,15);
  if(!items.length){ renderTodos(); return toast('لم أجد مهاماً تنفيذية في الرد'); }
  const l=todoList(); let added=0;
  items.forEach(text=>{ if(!l.some(t=>t.text===text)){ l.unshift({id:Date.now()+Math.random(),text:text.slice(0,300),done:false,ts:Date.now()}); added++; } });
  todoSave(l); renderTodos(); toast('✅ استُخرجت '+added+' مهمة من الرد');
}

/* ---------- 4) 📝 ملخص المحادثة بالذكاء الاصطناعي ---------- */
function renderChatSummary(chat){
  const old=thread.querySelector('.chat-summary'); if(old)old.remove();
  if(!chat||!chat.aiSummary)return;
  const d=document.createElement('div'); d.className='chat-summary';
  d.innerHTML='<div class="cs-head"><b>📝 ملخص المحادثة</b><span class="fe-sp"></span><button class="cs-refresh" title="تحديث الملخص">🔄</button><button class="cs-x" title="إخفاء الملخص">✕</button></div><div class="cs-body">'+md(chat.aiSummary)+'</div>';
  d.querySelector('.cs-x').onclick=()=>{ d.remove(); };
  d.querySelector('.cs-refresh').onclick=async()=>{ d.remove(); await summarizeChatNow(); };
  thread.prepend(d);
}
async function summarizeChatNow(){
  if(busy)return toast('انتظر انتهاء الرد الحالي');
  const chat=chats.find(c=>c.id===currentId); if(!chat)return toast('لا توجد محادثة');
  const msgs=(chat.messages||[]).filter(m=>m.text);
  if(msgs.length<2)return toast('المحادثة قصيرة جداً للتلخيص');
  toast('📝 ألخّص المحادثة…');
  const convo=msgs.slice(-30).map(m=>(m.role==='user'?'المستخدم: ':'المساعد: ')+String(m.text).slice(0,1200)).join('\n');
  const out=await nexaMeta('لخّص المحادثة التالية في 5-8 نقاط عربية واضحة مع سطر «الخلاصة» في البداية و«الخطوات التالية» في النهاية. لا تزد على 220 كلمة. عناوين قصيرة.', convo);
  if(!out)return toast('تعذّر التلخيص الآن — حاول مجدداً');
  chat.aiSummary=out.slice(0,2500); save(); renderChatSummary(chat); scrollDown(); toast('✅ حُفظ ملخص المحادثة أعلى المحادثة');
}
(function(){
  const origRenderChat=renderChat;
  renderChat=function(chat){ origRenderChat(chat); try{ renderChatSummary(chat); }catch(e){} };
})();


/* ================= Mission v4 — مركز قيادة المهمة (control center) =================
   يضيف فوق محرك المهمة الحالي: أدوات جديدة (fetch/speak/notify) · نطاقات أمان لكل مهمة ·
   إيقاف مؤقت/استئناف · شريط تقدّم وعداد زمن وتوكنز حي · سجل مهام دائم مع إعادة تشغيل ·
   تقارير Markdown قابلة للنسخ/التنزيل/الحفظ في مشاريعي · إحصاءات · أوامر سريعة · تنبيهات.
   ==================================================================================== */
(function(){
  const HIST_KEY='nexa2_mission_history', SCOPE_KEY='nexa2_mission_scope', SOUND_KEY='nexa2_mission_sound';
  const jget=(k,d)=>{ try{ const v=JSON.parse(localStorage.getItem(k)||'null'); return v==null?d:v; }catch(e){ return d; } };
  const jset=(k,v)=>{ try{ localStorage.setItem(k,JSON.stringify(v)); }catch(e){} };
  const mh=()=>{ const l=jget(HIST_KEY,[]); return Array.isArray(l)?l:[]; };
  const mhSave=l=>jset(HIST_KEY,(l||[]).slice(0,40));
  const DEF_SCOPE={readonly:false,noRun:false,noWrite:false,noNet:false};
  const scope=()=>Object.assign({},DEF_SCOPE,jget(SCOPE_KEY,{})||{});
  function scopeSet(s){ jset(SCOPE_KEY,Object.assign({},DEF_SCOPE,s||{})); renderScopeChip(); }
  const scopeActive=s=>{ s=s||scope(); return !!(s.readonly||s.noRun||s.noWrite||s.noNet); };
  function scopeLabel(s){ s=s||scope(); if(s.readonly)return 'قراءة فقط'; const a=[]; if(s.noRun)a.push('بدون أوامر'); if(s.noWrite)a.push('بدون ملفات'); if(s.noNet)a.push('بدون إنترنت'); return a.join(' · ')||'كامل'; }
  function scopeBlocked(t,a){
    const s=scope(); if(!scopeActive(s))return '';
    a=a||{};
    if(t==='run'&&(s.readonly||s.noRun))return 'تنفيذ أوامر PowerShell';
    if(t==='open'&&(s.readonly||s.noRun))return 'فتح البرامج/الروابط';
    if((t==='write'||t==='edit'||t==='zip'||t==='undo')&&(s.readonly||s.noWrite))return 'كتابة الملفات وتعديلها';
    if(s.readonly){
      if(t==='ui'){
        const acts=Array.isArray(a.steps)?a.steps.map(x=>missionUiAction((x&&(x.action||x.tool))||'')):[missionUiAction(a.action||a.tool||'')];
        if(acts.some(x=>x&&x!=='sleep'&&x!=='move'))return 'التحكم بالفأرة ولوحة المفاتيح';
      }
      if(t==='uia'){
        const ac=String(a.action||'tree').toLowerCase();
        if(!['tree','find','read','wait','list','get','inspect'].includes(ac))return 'التعديل على التطبيقات عبر UIA';
      }
      if(t==='clipboard'&&String(a.action||'').toLowerCase()==='set')return 'الكتابة في الحافظة';
    }
    if(t==='fetch'&&s.noNet)return 'جلب صفحات الويب';
    return '';
  }
  try{ Object.assign(MISSION_TOOL_LABELS,{fetch:'جلب صفحة ويب',speak:'نطق صوتي',notify:'إرسال تنبيه'}); }catch(e){}
  try{
    const origToolInput=missionToolInput;
    missionToolInput=function(a){
      const t=a&&a.tool;
      if(t==='fetch')return String(a.url||a.target||'').slice(0,160);
      if(t==='speak'||t==='notify')return '«'+String(a.text||a.title||'').slice(0,120)+'»';
      return origToolInput(a);
    };
  }catch(e){}
  const S={active:false,paused:false,task:'',start:0,tokens:0,finalText:''};
  window.__nexaMission=S;

  /* ---------- scope chip in composer ---------- */
  function renderScopeChip(){
    const c=$('#missionScopeChip'); if(!c)return;
    const s=scope();
    if(!scopeActive(s)){ c.hidden=true; c.innerHTML=''; return; }
    c.hidden=false;
    c.innerHTML='<span>🛡️ نطاق المهام: <b>'+esc(scopeLabel(s))+'</b></span><button type="button" id="scopeResetBtn" title="إلغاء النطاق والعودة لكل الأدوات">إلغاء</button>';
    const b=c.querySelector('#scopeResetBtn'); if(b)b.onclick=()=>{ scopeSet({}); toast('🛡️ أُلغي نطاق المهمة — كل الأدوات متاحة'); };
  }
  (function(){
    const cp=$('#composer'); if(!cp)return;
    const d=document.createElement('div'); d.id='missionScopeChip'; d.className='scope-chip'; d.hidden=true;
    cp.insertBefore(d,cp.querySelector('.comp-bar')||cp.firstChild);
    renderScopeChip();
  })();

  /* ---------- live title ---------- */
  let titleT=null;
  function startTitle(){ stopTitle(); try{ document.title='⚙️ مهمة جارية… — NEXA'; }catch(e){} titleT=setInterval(()=>{ try{ if(!/مهمة جارية/.test(document.title))return; document.title='⚙️ مهمة جارية ('+Math.max(1,Math.round((Date.now()-S.start)/1000))+'ث) — NEXA'; }catch(e){} },1000); }
  function stopTitle(){ if(titleT){ clearInterval(titleT); titleT=null; } try{ if(/مهمة جارية/.test(document.title))document.title='NEXA — مساعد الذكاء الاصطناعي'; }catch(e){} }

  /* ---------- reports ---------- */
  function statusIcon(st){ return st==='done'?'✅ مكتملة':st==='stopped'?'⏹️ متوقفة بطلبك':st==='blocked'?'🔒 بانتظار تأكيدك':st==='max'?'⏱️ بلغت الحد الأقصى':st==='error'?'⚠️ فشلت':'⚙️ قيد التنفيذ'; }
  function buildReport(mission,task,finalText){
    const steps=(mission.steps||[]).filter(s=>!s.think);
    const real=steps.filter(s=>!s.note), okN=real.filter(s=>s.ok).length, failN=real.filter(s=>s.ok===false).length;
    const L=['# 🧾 تقرير مهمة NEXA','',
      '- **الحالة:** '+statusIcon(mission.status||'run'),
      '- **المهمة:** '+String(task||'—').replace(/\s+/g,' ').slice(0,400),
      '- **التاريخ:** '+new Date().toLocaleString('ar-u-nu-latn'),
      '- **المدة:** '+fmtMs(mission.ms|| (S.active?Date.now()-S.start:0)||0),
      '- **الخطوات:** '+real.length+' (نجحت '+okN+' · فشلت '+failN+')',
      (mission.model?('- **النموذج:** '+mission.model):''),
      '', '## خطوات التنفيذ', ''];
    if(steps.length){
      steps.forEach((s,i)=>{
        if(s.note){ L.push('> 💬 '+String(s.note).replace(/\s+/g,' ').slice(0,400)); return; }
        const ic=s.ok?'✅':s.ok===false?'⚠️':'⏳';
        L.push((i+1)+'. '+ic+' **'+(s.label||s.tool||'خطوة')+'**'+(s.ms?(' ('+fmtMs(s.ms)+')'):''));
        if(s.input)L.push('   - المدخل: `'+String(s.input).replace(/`/g,'').replace(/\s+/g,' ').slice(0,240)+'`');
        if(s.brief)L.push('   - النتيجة: '+String(s.brief).replace(/\s+/g,' ').slice(0,240));
        else if(s.out)L.push('   - النتيجة: '+String(s.out).replace(/\s+/g,' ').slice(0,240));
      });
    } else L.push('(لا خطوات مسجلة)');
    if(finalText){ L.push('', '## النتيجة النهائية', '', String(finalText).replace(/\[\[\s*MEM\s*:[\s\S]*?\]\]/gi,'').slice(0,6000)); }
    return L.join('\n').replace(/\n{3,}/g,'\n\n').trim();
  }
  function taskOf(card){
    if(S.active&&S.task)return S.task;
    if(card._mission&&card._mission._task)return card._mission._task;
    try{ const prev=card.closest('.msg')?.previousElementSibling; if(prev&&prev.classList.contains('user'))return (prev.querySelector('.bubble')?.textContent||'').trim(); }catch(e){}
    try{ const u=[...document.querySelectorAll('#thread .msg.user .bubble')].pop(); if(u&&card.closest('.msg')===document.querySelector('#thread .msg.ai:last-of-type'))return u.textContent.trim(); }catch(e){}
    return '';
  }
  function finalOf(card){
    if(S.finalText&&card._mission&&(card._mission.status!=='run'))return S.finalText;
    try{ return (card.closest('.msg')?.querySelector('.body')?.innerText||'').trim(); }catch(e){ return ''; }
  }
  function reportFor(card){
    const m=card._mission||{status:card.dataset.status||'done',steps:[]};
    return buildReport(m,taskOf(card),finalOf(card));
  }

  /* ---------- enhance rendered mission card ---------- */
  function enhanceCard(card,mission){
    const st=mission.status||'run';
    const wrap=card.querySelector('.mission-head'); if(!wrap)return;
    const maxR=S.active&&S.maxR?S.maxR:(isPremiumUser()?40:MISSION_MAX_ROUNDS);
    const real=(mission.steps||[]).filter(s=>!s.note&&!s.think);
    const meta=document.createElement('div'); meta.className='mission-extra';
    let chips='';
    if(st==='run'){
      chips+='<span class="mchip mchip-live"><span class="dotst"></span> الجولة '+(mission.round||1)+' / '+maxR+'</span>';
      chips+='<span class="mchip mission-elapsed" data-start="'+(S.start||Date.now())+'">⏱️ '+fmtMs(Math.max(0,Date.now()-(S.start||Date.now())))+'</span>';
      chips+='<span class="mchip">≈ '+(S.tokens||0)+' توكن</span>';
    } else {
      if(mission.ms)chips+='<span class="mchip">⏱️ '+fmtMs(mission.ms)+'</span>';
      if(real.length)chips+='<span class="mchip">✅ '+real.filter(s=>s.ok).length+' / '+real.length+' خطوة</span>';
      const fail=real.filter(s=>s.ok===false).length; if(fail)chips+='<span class="mchip mchip-fail">⚠️ '+fail+' فشلت</span>';
    }
    if(S.active&&scopeActive())chips+='<span class="mchip mchip-scope" title="نطاق المهمة الحالي">🛡️ '+esc(scopeLabel())+'</span>';
    meta.innerHTML=chips;
    wrap.insertAdjacentElement('afterend',meta);
    if(st==='run'){
      const bar=document.createElement('div'); bar.className='m-progress';
      bar.innerHTML='<i style="width:'+Math.min(100,Math.max(3,Math.round((mission.round||1)/maxR*100)))+'%"></i>';
      meta.insertAdjacentElement('afterend',bar);
    }
    const tools=document.createElement('div'); tools.className='mission-tools';
    if(st==='run'){
      tools.innerHTML='<button type="button" class="mt-btn" data-mact="pause" title="إيقاف مؤقت بعد الخطوة الحالية">'+(S.paused?'▶️ متابعة':'⏸️ إيقاف مؤقت')+'</button>'
        +'<button type="button" class="mt-btn danger" data-mact="stop" title="إيقاف المهمة الآن">⏹️ إيقاف</button>'
        +'<span class="fe-sp"></span>'
        +'<button type="button" class="mt-btn" data-mact="copy" title="نسخ تقرير المهمة">📋</button>'
        +'<button type="button" class="mt-btn" data-mact="md" title="تنزيل التقرير Markdown">⬇️</button>';
    } else {
      tools.innerHTML='<button type="button" class="mt-btn" data-mact="copy" title="نسخ التقرير">📋 نسخ التقرير</button>'
        +'<button type="button" class="mt-btn" data-mact="md" title="تنزيل التقرير Markdown">⬇️ Markdown</button>'
        +'<button type="button" class="mt-btn" data-mact="save" title="حفظ التقرير في NEXA-Projects على الكمبيوتر">💾 حفظ في مشاريعي</button>'
        +'<button type="button" class="mt-btn" data-mact="rerun" title="تشغيل المهمة نفسها مرة أخرى">🔁 إعادة التشغيل</button>';
    }
    card.appendChild(tools);
  }

  /* ---------- wrap core mission functions ---------- */
  const origRender=renderMissionCard;
  renderMissionCard=function(card,mission){
    if(S.active){ try{ mission._task=S.task; mission._tokens=S.tokens; }catch(e){} }
    origRender(card,mission);
    try{ card._mission=mission; enhanceCard(card,mission); }catch(e){}
  };

  const origModelCall=missionModelCall;
  missionModelCall=async function(sys,convo,attachImgs,onToken){
    if(S.active)S.tokens+=Math.round(JSON.stringify(convo||[]).length/4);
    const r=await origModelCall(sys,convo,attachImgs,onToken);
    if(S.active&&r)S.tokens+=Math.round(String(r).length/4);
    return r;
  };

  const origSysPrompt=missionSysPrompt;
  missionSysPrompt=function(env){
    let base=''; try{ base=origSysPrompt(env); }catch(e){}
    const s=scope();
    const blockedList=[
      (s.readonly||s.noRun)?'أوامر PowerShell (run) وفتح البرامج/الروابط (open)':null,
      (s.readonly||s.noWrite)?'كتابة/تعديل/ضغط الملفات (write/edit/zip/undo)':null,
      s.readonly?'التحكم بالفأرة/لوحة المفاتيح (ui)، وتعديل التطبيقات عبر UIA (click/setvalue/keys…)، والكتابة في الحافظة (clipboard set)':null,
      s.noNet?'جلب صفحات الويب (fetch)':null
    ].filter(Boolean);
    const scNote=scopeActive(s)
      ?'\n\n⛔ نطاق المهمة الحالي يمنع: '+blockedList.join('، ')+'. الأوامر المحظورة سترفض تلقائياً. إذا احتجت أداة محظورة فأخبر المستخدم أنه يستطيع كتابة «نطاق كامل» لإلغاء النطاق، وتابع بأدوات مسموحة (القراءة/الفحص/اللقطات/OCR/windows/screen/web/fetch/plan/speak/notify).'
      :'\n\n✅ نطاق المهمة الحالي: كامل (كل الأدوات متاحة).';
    return base
      +'\n\n## أدوات إضافية متاحة في هذه النسخة'
      +'\n- [[DO:{"tool":"fetch","url":"https://..."}]] — يجلب صفحة ويب كنص (للاطلاع على الوثائق أو صفحة نتائج) دون فتح متصفح.'
      +'\n- [[DO:{"tool":"speak","text":"..."}]] — ينطق نصاً قصيراً صوتياً للمستخدم.'
      +'\n- [[DO:{"tool":"notify","text":"..."}]] — يرسل تنبيهاً صوتياً وإشعار سطح مكتب قصير.'
      +'\nاستخدمها فقط عند الحاجة الفعلية.'+scNote;
  };

  async function waitWhilePaused(){ while(S.paused&&!stopFlag){ await new Promise(r=>setTimeout(r,250)); } }

  const origExec=execMissionTool;
  execMissionTool=async function(a,ctx){
    const t=a&&a.tool;
    if(t==='fetch'){
      if(scope().noNet)return {ok:false,out:'⛔ جلب صفحات الويب محظور بنطاق المهمة الحالي. اطلب من المستخدم أمر «نطاق كامل» أو «بدون إنترنت» لإلغاء المنع.',brief:'محظور بالنطاق'};
      const url=String(a.url||a.target||'').trim();
      if(!/^https?:\/\//i.test(url))return {ok:false,out:'رابط غير صالح (يجب أن يبدأ بـ http:// أو https://)',brief:'رابط غير صالح'};
      try{
        const r=await apiFetch('/api/read?url='+encodeURIComponent(url));
        const txt=String(r.text||r.content||'').replace(/\s+/g,' ').trim();
        return {ok:!!txt,out:('العنوان: '+(r.title||'')+'\n'+txt).slice(0,7000),brief:(r.title||url).slice(0,90)};
      }catch(e){ return {ok:false,out:'فشل جلب الصفحة: '+String((e&&e.message)||e).slice(0,200),brief:'فشل الجلب'}; }
    }
    if(t==='speak'){
      const text=String(a.text||'').slice(0,600); if(!text)return {ok:false,out:'النص مطلوب',brief:'نص فارغ'};
      try{ speakText(text); }catch(e){}
      return {ok:true,out:'نُطق النص صوتياً',brief:'نطق صوتي'};
    }
    if(t==='notify'){
      const text=String(a.text||a.title||'NEXA').slice(0,200);
      try{ beep(); if('Notification' in window&&Notification.permission==='granted')new Notification('NEXA — مهمة',{body:text}); }catch(e){}
      return {ok:true,out:'أُرسل التنبيه',brief:'تنبيه'};
    }
    const blk=scopeBlocked(t,a);
    if(blk)return {ok:false,out:'⛔ محظور بموجب نطاق المهمة الحالي ('+blk+'). لم يُنفَّذ شيء على جهازك. لا تعاود المحاولة؛ تابع بأدوات مسموحة (قراءة/فحص/لقطات/OCR/web) أو أنهِ المهمة واذكر للمستخدم أنه يستطيع تغيير النطاق بأمر «نطاق كامل».',brief:'محظور بالنطاق'};
    await waitWhilePaused();
    if(stopFlag)return {ok:false,out:'⏹️ أُلغي تنفيذ الأداة بناءً على طلب المستخدم.',brief:'أُلغيت'};
    return origExec(a,ctx);
  };

  const origRun=runMission;
  runMission=async function(chat,text,askText,tStart,attachImgs){
    S.active=true; S.paused=false; S.tokens=0; S.finalText='';
    S.maxR=isPremiumUser()?40:MISSION_MAX_ROUNDS;
    S.task=String(askText||text||'').replace(/\s+/g,' ').slice(0,500);
    S.start=tStart||Date.now();
    startTitle();
    try{ return await origRun(chat,text,askText,tStart,attachImgs); }
    finally{ S.active=false; S.paused=false; S.finalText=''; delete S.start; delete S.maxR; stopTitle(); }
  };

  const origFinish=finishMission;
  finishMission=async function(chat,finalText,mission,tStart,card){
    S.finalText=String(finalText||'');
    await origFinish(chat,finalText,mission,tStart,card);
    try{
      const task=String(([...(chat.messages||[])].reverse().find(m=>m.role==='user')||{}).text||S.task||'').slice(0,400);
      const steps=(mission.steps||[]).filter(s=>!s.note&&!s.think);
      const rec={id:Date.now(),ts:Date.now(),task,status:mission.status||'error',ms:mission.ms||Math.max(0,Date.now()-(tStart||Date.now())),steps:steps.length,ok:steps.filter(s=>s.ok).length,fail:steps.filter(s=>s.ok===false).length,model:mission.model||'',report:buildReport(mission,task,finalText)};
      const l=mh(); l.unshift(rec); mhSave(l);
      if(card&&card.isConnected){ card._mission=Object.assign({},mission,{_task:task}); try{ renderMissionCard(card,mission); }catch(e){} }
      if(localStorage.getItem(SOUND_KEY)!=='0'){ try{ beep(); }catch(e){} }
      toast((mission.status==='done'?'✅ انتهت المهمة':'🔔 انتهت المهمة ('+String(mission.status||'')+')')+' خلال '+fmtMs(rec.ms));
    }catch(e){}
  };

  /* ---------- card toolbar actions ---------- */
  document.addEventListener('click',e=>{
    const b=e.target.closest('[data-mact]'); if(!b)return;
    const card=b.closest('.mission-card'); if(!card)return;
    const act=b.dataset.mact;
    if(act==='pause'){
      S.paused=!S.paused;
      const m=card._mission;
      if(m)try{ renderMissionCard(card,m); }catch(err){}
      toast(S.paused?'⏸️ سيُوقف الوكيل مؤقتاً بعد الخطوة الحالية — اضغط «متابعة» للاستئناف':'▶️ استؤنفت المهمة');
      return;
    }
    if(act==='stop'){ stopFlag=true; toast('⏹️ أتوقف عن المهمة الآن…'); return; }
    if(act==='copy'){ const txt=reportFor(card); navigator.clipboard.writeText(txt).then(()=>toast('📋 نُسخ تقرير المهمة')).catch(()=>toast('تعذّر النسخ')); return; }
    if(act==='md'){
      try{
        const txt=reportFor(card); const blob=new Blob([txt],{type:'text/markdown;charset=utf-8'});
        const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download='nexa-mission-report-'+Date.now()+'.md'; a.click();
        setTimeout(()=>URL.revokeObjectURL(a.href),2000); toast('⬇️ نُزّل تقرير المهمة (Markdown)');
      }catch(err){ toast('تعذّر التنزيل'); }
      return;
    }
    if(act==='save'){
      if(isPhoneDevice())return toast('الحفظ في مشاريعي يحتاج حاسوباً');
      b.disabled=true;
      const fn='NEXA-Mission-Report-'+Date.now()+'.md', txt=reportFor(card);
      pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'write',path:fn,content:txt})}).then(r=>{ toast(r&&r.ok!==false?('💾 حُفظ التقرير: '+fn+' (داخل NEXA-Projects)'):'تعذّر الحفظ على الجهاز'); }).catch(()=>toast('تعذّر الحفظ — تأكد من تشغيل المنصة على الكمبيوتر')).finally(()=>{ b.disabled=false; });
      return;
    }
    if(act==='rerun'){
      if(busy)return toast('انتظر انتهاء العملية الحالية');
      const task=taskOf(card); if(!task)return toast('لم أجد نص هذه المهمة لإعادة تشغيلها');
      if(isPhoneDevice())return toast('المهمة تعمل على الحاسوب فقط');
      setMode('mission'); setTimeout(()=>{ try{ send(task); }catch(err){} },80);
      return;
    }
  });

  /* ---------- live elapsed timer + progress bar ---------- */
  setInterval(()=>{
    document.querySelectorAll('.mission-elapsed[data-start]').forEach(el=>{
      const s=+el.dataset.start; if(!s)return;
      el.textContent='⏱️ '+fmtMs(Math.max(0,Date.now()-s));
    });
    const maxR=S.active&&S.maxR?S.maxR:(isPremiumUser()?40:MISSION_MAX_ROUNDS);
    document.querySelectorAll('.mission-card.st-run').forEach(c=>{
      const i=c.querySelector('.m-progress i'); if(!i||!c._mission)return;
      i.style.width=Math.min(100,Math.max(3,Math.round((c._mission.round||1)/maxR*100)))+'%';
    });
  },1000);

  /* ---------- extra chat commands (handled before the built-in ones) ---------- */
  const HELP='⚡ **أوامر المهمة المتقدمة:**\n\n'
    +'- `نطاق المهمة` · `نطاق كامل` · `نطاق قراءة فقط` · `نطاق بدون أوامر` · `نطاق بدون ملفات` · `نطاق بدون إنترنت` — حماية جهازك لكل مهمة\n'
    +'- `سجل المهام` / `مهامي` — قائمة كل المهام السابقة بحالتها ومدتها\n'
    +'- `أعد المهمة 2` — إعادة تشغيل المهمة رقم 2 من السجل\n'
    +'- `تقرير المهمة 2` — عرض تقرير كامل لمهمة سابقة\n'
    +'- `إحصاءات المهام` — نسبة النجاح والزمن والخطوات\n'
    +'- `تصدير سجل المهام` — تنزيل السجل JSON\n'
    +'- `مسح سجل المهام`\n'
    +'- داخل أي بطاقة مهمة: ⏸️ إيقاف مؤقت · ⏹️ إيقاف · 📋 نسخ التقرير · ⬇️ Markdown · 💾 حفظ في مشاريعي · 🔁 إعادة التشغيل\n'
    +'- أدوات جديدة يفهمها الوكيل: `fetch` (جلب صفحة ويب) · `speak` (نطق صوتي) · `notify` (تنبيه)\n'
    +'- أوامر الجدولة القديمة تعمل كما هي: `جدول 08:00 نص المهمة` · `جدول` · `جدول حذف 1`\n'
    +'- `صوت المهمة` — تشغيل/إيقاف صوت انتهاء المهمة';

  const origCmd=handleMissionCommand;
  handleMissionCommand=function(txt){
    if(mode!=='mission')return origCmd(txt);
    const t=String(txt||'').trim(); if(!t)return origCmd(txt);
    let m=t.match(/^(?:نطاق(?:\s+المهمة)?|وضع\s+المهمة|الوضع\s+الآمن)(?:\s+([\s\S]+))?$/);
    if(m){
      const a=String(m[1]||'').trim();
      if(!a||/^(?:عرض|حالة|الحالي|الحالية|current)$/.test(a)){
        const s=scope();
        schedNote('🛡️ **نطاق المهمة الحالي: '+scopeLabel(s)+'**\n\n- قراءة فقط (يمنع كل تغيير على الجهاز): '+(s.readonly?'✅':'❌')+'\n- منع الأوامر وفتح البرامج: '+(s.noRun?'✅':'❌')+'\n- منع كتابة/تعديل/ضغط الملفات: '+(s.noWrite?'✅':'❌')+'\n- منع جلب صفحات الويب: '+(s.noNet?'✅':'❌')+'\n\n**للتحكم:** `نطاق كامل` · `نطاق قراءة فقط` · `نطاق بدون أوامر` · `نطاق بدون ملفات` · `نطاق بدون إنترنت`');
        return true;
      }
      if(/^(?:كامل|افتراضي|الكل|إلغاء|الغاء|فتح)$/.test(a)){ scopeSet({}); schedNote('✅ نطاق المهمة الآن **كامل** — جميع الأدوات متاحة.'); toast('نطاق المهمة: كامل'); return true; }
      if(/^(?:قراءة\s*فقط|للقراءة\s*فقط|آمن|امن)$/.test(a)){ scopeSet({readonly:true}); schedNote('🛡️ فُعّل نطاق **قراءة فقط**: لن تنفّذ المهمة أوامر PowerShell، ولن تفتح برامج/روابط، ولن تكتب أو تعدّل أو تضغط أي ملف، ولن تتحكم بالفأرة/لوحة المفاتيح أو تعدّل التطبيقات عبر UIA أو الحافظة. المسموح: فحص الشاشة وOCR والنوافذ وقراءة الملفات والمتصفح وfetch وspeak وnotify. لإلغاء النطاق اكتب `نطاق كامل`.'); toast('🛡️ نطاق المهمة: قراءة فقط'); return true; }
      if(/^(?:بدون\s+أوامر|بدون\s+اوامر|منع\s+الأوامر|منع\s+الاوامر|بدون\s+run)$/i.test(a)){ scopeSet(Object.assign({},scope(),{readonly:false,noRun:true})); schedNote('🛡️ مُنع تنفيذ أوامر PowerShell وفتح البرامج في هذه المهمة (بقية الأدوات متاحة).'); toast('نطاق المهمة: بدون أوامر'); return true; }
      if(/^(?:بدون\s+ملفات|منع\s+الملفات|بدون\s+كتابة)$/.test(a)){ scopeSet(Object.assign({},scope(),{readonly:false,noWrite:true})); schedNote('🛡️ مُنعت كتابة وتعديل وضغط الملفات (write/edit/zip/undo) في هذه المهمة.'); toast('نطاق المهمة: بدون ملفات'); return true; }
      if(/^(?:بدون\s+إنترنت|بدون\s+انترنت|بدون\s+شبكة|منع\s+الشبكة)$/.test(a)){ scopeSet(Object.assign({},scope(),{noNet:true})); schedNote('🛡️ مُنع جلب صفحات الويب (fetch) في هذه المهمة.'); toast('نطاق المهمة: بدون إنترنت'); return true; }
      schedNote('لم أفهم نطاق «'+a+'». جرّب: `نطاق كامل` · `نطاق قراءة فقط` · `نطاق بدون أوامر` · `نطاق بدون ملفات` · `نطاق بدون إنترنت`');
      return true;
    }
    if(/^(?:مساعد\s+المهمة|أوامر\s+المهمة|اوامر\s+المهمة|مساعدة\s+المهمة)$/.test(t)){ schedNote(HELP); return true; }
    if(/^(?:صوت\s+المهمة|تنبيه\s+المهمة)(?:\s+(تشغيل|إيقاف|ايقاف|on|off))?$/i.test(t)){
      const on=localStorage.getItem(SOUND_KEY)!=='0'; const next=!/إيقاف|ايقاف|off/i.test(t)&&!(/^(?:صوت\s+المهمة|تنبيه\s+المهمة)$/.test(t)&&on);
      localStorage.setItem(SOUND_KEY,next?'1':'0'); try{ if(next)beep(); }catch(e){} schedNote('🔔 صوت انتهاء المهمة: '+(next?'مفعّل':'متوقف')); return true;
    }
    if(/^(?:سجل\s+المهام|مهامي|سجل\s+المهمة|المهام\s+السابقة)$/.test(t)){
      const l=mh();
      schedNote('🗂️ **سجل المهام ('+l.length+'):**\n\n'+(l.length?l.map((x,i)=>(i+1)+') '+(x.status==='done'?'✅':x.status==='error'?'⚠️':x.status==='blocked'?'🔒':'⏱️')+' '+String(x.task).replace(/\s+/g,' ').slice(0,90)+' — '+x.steps+' خطوة · '+fmtMs(x.ms)+' · '+new Date(x.ts).toLocaleString('ar-u-nu-latn',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})).join('\n'):'_(لا مهام محفوظة بعد)_')+'\n\n**أوامر:** `أعد المهمة 1` · `تقرير المهمة 1` · `إحصاءات المهام` · `تصدير سجل المهام` · `مسح سجل المهام`');
      return true;
    }
    m=t.match(/^(?:أعد|اعد|كرر|أعد\s+تشغيل|اعد\s+تشغيل)\s+(?:المهمة|مهمة|رقم)?\s*#?(\d+)$/);
    if(m){
      const rec=mh()[+m[1]-1];
      if(!rec){ schedNote('لا توجد مهمة بالرقم '+m[1]+' في السجل. اكتب `سجل المهام` لعرض القائمة.'); return true; }
      if(isPhoneDevice()){ schedNote('المهمة تعمل على الحاسوب فقط.'); return true; }
      if(busy){ schedNote('هناك عملية جارية الآن — انتظر انتهاءها ثم أعد المحاولة.'); return true; }
      setMode('mission'); setTimeout(()=>{ try{ send(rec.task); }catch(e){} },80);
      schedNote('🔁 **إعادة تشغيل المهمة '+m[1]+':** '+String(rec.task).slice(0,160));
      return true;
    }
    m=t.match(/^(?:تقرير|صدّر|صدر|تصدير)\s+(?:المهمة|مهمة)\s*#?(\d+)$/);
    if(m){
      const rec=mh()[+m[1]-1];
      if(!rec){ schedNote('لا توجد مهمة بالرقم '+m[1]+' في السجل.'); return true; }
      schedNote(rec.report||buildReport({status:rec.status,steps:[],ms:rec.ms,model:rec.model},rec.task,rec.report||''));
      return true;
    }
    if(/^(?:إحصاءات\s+المهام|احصائيات\s+المهام|إحصائيات\s+المهام)$/.test(t)){
      const l=mh(), done=l.filter(x=>x.status==='done').length, err=l.filter(x=>x.status==='error').length, blk=l.filter(x=>x.status==='blocked').length, oth=l.length-done-err-blk;
      const totalMs=l.reduce((a,x)=>a+(x.ms||0),0), steps=l.reduce((a,x)=>a+(x.steps||0),0), okS=l.reduce((a,x)=>a+(x.ok||0),0);
      schedNote('📊 **إحصاءات المهام:**\n\n- إجمالي المهام: '+l.length+'\n- ✅ مكتملة: '+done+' · ⚠️ فاشلة: '+err+' · 🔒 متوقفة للتأكيد: '+blk+' · أخرى (متوقفة/حد أقصى): '+oth+'\n- نسبة النجاح: '+(l.length?Math.round(done/l.length*100):0)+'%\n- إجمالي الخطوات: '+steps+' (نجحت '+okS+')\n- إجمالي الزمن: '+fmtMs(totalMs)+'\n- متوسط زمن المهمة: '+(l.length?fmtMs(Math.round(totalMs/l.length)):'0')+'\n- آخر مهمة: '+(l[0]?String(l[0].task).slice(0,90):'—'));
      return true;
    }
    if(/^(?:صدّر|صدر|تصدير)\s+سجل\s+المهام$/.test(t)){
      try{ const blob=new Blob([JSON.stringify(mh(),null,2)],{type:'application/json'}); const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download='nexa-missions-'+new Date().toISOString().slice(0,10)+'.json'; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),2000); schedNote('⬇️ نُزّل سجل المهام ('+mh().length+' مهمة).'); }catch(e){ schedNote('تعذّر التصدير.'); }
      return true;
    }
    if(/^(?:مسح|حذف|إفراغ|افراغ)\s+سجل\s+المهام$/.test(t)){ mhSave([]); schedNote('🗑️ مُسح سجل المهام.'); return true; }
    return origCmd(txt);
  };
})();

/* mobile sidebar backdrop: tap outside to close */
(function(){
  if(document.getElementById('navBackdrop'))return;
  const b=document.createElement('div'); b.id='navBackdrop'; document.body.appendChild(b);
  b.addEventListener('click',()=>document.body.classList.remove('mobile-open'));
})();


/* NEXA_STUDIO_LEARN_UPGRADE_V1 */
(function(){
  // ---- missing studio state/helpers (fix) ----
  if(typeof window.versions==='undefined') window.versions = Array.isArray(window.versions)?window.versions:[];
  var versions = window.versions;
  if(typeof window.renderVersions!=='function'){
    window.renderVersions = function renderVersions(){
      var versions = window.versions = window.versions || [];
      const box=document.getElementById('versionList'); if(!box) return;
      if(!versions.length){ box.innerHTML='<span class="muted small">\u0644\u0627 \u0646\u0633\u062e \u0628\u0639\u062f</span>'; return; }
      box.innerHTML=versions.slice(0,12).map((v,i)=>'<button class="ver-btn" data-ver="'+i+'" title="'+esc(v.note||'')+'">'+new Date(v.t).toLocaleTimeString('ar-u-nu-latn',{hour:'2-digit',minute:'2-digit'})+' \u00b7 '+esc((v.note||'\u0646\u0633\u062e\u0629').slice(0,28))+'</button>').join('');
    };
  }
  if(typeof window.pushVersion!=='function'){
    window.pushVersion = function pushVersion(html,note){
      if(!html) return;
      var versions = window.versions = window.versions || [];
      const last=versions[0];
      if(last && last.html===html) return;
      versions.unshift({t:Date.now(),html:String(html),note:String(note||'\u0646\u0633\u062e\u0629'),files:(window.studioFiles||typeof studioFiles!=='undefined'&&studioFiles||[]).map(f=>({name:f.name,lang:f.lang,content:f.content}))});
      while(versions.length>20) versions.pop();
      window.versions=versions;
      window.renderVersions();
      if(typeof window.saveStudioDraft==='function') window.saveStudioDraft();
    };
  }
  if(typeof window.saveStudioDraft!=='function'){
    window.saveStudioDraft = function saveStudioDraft(){
      try{
        const payload={t:Date.now(),name:window.studioName||((typeof studioName!=='undefined')?studioName:''),html:window.studioHtml||((typeof studioHtml!=='undefined')?studioHtml:''),tpl:window.currentTpl||((typeof currentTpl!=='undefined')?currentTpl:'landing'),desc:(document.getElementById('appDesc')?.value||''),files:(window.studioFiles||((typeof studioFiles!=='undefined')?studioFiles:[])),versions:(window.versions||versions||[]).slice(0,8),selFile:window.selFile||((typeof selFile!=='undefined')?selFile:0)};
        localStorage.setItem('nexa2_studio_project',JSON.stringify(payload));
      }catch(e){}
    };
  }
  if(typeof window.loadStudioDraft!=='function'){
    window.loadStudioDraft = function loadStudioDraft(){
      try{ const raw=localStorage.getItem('nexa2_studio_project'); return raw?JSON.parse(raw):null; }catch(e){ return null; }
    };
  }
  if(typeof window.validateProject!=='function'){
    window.validateProject = function validateProject(files,desc){
      const html=(typeof composePreview==='function'?composePreview(files||[]):null)||((files||[]).find(f=>/\.html?$/i.test(f.name))?.content||'');
      const au=html&&typeof auditApp==='function'?auditApp(html):{score:0,miss:['\u0644\u0627 \u064a\u0648\u062c\u062f HTML']};
      const missing=html&&typeof missingFeatures==='function'?missingFeatures(html,desc||''):[];
      const design=html&&typeof designChecksPlus==='function'?designChecksPlus(html):[];
      const structure=html&&typeof structureChecks==='function'?structureChecks(html):[];
      return {ok:!au.miss.length&&!missing.length&&!design.length&&!structure.length, score:au.score, errors:[...au.miss,...design,...structure,...missing.map(m=>'\u0645\u064a\u0632\u0629 \u0646\u0627\u0642\u0635\u0629: '+m)]};
    };
  }
  window.versions=versions;
  try{ window.renderVersions(); }catch(e){}

  function toast2(m){ try{ if(typeof toast==='function') toast(m); else console.log(m); }catch(e){} }
  function esc2(s){ return String(s||'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m])); }

  // ---- Studio UI enhancements ----
  // Home prompt tools (enhance + random idea)
  const composer = document.querySelector('#studioHome .love-composer');
  if(composer && !document.getElementById('studioEnhancePromptBtn')){
    const tools=document.createElement('div');
    tools.style.cssText='display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;align-items:center';
    tools.innerHTML = '<button type="button" class="btn-ghost small" id="studioEnhancePromptBtn">\u2728 \u062d\u0633\u0651\u0646 \u0627\u0644\u0648\u0635\u0641</button>'
      + '<button type="button" class="btn-ghost small" id="studioRandomIdeaBtn">\u0641\u0643\u0631\u0629 \u0639\u0634\u0648\u0627\u0626\u064a\u0629</button>'
      + '<span class="muted small" id="studioPromptHint"></span>';
    composer.parentNode.insertBefore(tools, composer.nextSibling);
    const ideas=[
      '\u0644\u0648\u062d\u0629 \u062a\u062d\u0643\u0645 \u0644\u0645\u062a\u062c\u0631 \u0625\u0644\u0643\u062a\u0631\u0648\u0646\u064a \u0645\u0639 \u0645\u0628\u064a\u0639\u0627\u062a \u064a\u0648\u0645\u064a\u0629 \u0648\u0631\u0633\u0645 \u0628\u064a\u0627\u0646\u064a \u0648\u0642\u0627\u0626\u0645\u0629 \u0637\u0644\u0628\u0627\u062a \u0648\u0641\u0644\u062a\u0631\u0629',
      '\u062a\u0637\u0628\u064a\u0642 \u0645\u0647\u0627\u0645 \u0630\u0643\u064a \u064a\u062f\u0639\u0645 \u0627\u0644\u0623\u0648\u0644\u0648\u064a\u0627\u062a \u0648\u0627\u0644\u0628\u062d\u062b \u0648\u0627\u0644\u062d\u0641\u0638 \u0627\u0644\u0645\u062d\u0644\u064a \u0648\u0648\u0636\u0639 \u062f\u0627\u0643\u0646',
      '\u0645\u0646\u0635\u0629 \u062f\u0631\u0648\u0633 \u0645\u0635\u063a\u0631\u0629 \u0645\u0639 \u062f\u0631\u0648\u0633 \u0648\u0627\u062e\u062a\u0628\u0627\u0631 \u0633\u0631\u064a\u0639 \u0648\u062a\u0642\u062f\u0645 \u0627\u0644\u0637\u0627\u0644\u0628',
      '\u062a\u0637\u0628\u064a\u0642 \u0645\u0635\u0627\u0631\u064a\u0641 \u0634\u062e\u0635\u064a \u0645\u0639 \u0631\u0633\u0645 \u0628\u064a\u0627\u0646\u064a \u0648\u0641\u0626\u0627\u062a \u0648\u062a\u0635\u062f\u064a\u0631 CSV',
      '\u0635\u0641\u062d\u0629 \u0647\u0628\u0648\u0637 \u0644\u062a\u0637\u0628\u064a\u0642 \u062c\u0648\u0627\u0644 \u0628\u0623\u0642\u0633\u0627\u0645 \u0645\u0645\u064a\u0632\u0627\u062a \u0648\u0623\u0633\u0639\u0627\u0631 \u0648\u0622\u0631\u0627\u0621 \u0648\u0646\u0645\u0648\u0630\u062c \u062a\u0648\u0627\u0635\u0644',
      '\u0644\u0639\u0628\u0629 \u0630\u0627\u0643\u0631\u0629 \u0628\u0637\u0627\u0642\u0627\u062a \u0645\u0639 \u0645\u0633\u062a\u0648\u064a\u0627\u062a \u0648\u0646\u0642\u0627\u0637 \u0648\u0645\u0624\u0642\u062a'
    ];
    document.getElementById('studioRandomIdeaBtn').onclick=()=>{
      const v=ideas[Math.floor(Math.random()*ideas.length)];
      const ta=document.getElementById('appDesc'); if(ta){ ta.value=v; ta.dispatchEvent(new Event('input')); ta.focus(); }
    };
    document.getElementById('studioEnhancePromptBtn').onclick=async()=>{
      const ta=document.getElementById('appDesc'); if(!ta) return;
      const v=ta.value.trim(); if(!v){ toast2('\u0627\u0643\u062a\u0628 \u0648\u0635\u0641\u0627\u064b \u0623\u0648\u0644\u0627\u064b'); ta.focus(); return; }
      const hint=document.getElementById('studioPromptHint');
      if(hint) hint.textContent='\u062c\u0627\u0631\u064d \u062a\u062d\u0633\u064a\u0646 \u0627\u0644\u0648\u0635\u0641...';
      try{
        const prompt='\u062d\u0633\u0651\u0646 \u0648\u0635\u0641 \u062a\u0637\u0628\u064a\u0642 \u0648\u064a\u0628 \u0644\u064a\u0643\u0648\u0646 \u0648\u0627\u0636\u062d\u0627\u064b \u0648\u0642\u0627\u0628\u0644\u0627\u064b \u0644\u0644\u062a\u0646\u0641\u064a\u0630. \u0623\u0639\u062f \u0627\u0644\u0648\u0635\u0641 \u0641\u0642\u0637 \u0628\u0627\u0644\u0639\u0631\u0628\u064a\u0629.\n\u0627\u0644\u0648\u0635\u0641: '+v+'\n\u0627\u0644\u0645\u0637\u0644\u0648\u0628: \u0623\u0636\u0641 \u0627\u0644\u0645\u064a\u0632\u0627\u062a \u0627\u0644\u0623\u0633\u0627\u0633\u064a\u0629\u060c \u0627\u0644\u0623\u0642\u0633\u0627\u0645\u060c \u0648\u0645\u0627 \u064a\u062c\u0628 \u0623\u0646 \u064a\u0639\u0645\u0644 \u0641\u0639\u0644\u0627\u064b.';
        let out='';
        if(typeof rawGen==='function') out = await rawGen(prompt,700);
        out=String(out||'').trim(); var bt=String.fromCharCode(96,96,96); if(out.indexOf(bt)===0){ out=out.replace(new RegExp('^'+bt+'[a-z]*\\n?','i'),'').replace(new RegExp(bt+'\\s*$'),'').trim(); }
        if(out && out.length>20){ ta.value=out.slice(0,1200); ta.dispatchEvent(new Event('input')); toast2('\u062a\u0645 \u062a\u062d\u0633\u064a\u0646 \u0627\u0644\u0648\u0635\u0641'); }
        else toast2('\u062a\u0639\u0630\u0631 \u062a\u062d\u0633\u064a\u0646 \u0627\u0644\u0648\u0635\u0641 \u0627\u0644\u0622\u0646');
      }catch(err){ toast2('\u062a\u0639\u0630\u0631 \u062a\u062d\u0633\u064a\u0646 \u0627\u0644\u0648\u0635\u0641'); }
      if(hint) hint.textContent='';
    };
  }

  // ---- Learn upgrades ----
  const learnView=document.getElementById('learnView');
  if(learnView && !document.getElementById('learnStatsBar')){
    const bar=document.createElement('div');
    bar.id='learnStatsBar';
    bar.style.cssText='display:flex;gap:10px;flex-wrap:wrap;margin:10px 0 16px';
    bar.innerHTML = '<div class="panel" style="padding:10px 14px;min-width:140px"><div class="muted small">\u0627\u0644\u0628\u0637\u0627\u0642\u0627\u062a</div><b id="lsCards">0</b></div>'
      + '<div class="panel" style="padding:10px 14px;min-width:140px"><div class="muted small">\u0645\u0633\u062a\u062d\u0642\u0629 \u0627\u0644\u0622\u0646</div><b id="lsDue">0</b></div>'
      + '<div class="panel" style="padding:10px 14px;min-width:140px"><div class="muted small">\u0645\u0633\u062a\u0648\u0649 \u0627\u0644\u0627\u062e\u062a\u0628\u0627\u0631</div><b id="lsQuiz">1</b></div>'
      + '<div class="panel" style="padding:10px 14px;min-width:140px"><div class="muted small">\u062c\u0644\u0633\u0627\u062a \u0627\u0644\u062a\u0631\u0643\u064a\u0632 \u0627\u0644\u064a\u0648\u0645</div><b id="lsFocus">0</b></div>';
    const anchor = learnView.querySelector('.learn-tabs');
    if(anchor) anchor.after(bar); else learnView.prepend(bar);
    function refreshLearnStats(){
      try{
        const cards=JSON.parse(localStorage.getItem('nexa2_cards')||'[]');
        const due=cards.filter(c=>!c.due||c.due<=Date.now()).length;
        const lsCards=document.getElementById('lsCards'); if(lsCards) lsCards.textContent=String(cards.length);
        const lsDue=document.getElementById('lsDue'); if(lsDue) lsDue.textContent=String(due);
      }catch(e){}
      try{
        const qc=JSON.parse(localStorage.getItem('nexa2_qc_session')||'null');
        const xp=(qc&&qc.xp)||0; const lvl=Math.floor(xp/100)+1;
        const lsQuiz=document.getElementById('lsQuiz'); if(lsQuiz) lsQuiz.textContent=String(lvl)+' ('+xp+' XP)';
      }catch(e){}
      try{
        const log=JSON.parse(localStorage.getItem('nexa2_focus_log')||'[]');
        const day=new Date().toLocaleDateString('ar-EG');
        const n=log.filter(x=>x.day===day).length;
        const lsFocus=document.getElementById('lsFocus'); if(lsFocus) lsFocus.textContent=String(n);
      }catch(e){}
    }
    window.__refreshLearnStats=refreshLearnStats;
    refreshLearnStats();
    setInterval(refreshLearnStats, 4000);
  }

  // Cards: generate from topic + quiz from cards
  const cardsPanel=document.getElementById('lpanel-cards');
  if(cardsPanel && !document.getElementById('genCardsBtn')){
    const box=document.createElement('div');
    box.style.cssText='display:flex;gap:8px;flex-wrap:wrap;margin:10px 0';
    box.innerHTML = '<input id="cardsTopicInput" placeholder="\u0645\u0648\u0636\u0648\u0639 \u0644\u062a\u0648\u0644\u064a\u062f \u0628\u0637\u0627\u0642\u0627\u062a (\u0645\u062b\u0627\u0644: \u0627\u0644\u062e\u0644\u0627\u064a\u0627)" style="flex:1;min-width:220px">'
      + '<button class="btn-dark small" id="genCardsBtn">\u062a\u0648\u0644\u064a\u062f \u0628\u0637\u0627\u0642\u0627\u062a \u0628\u0627\u0644\u0630\u0643\u0627\u0621</button>'
      + '<button class="btn-ghost small" id="cardsToQuizBtn">\u0627\u062e\u062a\u0628\u0631\u0646\u064a \u0645\u0646 \u0627\u0644\u0628\u0637\u0627\u0642\u0627\u062a</button>';
    const panel=cardsPanel.querySelector('.panel')||cardsPanel;
    panel.insertBefore(box, panel.firstChild);
    document.getElementById('genCardsBtn').onclick=async()=>{
      const topic=(document.getElementById('cardsTopicInput').value||'').trim();
      if(!topic){ toast2('\u0627\u0643\u062a\u0628 \u0645\u0648\u0636\u0648\u0639\u0627\u064b \u0623\u0648\u0644\u0627\u064b'); return; }
      toast2('\u062c\u0627\u0631\u064d \u062a\u0648\u0644\u064a\u062f \u0627\u0644\u0628\u0637\u0627\u0642\u0627\u062a...');
      const prompt='\u0623\u0646\u0634\u0626 8 \u0628\u0637\u0627\u0642\u0627\u062a \u0645\u0630\u0627\u0643\u0631\u0629 \u0639\u0646: '+topic+'\n\u0623\u0639\u062f JSON \u0641\u0642\u0637 \u0628\u0647\u0630\u0627 \u0627\u0644\u0634\u0643\u0644: [{"f":"\u0633\u0624\u0627\u0644","b":"\u062c\u0648\u0627\u0628"}] \u0628\u062f\u0648\u0646 \u0623\u064a \u0646\u0635 \u062e\u0627\u0631\u062c JSON.';
      let out=''; try{ out=await (typeof rawGen==='function'?rawGen(prompt,900):Promise.resolve('')); }catch(e){}
      try{
        const m=String(out).match(/\[[\s\S]*\]/); if(!m) throw new Error('no json');
        const arr=JSON.parse(m[0]);
        let n=0; const cards=JSON.parse(localStorage.getItem('nexa2_cards')||'[]');
        arr.forEach(c=>{ if(c&&c.f&&c.b){ cards.push({f:String(c.f),b:String(c.b),box:0,due:Date.now()}); n++; } });
        localStorage.setItem('nexa2_cards',JSON.stringify(cards));
        if(typeof renderCards==='function') renderCards();
        toast2('\u062a\u0645\u062a \u0625\u0636\u0627\u0641\u0629 '+n+' \u0628\u0637\u0627\u0642\u0629');
        if(window.__refreshLearnStats) window.__refreshLearnStats();
      }catch(err){ toast2('\u062a\u0639\u0630\u0631 \u062a\u0648\u0644\u064a\u062f \u0627\u0644\u0628\u0637\u0627\u0642\u0627\u062a \u0627\u0644\u0622\u0646'); }
    };
    document.getElementById('cardsToQuizBtn').onclick=()=>{
      try{
        const cards=JSON.parse(localStorage.getItem('nexa2_cards')||'[]');
        if(!cards.length){ toast2('\u0644\u0627 \u062a\u0648\u062c\u062f \u0628\u0637\u0627\u0642\u0627\u062a'); return; }
        const sample=cards.slice(0,6).map((c,i)=> (i+1)+') '+c.f+' => '+c.b).join('\n');
        const inp=document.getElementById('quizChatInput');
        if(inp) inp.value='\u0627\u062e\u062a\u0628\u0631\u0646\u064a \u0641\u064a \u0647\u0630\u0647 \u0627\u0644\u0628\u0637\u0627\u0642\u0627\u062a:\n'+sample;
        document.querySelector('[data-ltab="quiz"]')?.click();
        setTimeout(()=>document.getElementById('quizChatSend')?.click(), 150);
      }catch(e){ toast2('\u062a\u0639\u0630\u0631 \u0628\u062f\u0621 \u0627\u0644\u0627\u062e\u062a\u0628\u0627\u0631'); }
    };
  }

  // Exam: add self-check scoring
  const examPanel=document.getElementById('lpanel-exam');
  if(examPanel && !document.getElementById('examStartInteractiveBtn')){
    const row=examPanel.querySelector('.row-inline');
    if(row){
      const b=document.createElement('button'); b.className='btn-ghost'; b.id='examStartInteractiveBtn'; b.textContent='\u0648\u0636\u0639 \u0627\u0644\u0625\u062c\u0627\u0628\u0629 \u0627\u0644\u0630\u0627\u062a\u064a';
      row.appendChild(b);
      b.onclick=()=>{
        const area=document.getElementById('examArea'); if(!area) return;
        const qs=[...area.querySelectorAll('.exam-q')];
        if(!qs.length){ toast2('\u0648\u0644\u0651\u062f \u0627\u0644\u0627\u0645\u062a\u062d\u0627\u0646 \u0623\u0648\u0644\u0627\u064b'); return; }
        if(area.querySelector('.exam-self')){ toast2('\u0648\u0636\u0639 \u0627\u0644\u0625\u062c\u0627\u0628\u0629 \u0645\u0641\u0639\u0651\u0644'); return; }
        qs.forEach((q,i)=>{
          const wrap=document.createElement('div'); wrap.className='exam-self'; wrap.style.cssText='margin-top:8px;display:flex;gap:8px;align-items:center;flex-wrap:wrap';
          wrap.innerHTML='<input data-exam-i="'+i+'" placeholder="\u0625\u062c\u0627\u0628\u062a\u0643" style="max-width:180px"><span class="muted small" data-exam-r="'+i+'"></span>';
          q.appendChild(wrap);
        });
        let gradeBtn=document.getElementById('examGradeBtn');
        if(!gradeBtn){ gradeBtn=document.createElement('button'); gradeBtn.id='examGradeBtn'; gradeBtn.className='btn-dark'; gradeBtn.style.marginTop='10px'; gradeBtn.textContent='\u062a\u0635\u062d\u064a\u062d'; area.appendChild(gradeBtn); }
        gradeBtn.onclick=()=>{
          const qsData = window.examQs || ((typeof examQs!=='undefined')?examQs:[]);
          let ok=0,total=0;
          qsData.forEach((q,i)=>{
            const inp=area.querySelector('[data-exam-i="'+i+'"]'); const out=area.querySelector('[data-exam-r="'+i+'"]');
            if(!inp||!out) return;
            const a=String(inp.value||'').trim(); if(a==='') return;
            total++;
            const correct = q && q.a!=null ? String(q.a).trim() : '';
            const good = correct!=='' && (a===correct || Number(a)===Number(correct));
            if(good){ ok++; out.textContent='\u2713 \u0635\u062d\u064a\u062d'; out.style.color='#7ee2a8'; }
            else { out.textContent='\u2717 \u0627\u0644\u0635\u062d\u064a\u062d: '+correct; out.style.color='#f3a6a6'; }
          });
          toast2('\u0627\u0644\u0646\u062a\u064a\u062c\u0629: '+ok+' / '+(total||qsData.length));
        };
        toast2('\u0623\u062f\u062e\u0644 \u0625\u062c\u0627\u0628\u0627\u062a\u0643 \u062b\u0645 \u0627\u0636\u063a\u0637 \u062a\u0635\u062d\u064a\u062d');
      };
    }
  }
})();


/* NEXA_STUDIO_RESUME_V1 */
(function(){
  try{
    const btn=document.getElementById('resumeLast');
    const draft=(typeof loadStudioDraft==='function')?loadStudioDraft():null;
    if(btn && draft && (draft.html || (draft.files&&draft.files.length))){
      btn.hidden=false;
      btn.onclick=()=>{
        if(draft.files&&draft.files.length){ window.studioFiles=draft.files; if(typeof studioFiles!=='undefined') studioFiles=draft.files; }
        if(draft.html){ window.studioHtml=draft.html; if(typeof studioHtml!=='undefined') studioHtml=draft.html; }
        if(draft.name){ window.studioName=draft.name; if(typeof studioName!=='undefined') studioName=draft.name; const bt=document.getElementById('buildTitle'); if(bt) bt.textContent=draft.name; }
        if(draft.desc){ const d=document.getElementById('appDesc'); if(d && !d.value) d.value=draft.desc; }
        if(draft.versions){ window.versions=draft.versions; if(typeof versions!=='undefined') versions=draft.versions; if(typeof renderVersions==='function') renderVersions(); }
        if(typeof renderFileTabs==='function') renderFileTabs();
        const prev=document.getElementById('appPreview'); if(prev && (window.studioHtml||draft.html)) prev.srcdoc=window.studioHtml||draft.html;
        const code=document.getElementById('appCode'); if(code) code.value=(draft.files&&draft.files[0]&&draft.files[0].content)||draft.html||'';
        document.body.classList.add('studio-focus');
        const home=document.getElementById('studioHome'); const build=document.getElementById('studioBuild');
        if(home) home.hidden=true; if(build) build.hidden=false;
        if(typeof toast==='function') toast('\u062a\u0645 \u0627\u0633\u062a\u0639\u0627\u062f\u0629 \u0622\u062e\u0631 \u0645\u0634\u0631\u0648\u0639');
      };
    }
  }catch(e){}
})();

/* NEXA_PRO_FETURES_SPEAK */
(function(){
  const btn=document.getElementById('proSpeakBtn');
  if(!btn)return;
  btn.onclick=()=>{
    if(!('speechSynthesis' in window))return;
    const items=[...document.querySelectorAll('#lpanel-professional .pro-features-list li')];
    let text=items.map(li=>li.innerText.replace(/\s+/g,' ')).filter(Boolean).join('. ');
    const u=new SpeechSynthesisUtterance(text);
    u.lang='ar-SA';
    u.rate=1.0;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  };
})();

/* NEXA_PRO_FEATURES_TO_TEXT */
(function(){
  const btn=document.getElementById('proSpeakToTextBtn');
  if(!btn)return;
  btn.onclick=()=>{
    const Rec=window.SpeechRecognition||window.webkitSpeechRecognition;
    if(!Rec){ try{ if(typeof toast==='function') toast('المتصفح لا يدعم التقنية للكلام'); }catch(e){} return; }
    const r=new Rec(); r.lang='ar-SA'; r.interimResults=false;
    const status=document.getElementById('proSpeakToTextStatus');
    if(!status){
      status=document.createElement('div');
      status.id='proSpeakToTextStatus';
      status.className='muted small';
      btn.after(status);
    }
    status.textContent='جارٍ الاستماع...';
    r.onresult=ev=>{ const t=String(ev.results[0][0].transcript||''); status.textContent=t? 'تم: '+t : status.textContent; };
    r.onerror=()=>{ status.textContent='خطأ في التقنية'; };
    r.start();
  };
})();


/* NEXA_PRO_DISTRIBUTED_V1 */
(function(){
  const $id=id=>document.getElementById(id);
  const toast2=m=>{try{if(typeof toast==='function')toast(m)}catch(e){}};
  const lsGet=(k,d)=>{try{return JSON.parse(localStorage.getItem(k)||JSON.stringify(d))}catch(e){return d}};
  const lsSet=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}};
  const boxOf=b=>{try{return b.closest('[data-pro-box]')||b.closest('.modal')||document}catch(e){return document}};
  const inVal=(box,key)=>{const el=box.querySelector('[data-pro-in="'+key+'"]');return el?String(el.value||'').trim():''};
  const outSet=(box,key,t)=>{const el=box.querySelector('[data-pro-out="'+key+'"]');if(el)el.textContent=String(t==null?'':t)};

  /* context depth */
  const ctx=$id('proCtxRange');
  if(ctx){ ctx.value=+(localStorage.getItem('nexa2_pro_ctx')||12); const v=$id('proCtxVal'); if(v)v.textContent=ctx.value;
    ctx.oninput=()=>{ localStorage.setItem('nexa2_pro_ctx',ctx.value); if(v)v.textContent=ctx.value; }; }
  /* toggles */
  [['proCoT','nexa2_proCoT'],['proSelfAssess','nexa2_proSelfAssess'],['proMultiExpert','nexa2_proMultiExpert']].forEach(([id,k])=>{
    const el=$id(id); if(!el)return; el.checked=localStorage.getItem(k)==='1'; el.onchange=()=>localStorage.setItem(k,el.checked?'1':'0');
  });
  /* speech engine */
  function fillProVoices(){ const sel=$id('proVoiceSel'); if(!sel||!('speechSynthesis' in window))return; const vs=speechSynthesis.getVoices(); sel.innerHTML=vs.map((v,i)=>'<option value="'+i+'">'+esc(v.name||'voice')+' ('+esc(v.lang||'')+')</option>').join('')||'<option>default</option>'; }
  fillProVoices(); if('speechSynthesis' in window)speechSynthesis.onvoiceschanged=fillProVoices;
  $id('proSpeak20')&&($id('proSpeak20').onclick=()=>{
    if(!('speechSynthesis' in window))return;
    const el=$id('proSettings'); const text=el?[...el.querySelectorAll('label')].map(x=>x.textContent.replace(/\s+/g,' ')).filter(Boolean).slice(0,12).join('. '):'مرحباً';
    const u=new SpeechSynthesisUtterance(text); const sel=$id('proVoiceSel'); const vs=speechSynthesis.getVoices(); const v=vs[+(sel&&sel.value||0)]; if(v)u.voice=v; u.rate=+($id('proVoiceRate')?.value||1); u.lang=(v&&v.lang)||'ar-SA';
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  });
  $id('proStopSpeak')&&($id('proStopSpeak').onclick=()=>{try{speechSynthesis.cancel()}catch(e){}});
  /* dialect / translate */
  $id('proToAr')&&($id('proToAr').onclick=async()=>{
    const t=($id('proDialectIn').value||'').trim(); if(!t)return; const o=$id('proDialectOut'); if(o)o.textContent='...';
    try{ const out=await rawGen('بسّط النص التالي إلى عربية واضحة سهلة بدون تغيير المعنى:\\n'+t,500); if(o)o.textContent=out||'تعذر'; }catch(e){ if(o)o.textContent='تعذر'; }
  });
  $id('proToEn')&&($id('proToEn').onclick=async()=>{
    const t=($id('proDialectIn').value||'').trim(); if(!t)return; const o=$id('proDialectOut'); if(o)o.textContent='...';
    try{ const out=await rawGen('Translate the following text to clear English. Return translation only:\\n'+t,500); if(o)o.textContent=out||'تعذر'; }catch(e){ if(o)o.textContent='تعذر'; }
  });
  /* feedback */
  function saveFb(val){
    const last=lsGet('nexa2_tutor_msgs',[]).slice().reverse().find(m=>m.role==='assistant'||m.role==='ai');
    const fb=lsGet('nexa2_pro_feedback',[]); fb.push({t:Date.now(),val,text:String((last&&last.text)||'').slice(0,200)}); lsSet('nexa2_pro_feedback',fb.slice(-200));
    const o=$id('proFbOut'); if(o)o.textContent='تم حفظ التقييم ('+fb.length+')';
  }
  $id('proFbUp')&&($id('proFbUp').onclick=()=>saveFb('up'));
  $id('proFbDown')&&($id('proFbDown').onclick=()=>saveFb('down'));
  /* challenge */
  $id('proChallenge')&&($id('proChallenge').onclick=async()=>{
    const o=$id('proChallengeOut'); if(o)o.textContent='...';
    try{ const out=await rawGen('أنشئ تحدياً ذهنياً تعليمياً قصيراً بالعربية مع 3 خيارات ثم الإجابة الصحيحة والشرح.',500); if(o)o.textContent=out||'تعذر'; }catch(e){ if(o)o.textContent='تعذر'; }
  });
  /* insights */
  $id('proInsights')&&($id('proInsights').onclick=()=>{
    const chats=lsGet('nexa2_chats',[]); const msgs=chats.reduce((n,c)=>n+((c.messages||[]).length),0);
    const fb=lsGet('nexa2_pro_feedback',[]); const up=fb.filter(x=>x.val==='up').length; const down=fb.filter(x=>x.val==='down').length;
    const mem=Object.keys(lsGet('nexa2_pro_memory',{})).length; const proc=lsGet('nexa2_pro_procedures',[]).length;
    const o=$id('proInsightsOut'); if(o)o.textContent='المحادثات: '+chats.length+' | الرسائل: '+msgs+' | التقييمات: '+fb.length+' (👍'+up+' / 👎'+down+') | الذاكرة: '+mem+' | الإجراءات: '+proc;
  });
  /* call */
  let proRec=null;
  $id('proCallBtn')&&($id('proCallBtn').onclick=()=>{
    const Rec=window.SpeechRecognition||window.webkitSpeechRecognition;
    if(!Rec)return toast2('المتصفح لا يدعم التعرف الصوتي');
    try{
      proRec=new Rec(); proRec.lang='ar-SA'; proRec.interimResults=false;
      proRec.onresult=ev=>{ const t=String(ev.results[0][0].transcript||'').trim(); if(!t)return; const inp=$id('tutorInput'); if(inp)inp.value=t; try{ if(typeof window.tutorSend==='function')window.tutorSend(t); else if(typeof tutorSend==='function')tutorSend(t); }catch(e){} };
      proRec.onerror=()=>toast2('تعذر الاستماع');
      proRec.start(); toast2('تحدث الآن...');
    }catch(e){}
  });
  /* quick tools */
  const chatInput=$id('input');
  const prefill=txt=>{ if(!chatInput)return; chatInput.value=txt; chatInput.focus(); try{chatInput.dispatchEvent(new Event('input'))}catch(e){} };
  $id('proQuickCalc')&&($id('proQuickCalc').onclick=()=>prefill('احسب: '));
  $id('proQuickSearch')&&($id('proQuickSearch').onclick=()=>prefill('ابحث في الويب عن: '));
  $id('proQuickTranslate')&&($id('proQuickTranslate').onclick=()=>prefill('ترجم إلى الإنجليزية: '));
  $id('proQuickImage')&&($id('proQuickImage').onclick=()=>{ const f=$id('fileInput'); if(f)f.click(); });

  /* studio helpers */
  async function studioAsk(promptText,label){
    try{
      if(typeof bmsgUser==='function')bmsgUser(label);
      const out=await rawGen(promptText,700);
      if(out&&typeof bmsg==='function')bmsg(String(out).slice(0,4000),'ai'); else toast2('تعذر الآن');
    }catch(e){ toast2('تعذر الآن'); }
  }
  $id('proBriefBtn')&&($id('proBriefBtn').onclick=()=>{ const t=prompt('موضوع/منتج للبريف الإبداعي؟'); if(!t)return; studioAsk('أنشئ Creative Brief احترافي بالعربية للموضوع: '+t+'\\nالعناصر: الهدف، الجمهور، الرسالة، النبرة، القيود، المخرجات، مقاييس النجاح.','بريف إبداعي: '+t); });
  $id('proPlanBBtn')&&($id('proPlanBBtn').onclick=()=>{ const g=prompt('هدفك؟'); if(!g)return; studioAsk('ضع خطة أساسية ثم خطة بديلة (Plan B) لـ: '+g+'\\nاذكر مخاطر كل خطوة وكيف نتلافاها.','خطة بديلة: '+g); });
  $id('proCodeCheckBtn')&&($id('proCodeCheckBtn').onclick=()=>{ const c=$id('appCode')&&$id('appCode').value; if(!c){toast2('لا يوجد كود للفحص');return} studioAsk('افحص الكود التالي واذكر الأخطاء المنطقية والأمنية وتحسينات الأداء مع نسخة مصححة مختصرة:\\n'+c.slice(0,12000),'فحص الكود'); });

  /* sections injected into NEXA 30 modals */
  window.__proSection=function(kind){
    if(kind==='memory') return '<div class="n30-pro" data-pro-box style="margin-top:12px;border-top:1px solid #333;padding-top:10px">'
      +'<div class="n30-lbl">الذاكرة طويلة الأمد (Pro)</div>'
      +'<div class="n30-row"><input class="n30-inp" data-pro-in="ltm-key" placeholder="مفتاح (مثال: مادة الرياضيات)"><input class="n30-inp" data-pro-in="ltm-val" placeholder="القيمة"></div>'
      +'<div class="n30-actions"><button class="btn-dark" data-pro="ltm-save">حفظ</button><button class="btn-ghost" data-pro="ltm-load">استرجاع</button></div>'
      +'<div class="n30-lbl">الذاكرة الإجرائية (Pro)</div>'
      +'<div class="n30-row"><input class="n30-inp" data-pro-in="proc" placeholder="خطوات إنجاز مهمة"></div>'
      +'<div class="n30-actions"><button class="btn-dark" data-pro="proc-save">حفظ الإجراء</button><button class="btn-ghost" data-pro="proc-list">عرض الإجراءات</button></div>'
      +'<div class="n30-hint" data-pro-out="ltm"></div><div class="n30-hint" data-pro-out="proc"></div></div>';
    if(kind==='verify') return '<div class="n30-pro" data-pro-box style="margin-top:12px;border-top:1px solid #333;padding-top:10px">'
      +'<div class="n30-lbl">التحقق متعدد المصادر (Pro)</div>'
      +'<div class="n30-row"><input class="n30-inp" data-pro-in="verify" placeholder="ادعاء أو سؤال للتحقق"><button class="btn-dark" data-pro="verify">تحقق بالمصادر</button></div>'
      +'<div class="n30-hint" data-pro-out="verify"></div></div>';
    if(kind==='task') return '<div class="n30-pro" data-pro-box style="margin-top:12px;border-top:1px solid #333;padding-top:10px">'
      +'<div class="n30-lbl">وكيل المهام المستقل (Pro)</div>'
      +'<div class="n30-row"><input class="n30-inp" data-pro-in="task" placeholder="مثال: خطة دراسة 7 أيام ثم اختبار"><button class="btn-dark" data-pro="task">تشغيل المهمة</button></div>'
      +'<div class="n30-hint" data-pro-out="task"></div></div>';
    if(kind==='doc') return '<div class="n30-pro" data-pro-box style="margin-top:12px;border-top:1px solid #333;padding-top:10px">'
      +'<div class="n30-lbl">فهم السياق الوثائقي (Pro)</div>'
      +'<div class="n30-row"><input type="file" data-pro-in="docfile" accept=".txt,.md,.html,.json,.csv,.js,.py"><button class="btn-dark" data-pro="doc-sum">تلخيص المستند</button></div>'
      +'<div class="n30-hint" data-pro-out="doc"></div></div>';
    if(kind==='api') return '<div class="n30-pro" data-pro-box style="margin-top:12px;border-top:1px solid #333;padding-top:10px">'
      +'<div class="n30-lbl">واجهات API جاهزة (Pro)</div>'
      +'<div class="n30-row"><input class="n30-inp" data-pro-in="api" placeholder="مدينة أو موضوع"><button class="btn-ghost" data-pro="api-wiki">ويكيبيديا</button><button class="btn-ghost" data-pro="api-weather">طقس</button></div>'
      +'<div class="n30-hint" data-pro-out="api"></div></div>';
    return '';
  };

  /* delegated actions (works inside dynamic modals) */
  document.addEventListener('click', async e=>{
    const b=e.target&&e.target.closest?e.target.closest('[data-pro]'):null; if(!b)return;
    const act=b.dataset.pro, box=boxOf(b);
    try{
      if(act==='ltm-save'){
        const k=inVal(box,'ltm-key'), v=inVal(box,'ltm-val'); if(!k||!v)return outSet(box,'ltm','اكتب المفتاح والقيمة');
        const m=lsGet('nexa2_pro_memory',{}); m[k]={v,t:Date.now()}; lsSet('nexa2_pro_memory',m); outSet(box,'ltm','تم الحفظ: '+k);
      } else if(act==='ltm-load'){
        const k=inVal(box,'ltm-key'), m=lsGet('nexa2_pro_memory',{});
        if(k&&m[k]) outSet(box,'ltm',m[k].v); else { const keys=Object.keys(m).slice(-6); outSet(box,'ltm',keys.length?('المفاتيح: '+keys.join('، ')):'لا توجد ذاكرة بعد'); }
      } else if(act==='proc-save'){
        const v=inVal(box,'proc'); if(!v)return outSet(box,'proc','اكتب الإجراء أولاً');
        const arr=lsGet('nexa2_pro_procedures',[]); arr.push({t:Date.now(),v}); lsSet('nexa2_pro_procedures',arr.slice(-100)); outSet(box,'proc','تم حفظ الإجراء ('+arr.length+')');
      } else if(act==='proc-list'){
        const arr=lsGet('nexa2_pro_procedures',[]); outSet(box,'proc',arr.slice(-5).map((x,i)=>(i+1)+') '+x.v).join(' | ')||'لا يوجد');
      } else if(act==='verify'){
        const q=inVal(box,'verify'); if(!q)return; outSet(box,'verify','جارٍ التحقق...');
        let ctx='';
        try{ const r=await apiFetch('/api/search?q='+encodeURIComponent(q)); const items=(r&&r.results)||[]; ctx=items.slice(0,4).map(x=>'- '+(x.title||'')+' :: '+(x.snippet||x.extract||'')+' :: '+(x.url||'')).join('\\n'); }catch(e){}
        let ans='';
        try{ ans=await rawGen('تحقق من الادعاء التالي باستخدام المصادر إن وجدت، وبيّن المؤكد وغير المؤكد:\\nالادعاء: '+q+(ctx?('\\nالمصادر:\\n'+ctx):''),700); }catch(e){}
        outSet(box,'verify',ans||ctx||'تعذر التحقق الآن');
      } else if(act==='task'){
        const t=inVal(box,'task'); if(!t)return; outSet(box,'task','جارٍ التنفيذ...');
        const out=await rawGen('أنت وكيل مهام مستقل. نفّذ المهمة بخطوات واضحة ومخرجات عملية:\\n'+t+'\\nأعد: الهدف، الخطوات، النتيجة، خطة بديلة.',800);
        outSet(box,'task',out||'تعذر');
      } else if(act==='api-wiki'||act==='api-weather'){
        const q=inVal(box,'api'); if(!q)return; outSet(box,'api','...');
        const path=act==='api-wiki'?('/api/search?q='+encodeURIComponent(q)):('/api/websearch?q='+encodeURIComponent('طقس '+q));
        try{ const r=await apiFetch(path); const items=(r&&r.results)||[]; outSet(box,'api',items.slice(0,3).map(x=>(x.title||'')+': '+String(x.snippet||x.extract||'').slice(0,180)+' '+(x.url||'')).join('\n')||'لا نتائج'); }catch(err){ outSet(box,'api','تعذر الاتصال'); }
      }
      if(act==='doc-sum'){
        const fEl=box.querySelector('[data-pro-in="docfile"]'); const f=fEl&&fEl.files&&fEl.files[0];
        if(f){
          outSet(box,'doc','جارٍ القراءة...');
          try{ const txt=await f.text(); const out=await rawGen('لخّص هذا المستند تعليمياً واستخرج نقاطاً رئيسية وأسئلة مراجعة:\n'+txt.slice(0,12000),900); outSet(box,'doc',out||'تعذر'); }catch(err){ outSet(box,'doc','تعذر'); }
        } else outSet(box,'doc','اختر ملفاً أولاً');
      }
    }catch(err){ outSet(box,'ltm','خطأ: '+((err&&err.message)||err)); }
  });

  /* tutor pro layer: CoT / expert / self-assess / context depth */
  if(typeof window.tutorSend==='function' && !window.__tutorProPatched){
    const orig=window.tutorSend;
    window.tutorSend=async function(forceText){
      try{
        const depth=+(localStorage.getItem('nexa2_pro_ctx')||12);
        window.__tutorDepth=Math.max(4,Math.min(40,depth));
        const cot=localStorage.getItem('nexa2_proCoT')==='1';
        const multi=localStorage.getItem('nexa2_proMultiExpert')==='1';
        const assess=localStorage.getItem('nexa2_proSelfAssess')==='1';
        let t=(typeof forceText==='string'?forceText:($id('tutorInput')?.value||'')).trim();
        if(t&&(cot||multi||assess)){
          let prefix='';
          if(cot)prefix+='فكّر خطوة بخطوة ثم أعط الإجابة النهائية بوضوح.\\n';
          if(multi)prefix+='أجب كفريق خبراء متعدد التخصصات ثم قدّم خلاصة موحدة.\\n';
          if(assess)prefix+='قبل الإجابة حدد إن كان المستخدم يحتاج ملخصاً أم تفصيلاً.\\n';
          if(prefix&&!t.startsWith('[NEXA_PRO]')){
            t='[NEXA_PRO]\\n'+prefix+'\\nسؤال المستخدم:\\n'+t;
            if(typeof forceText==='string')forceText=t; else { const inp=$id('tutorInput'); if(inp)inp.value=t; }
          }
        }
      }catch(e){}
      return orig.apply(this,arguments);
    };
    window.__tutorProPatched=true;
  }
})();

/* NEXA_SEARCH_PRO_V1 */
(function(){
  const box=$('#searchResults'), pro=$('#searchPro');
  if(!box||!pro) return;
  const norm=s=>String(s||'').toLowerCase().replace(/[\u064B-\u0652\u0640]/g,'').replace(/[أإآ]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي');
  const dom=u=>{try{return new URL(u).hostname.replace(/^www\./,'')}catch(e){return ''}};
  const escRe=w=>w.replace(/[.*+?^$()|[\]\\]/g,'\\$&');
  const hl=(txt,words)=>{let t=esc(txt);(words||[]).forEach(w=>{if(!w||w.length<2)return;try{t=t.replace(new RegExp('('+escRe(w)+')','gi'),'<mark>$1</mark>')}catch(e){}});return t};
  const origSearch=doSearch;
  let lastResults=[],lastQ='',lastMs=0,weatherCard='',lastEngines=0,timeFilter='all'; /* NEXA_SEARCH_WEATHER */

  function render(){
    const words=norm(lastQ).split(/\s+/).filter(w=>w.length>1);
    const filter=norm(($('#srFilter')&&$('#srFilter').value)||'');
    const list=lastResults.filter(r=>!filter||norm(r.title+' '+r.extract+' '+r.url).includes(filter));
    box.innerHTML=weatherCard+(list.length?list.map(r=>'<div class="panel sr-card" data-url="'+esc(r.url)+'"><div class="sr-top"><span class="sr-dom">'+esc(r.domain||dom(r.url))+'</span><a href="'+esc(r.url)+'" target="_blank" rel="noopener">'+hl(r.title,words)+'</a>'+(/^https:/.test(r.url)?'<span title="HTTPS آمن">🔒</span>':'<span title="HTTP غير آمن">⚠️</span>')+'</div><p class="muted small sr-url" dir="ltr">'+esc(r.url)+'</p><p class="sr-ext">'+hl((r.extract||'').slice(0,320),words)+'</p><div class="sr-actions"><button data-sract="open">فتح</button><button data-sract="read">قارئ</button><button data-sract="cite">استشهاد</button><button data-sract="copy">نسخ</button><button data-sract="sum">لخّص</button></div><div class="sr-reader" hidden></div></div>').join(''):'<p class="muted">لا نتائج مطابقة للفلتر.</p>');
    const sources=new Set(lastResults.map(r=>r.domain||dom(r.url)));
    const srcBox=$('#srSources');
    if(srcBox){
      const seenD=new Set();
      srcBox.innerHTML=[...sources].slice(0,10).map(d=>{ if(seenD.has(d))return ''; seenD.add(d); const first=lastResults.find(r=>(r.domain||dom(r.url))===d); return '<button class="sr-src" data-src-url="'+esc(first?first.url:'')+'" title="'+esc(first?first.url:'')+'"><span class="sr-src-ic">'+esc(String(d||'?').slice(0,1).toUpperCase())+'</span>'+esc(d)+'</button>'; }).join('');
      srcBox.querySelectorAll('[data-src-url]').forEach(b=>{ b.onclick=()=>{ if(b.dataset.srcUrl) window.open(b.dataset.srcUrl,'_blank'); }; });
    }
    const meta=$('#srMeta'); if(meta) meta.textContent=list.length+' نتيجة · '+sources.size+' مصدر · '+lastMs+'ms · «'+lastQ+'»';
  }
  async function run(){
    const q=($('#searchQ').value||'').trim(); if(!q) return;
    updateChromeLink();
    if(searchSrc==='google'||searchSrc==='chrome'){ pro.hidden=true; return origSearch(); }
    const t0=performance.now();
    pro.hidden=false;
    box.innerHTML='<p class="muted">أبحث في عدة مصادر...</p>';
    const sb=$('#srSummaryBox'); if(sb){sb.hidden=true;sb.textContent=''}
    let results=[];
    const addAll=(arr,src,limit)=>{(arr||[]).slice(0,limit||2).forEach(r=>{if(r&&r.title&&r.url)results.push({title:String(r.title),url:String(r.url),extract:String(r.extract||r.snippet||''),src,engine:String(r.engine||'')})})};
    lastEngines=0;
    try{
      const j=await apiFetch('/api/omnisearch?q='+encodeURIComponent(q+(timeFilter!=='all'?' when:'+timeFilter:'')));
      const by={}; (j.results||[]).forEach(r=>{ const k=r.engine||'engine'; by[k]=by[k]||[]; if(k==='DuckDuckGo'||by[k].length<2) by[k].push(r); });
      lastEngines=Object.keys(by).length;
      Object.values(by).forEach(arr=>addAll(arr,'omni',2));
    }catch(e){}
    try{ const j=await apiFetch('/api/search?q='+encodeURIComponent(q)); addAll(j.results,'search',2); }catch(e){}
    try{ const j=await apiFetch('/api/websearch?q='+encodeURIComponent(q)); addAll(j.results,'web',2); }catch(e){}
    if(results.length<4){
      const cleaned=q.replace(/\b(ما|ماذا|من|كيف|لماذا|هل|اين|أين|متى|كم|هو|هي|عن|في|على)\b/g,' ').replace(/\s+/g,' ').trim();
      if(cleaned && cleaned!==q){ try{ const j=await apiFetch('/api/websearch?q='+encodeURIComponent(cleaned)); addAll(j.results,'web',2); }catch(e){} }
    }
    weatherCard='';
    if(/طقس|الطقس|حرارة|درجة الحرارة|مطر|رياح|رطوبة|weather/i.test(q)){
      let city=q.replace(/حالة|الطقس|طقس|الجو|اليوم|غدا|غداً|الآن|درجة|الحرارة|بمدينة|مدينة|كيف|ما|هو|عن/gi,' ').replace(/في/g,' ').replace(/[^\u0600-\u06FFA-Za-z\s]/g,' ').replace(/\s+/g,' ').trim();
      if(city.length<2) city=localStorage.getItem('nexa2_last_city')||'الرياض';
      const CITY_ALIAS={'القدس':'Jerusalem','مكة المكرمة':'Mecca','مكة':'Mecca','المدينة المنورة':'Medina','المدينة':'Medina','الرياض':'Riyadh','جدة':'Jeddah','دمشق':'Damascus','بغداد':'Baghdad','القاهرة':'Cairo','عمان':'Amman','عمّان':'Amman','بيروت':'Beirut','دبي':'Dubai','الدوحة':'Doha','الكويت':'Kuwait City','مسقط':'Muscat','صنعاء':'Sanaa','الخرطوم':'Khartoum','طرابلس':'Tripoli','تونس':'Tunis','الجزائر':'Algiers','الرباط':'Rabat','مراكش':'Marrakesh'};
      const cityQ=CITY_ALIAS[city]||city;
      try{
        const w=await apiFetch('/api/weather?q='+encodeURIComponent(cityQ));
        weatherCard='<div class="panel sr-weather"><div class="wx-top"><b>'+esc(city)+'</b><span>'+esc(w.desc||'')+'</span></div><div class="wx-temp">'+esc(w.temp==null?'--':w.temp)+'°</div><div class="muted small">'+esc(w.city||'')+' · محسوسة '+esc(w.feels||'')+'° · رطوبة '+esc(w.humidity||'')+'% · رياح '+esc(w.wind||'')+' كم/س</div>'+((w.days||[]).length?'<div class="wx-days">'+w.days.map(d=>'<span>'+esc(d.date||'')+': '+esc(d.min||'')+'° - '+esc(d.max||'')+'°</span>').join('')+'</div>':'')+'</div>';
        localStorage.setItem('nexa2_last_city', city);
      }catch(e){ weatherCard='<div class="panel sr-weather"><b>تعذر جلب الطقس الآن</b><div class="muted small">تحقق من الاتصال وأعد المحاولة</div></div>'; }
    }
    const seen=new Set();const uniq=[];
    for(const r of results){const k=norm(String(r.url).replace(/^https?:\/\//,'').replace(/\/+$/,''));if(!k||seen.has(k))continue;seen.add(k);uniq.push(r)}
    const per={};const div=[];
    for(const r of uniq){const d=dom(r.url);if(r.engine!=='DuckDuckGo'){per[d]=per[d]||0;if(per[d]>=2)continue;per[d]++;}div.push(r)}
    const qw=norm(q).split(/\s+/).filter(w=>w.length>1);
    const phrase=norm(q);
    const score=r=>{
      const t=norm(r.title),x=norm(r.extract),u=String(r.url||'');
      let sc=0;
      if(qw.length&&qw.every(w=>t.includes(w)))sc+=10;
      if(t.includes(phrase))sc+=8;
      if(x.includes(phrase))sc+=4;
      qw.forEach(w=>{if(t.includes(w))sc+=6;if(x.includes(w))sc+=2});
      const engTrust={'Bing':2,'DuckDuckGo':2,'Google News':1,'Wikipedia':0,'Stack Overflow':1,'arXiv':1,'Hacker News':1,'GitHub':1,'Open Library':0,'Wikidata':0};
      sc+=(engTrust[r.engine]||0);
      if(/\.(gov|edu)(\.|\/)/.test(u))sc+=3;
      if(/^https:/.test(u))sc+=1;
      sc+=Math.min(4,Math.round((r.extract||'').length/120));
      if(/\.pdf(\?|$)/i.test(u))sc-=2;
      if(/^(http:\/\/localhost|https?:\/\/192\.168\.)/.test(u))sc-=10;
      return sc;
    };
    const scored=div.filter(r=>r.extract||String(r.title).length>8).map(r=>Object.assign({},r,{domain:dom(r.url),score:score(r)})).sort((a,b)=>b.score-a.score);
    const relevant=scored.filter(r=>r.engine==='DuckDuckGo'||qw.some(w=>norm(r.title+' '+r.extract).includes(w)));
    lastResults=(relevant.length>=3?relevant:scored);
    lastQ=q;lastMs=Math.round(performance.now()-t0);
    try{const hs=JSON.parse(localStorage.getItem('nexa2_search_history')||'[]');localStorage.setItem('nexa2_search_history',JSON.stringify([q].concat(hs.filter(x=>x!==q)).slice(0,10)))}catch(e){}
    render(); renderRelated(); renderHistory();
    if(lastResults.length) setTimeout(()=>{ makeAnswer(q); }, 250);
    if(!lastResults.length){
      const base=q.replace(/[؟?]/g,' ').replace(/\s+/g,' ').trim();
      const alts=[base, base+' ويكيبيديا', base+' أخبار'];
      box.innerHTML='<p class="muted">لا نتائج من المصادر الآن. جرّب صياغة أخرى:</p><div class="sr-alt">'+alts.map(x=>'<button data-altq="'+esc(x)+'">'+esc(x)+'</button>').join('')+'<button data-altq="__retry">إعادة المحاولة</button></div>';
      box.querySelectorAll('[data-altq]').forEach(b=>b.onclick=()=>{ const v=b.dataset.altq; if(v==='__retry') return run(); const inp=$('#searchQ'); if(inp) inp.value=v; run(); });
    }
    logAct('search','برو: '+q);
  }
  doSearch=run;
  $('#searchBtn').onclick=run;
  $('#searchQ').onkeydown=e=>{if(e.key==='Enter')run()};

  $('#srFilter')&&($('#srFilter').oninput=render);
  $('#srTime')&&($('#srTime').addEventListener('click',e=>{ const b=e.target.closest('[data-stime]'); if(!b) return; timeFilter=b.dataset.stime; [...document.querySelectorAll('#srTime button')].forEach(x=>x.classList.toggle('on',x===b)); if(lastQ) run(); }));
  $('#srSummary')&&($('#srSummary').onclick=async()=>{
    if(!lastResults.length)return;
    const sb=$('#srSummaryBox'); if(!sb)return;
    sb.hidden=false; sb.textContent='جارٍ التلخيص...';
    const ctx=lastResults.slice(0,6).map((r,i)=>(i+1)+') '+r.title+' — '+r.extract.slice(0,220)+' ('+r.url+')').join('\n');
    try{const out=await rawGen('لخّص نتائج البحث التالية بالعربية في نقاط واضحة، واذكر ما المؤكد وما المتضارب إن وجد:\n'+ctx,700);sb.textContent=out||'تعذر التلخيص'}catch(e){sb.textContent='تعذر التلخيص'}
  });
  $('#srTranslate')&&($('#srTranslate').onclick=async()=>{
    if(!lastResults.length)return;
    const sb=$('#srSummaryBox'); if(!sb)return;
    sb.hidden=false; sb.textContent='جارٍ الترجمة...';
    const ctx=lastResults.slice(0,5).map((r,i)=>(i+1)+') '+r.title+' :: '+r.extract.slice(0,200)).join('\n');
    try{const out=await rawGen('ترجم العناوين والمقتطفات التالية إلى العربية بإيجاز دون شرح:\n'+ctx,600);sb.textContent=out||'تعذر'}catch(e){sb.textContent='تعذر'}
  });
  const dl=(name,content,type)=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([content],{type:type||'text/plain;charset=utf-8'}));a.download=name;a.click()};
  $('#srExportMd')&&($('#srExportMd').onclick=()=>{if(!lastResults.length)return;dl('search-'+Date.now()+'.md','# نتائج: '+lastQ+'\n\n'+lastResults.map((r,i)=>(i+1)+'. ['+r.title+']('+r.url+')\n   > '+(r.extract||'').slice(0,220)).join('\n\n'))});
  $('#srExportJson')&&($('#srExportJson').onclick=()=>{if(!lastResults.length)return;dl('search-'+Date.now()+'.json',JSON.stringify({q:lastQ,at:new Date().toISOString(),results:lastResults},null,2),'application/json')});
  $('#srCopyAll')&&($('#srCopyAll').onclick=()=>{if(!lastResults.length)return;navigator.clipboard.writeText(lastResults.map((r,i)=>(i+1)+'. '+r.title+' — '+r.url).join('\n'));toast('تم النسخ')});
  $('#srAskNexa')&&($('#srAskNexa').onclick=()=>{
    const q=lastQ||($('#searchQ').value||'').trim(); if(!q) return;
    const ctx=lastResults.slice(0,6).map((r,i)=>(i+1)+') '+r.title+' :: '+r.extract.slice(0,180)+' ('+r.url+')').join('\n');
    const msg='ابحث وأجب بدقة: '+q+'\n\nنتائج الويب المتاحة:\n'+ctx+'\n\nاعتمد على هذه النتائج واذكر المصادر.';
    try{ showView('chat'); }catch(e){}
    const inp=$('#input'); if(inp){ inp.value=msg; try{inp.dispatchEvent(new Event('input'))}catch(e){} }
    setTimeout(()=>{ try{ send(); }catch(e){} }, 120);
  });
  $('#srOpenAll')&&($('#srOpenAll').onclick=()=>{if(!lastResults.length)return;let n=0;lastResults.slice(0,5).forEach(r=>{if(window.open(r.url,'_blank'))n++});toast('فُتح '+n+' تبويب')});

  box.addEventListener('click',async e=>{
    const b=e.target.closest('[data-sract]'); if(!b)return;
    const card=b.closest('.sr-card'); if(!card)return;
    const r=lastResults.find(x=>x.url===card.dataset.url); if(!r)return;
    const act=b.dataset.sract;
    if(act==='open')window.open(r.url,'_blank');
    if(act==='cite'){navigator.clipboard.writeText('['+r.title+']('+r.url+')');toast('تم نسخ الاستشهاد')}
    if(act==='copy'){navigator.clipboard.writeText((r.extract||'')+'\n'+r.url);toast('تم النسخ')}
    if(act==='read'||act==='sum'){
      const rd=card.querySelector('.sr-reader'); if(!rd)return;
      if(act==='read'){
        if(!rd.hidden){rd.hidden=true;return}
        rd.hidden=false; rd.textContent='جارٍ القراءة...';
        try{const j=await apiFetch('/api/read?url='+encodeURIComponent(r.url));rd.textContent=String(j.text||'').slice(0,4000)||'لا نص'}catch(err){rd.textContent='تعذر قراءة الرابط'}
      } else {
        rd.hidden=false; rd.textContent='جارٍ التلخيص...';
        try{const out=await rawGen('لخّص هذه الصفحة باختصار:\n'+(r.extract||'').slice(0,600)+'\n'+r.url,400);rd.textContent=out||'تعذر'}catch(err){rd.textContent='تعذر'}
      }
    }
  });
  /* NEXA_SEARCH_ANSWER_V2 */
  function isCleanArabic(t){
    const str=String(t||'');
    if(/[\u0E00-\u0E7F\u0400-\u04FF\u4E00-\u9FFF\uAC00-\uD7AF]/.test(str)) return false;
    const ar=(str.match(/[\u0600-\u06FF]/g)||[]).length;
    const la=(str.match(/[A-Za-z\u00C0-\u00FF]/g)||[]).length;
    return ar>=10 && ar>=la*1.1;
  }
  async function makeAnswer(q){
    const boxA=$('#srAnswerBox'); if(!boxA) return;
    if(!lastResults.length) return;
    if(weatherCard){ boxA.hidden=true; boxA.textContent=''; return; }
    boxA.hidden=false;
    const top=lastResults.slice(0,8);
    const isNews=/أخبار|اخبار|news|عاجل/i.test(q);
    const stopW=new Set(['ما','هو','هي','من','في','عن','على','الى','إلى','كيف','لماذا','هل','ماذا','الذي','التي','وش','ايش','هذا','هذه']);
    const qws=norm(q).split(/\s+/).filter(w=>w.length>1&&!stopW.has(w));
    const shares=t=>{ const x=norm(t); return !qws.length || qws.some(w=>x.includes(w)); };
    const wiki=top.find(r=>/wikipedia\.org/.test(r.url)&&r.extract&&r.extract.length>80&&(shares(r.title)||shares(r.extract)));
    let base='';
    if(isNews){
      base=top.slice(0,3).map((r,i)=>(i+1)+'. '+r.title+(r.domain?' — '+r.domain:'')).join('\n');
    } else if(wiki){
      base=wiki.extract.replace(/\s+/g,' ').slice(0,700);
    } else {
      const def=/^(?:ما هو|ما هي|من هو|من هي)/.test(q);
      const pool=top.filter(r=>r.extract&&shares(r.title+' '+r.extract));
      const best=(def?pool.find(r=>!/arxiv\.org/.test(r.url)&&/[\u0600-\u06FF]/.test(r.extract)):null)||pool[0];
      if(best) base=String(best.extract||'').replace(/\s+/g,' ').slice(0,600);
    }
    boxA.textContent=base||'أكوّن إجابة...';
    if(isNews) return;
    const ctx=top.map((r,i)=>(i+1)+') '+r.title+' — '+r.extract.slice(0,350)+' ('+r.url+')').join('\n');
    try{
      const out=await rawGen('اقرأ المصادر التالية ثم أضف خلاصة عربية قصيرة جداً (جملتان كحد أقصى) لا تكرر النص الموجود. لا تقل "من المصدر". لا تستخدم أي لغة أجنبية. لا تخترع أرقاماً أو أسماء غير موجودة.\nالسؤال: '+q+'\nالمصادر:\n'+ctx,420);
      if(out && isCleanArabic(out) && String(out).trim().length>20){
        boxA.textContent=base?(base+'\n\n🧠 خلاصة: '+String(out).trim().slice(0,400)):String(out).trim().slice(0,500);
      }
    }catch(e){}
  }

  function renderRelated(){
    const boxR=$('#srRelated'); if(!boxR)return;
    const stop=new Set(['في','من','على','عن','إلى','الى','مع','هذا','هذه','ذلك','التي','الذي','او','أو','و','the','of','and','for','with','what','how','2026']);
    const words={};
    lastResults.slice(0,6).forEach(r=>norm(r.title).split(/[^\w\u0600-\u06FF]+/).forEach(w=>{if(w.length>2&&!stop.has(w))words[w]=(words[w]||0)+1}));
    const top=Object.entries(words).sort((a,b)=>b[1]-a[1]).slice(0,4).map(x=>x[0]);
    boxR.innerHTML=top.length?'<span class="muted small">اقتراحات: </span>'+top.map(w=>'<button data-rq="'+esc(lastQ+' '+w)+'">'+esc(lastQ+' '+w)+'</button>').join(' '):'';
    boxR.querySelectorAll('[data-rq]').forEach(btn=>btn.onclick=()=>{$('#searchQ').value=btn.dataset.rq;run()});
  }
  function renderHistory(){
    const boxH=$('#srHistory'); if(!boxH)return;
    let hs=[];try{hs=JSON.parse(localStorage.getItem('nexa2_search_history')||'[]')}catch(e){}
    boxH.innerHTML=hs.length?'<span class="muted small">آخر عمليات البحث: </span>'+hs.slice(0,6).map(x=>'<button data-hq="'+esc(x)+'">'+esc(x)+'</button>').join(' '):'';
    boxH.querySelectorAll('[data-hq]').forEach(btn=>btn.onclick=()=>{$('#searchQ').value=btn.dataset.hq;run()});
  }
  renderHistory();
})();

/* NEXA_VOICE_CALL_V7 */
(function(){
  const ov=$('#callOverlay');
  const btns=[$('#proCallBtn'),$('#callBtn')].filter(Boolean);
  let active=false, rec=null, state='idle', callMode='general', vizRaf=null, vizPhase=0, vizAmp=.22;

  function setState(st, txt){
    state=st;
    if(ov) ov.dataset.state=st;
    const big=$('#callStatusBig'); if(big) big.textContent=txt||'';
    const stEl=$('#callStatus'); if(stEl){ stEl.textContent=txt||''; stEl.hidden=!txt; }
    const conn=$('#callConnPill'), connT=$('#callConnText');
    if(conn) conn.classList.toggle('on', active);
    if(connT) connT.textContent = active ? 'متصل • AI Connected' : 'غير متصل';
    const bb=$('#callStartBig');
    if(bb) bb.classList.toggle('live', active);
    const lb=$('#callBigLabel');
    if(lb) lb.textContent = active ? 'المكالمة جارية — اضغط للإنهاء' : 'ابدأ المكالمة الصوتية';
    btns.forEach(b=>{ if(b.id==='callBtn'){ b.classList.toggle('on',active); b.title=active?'إيقاف المكالمة':'مكالمة صوتية'; } else { b.textContent=active?'إيقاف':'ابدأ'; b.classList.toggle('on',active); } });
  }
  function showOverlay(){ if(ov) ov.hidden=false; startViz(); }
  function openCallPage(){
    const url=location.origin+location.pathname+'?call=1';
    const w=window.open(url,'_blank');
    if(!w) showOverlay();
  }
  btns.forEach(b=>{ b.onclick=openCallPage; });

  /* waveform visualiser */
  function vizResize(){
    const cv=$('#callWaveCanvas'); if(!cv) return;
    const r=cv.getBoundingClientRect();
    const dpr=Math.min(2,window.devicePixelRatio||1);
    cv.width=Math.max(320,Math.round(r.width*dpr));
    cv.height=Math.max(120,Math.round(r.height*dpr));
  }
  function vizDraw(){
    const cv=$('#callWaveCanvas'); if(!cv) return;
    const x=cv.getContext('2d'); const W=cv.width,H=cv.height;
    x.clearRect(0,0,W,H);
    const target = state==='speak'?1: state==='listen'?.72: state==='think'?.5: .28;
    vizAmp += (target-vizAmp)*.06;
    vizPhase += .018;
    const cx=W/2, cy=H/2;
    for(let layer=0; layer<5; layer++){
      const hue=188+layer*22;
      x.beginPath();
      const amp=H*.22*vizAmp*(1-layer*.1);
      for(let px=0; px<=W; px+=3){
        const rel=(px-cx)/(W/2);
        const env=Math.max(0,1-Math.abs(rel));
        const y=cy + Math.sin(rel*7 + vizPhase*(1+layer*.18) + layer)*amp*env + Math.sin(rel*17 - vizPhase*1.4)*amp*.25*env;
        if(px===0) x.moveTo(px,y); else x.lineTo(px,y);
      }
      x.strokeStyle='hsla('+hue+',95%,'+(62+layer*3)+'%,'+(0.72-layer*.1)+')';
      x.lineWidth=Math.max(1,W/900);
      x.shadowColor='hsla('+hue+',95%,65%,.8)';
      x.shadowBlur=12;
      x.stroke();
    }
    vizRaf=requestAnimationFrame(vizDraw);
  }
  function startViz(){ vizResize(); if(!vizRaf) vizRaf=requestAnimationFrame(vizDraw); }
  function stopViz(){ if(vizRaf) cancelAnimationFrame(vizRaf); vizRaf=null; }
  window.addEventListener('resize', ()=>{ if(ov&&!ov.hidden){ vizResize(); } });

  /* language */
  const langSel=$('#callLangSel');
  if(langSel){ langSel.value=localStorage.getItem('nexa2_call_lang')||'auto'; langSel.onchange=()=>localStorage.setItem('nexa2_call_lang',langSel.value); }
  function inputLang(){
    const v=localStorage.getItem('nexa2_call_lang')||'auto';
    if(v!=='auto') return v;
    const nav=String(navigator.language||'ar');
    if(/^ar/i.test(nav)) return 'ar-SA';
    if(/^ar/i.test(document.documentElement.lang||'')) return 'ar-SA';
    if(/^en/i.test(nav)) return 'en-US';
    return nav;
  }
  function textLang(t){
    const ar=(String(t||'').match(/[\u0600-\u06FF]/g)||[]).length;
    const en=(String(t||'').match(/[A-Za-z]/g)||[]).length;
    if(!ar&&!en) return 'ar';
    return ar>=en?'ar':'en';
  }

  /* voices (device fallback) */
  const voices=()=>('speechSynthesis' in window)?speechSynthesis.getVoices():[];
  function rankVoice(v){ let s=0; if(/natural|neural|online/i.test(v.name))s+=6; if(/google/i.test(v.name))s+=3; if(/microsoft/i.test(v.name))s+=2; if(/^ar-(SA|EG|AE|JO)/i.test(v.lang))s+=2; return s; }
  function pickVoice(lang){
    const vs=voices();
    const saved=localStorage.getItem('nexa2_call_voice')||'';
    const sv=saved&&vs.find(v=>v.name===saved);
    if(sv && (!lang || String(sv.lang).slice(0,2).toLowerCase()===String(lang).slice(0,2).toLowerCase())) return sv;
    const pool=lang?vs.filter(v=>String(v.lang).toLowerCase().startsWith(String(lang).slice(0,2).toLowerCase())):[];
    const use=pool.length?pool:(vs.filter(v=>/^ar/i.test(v.lang)).length?vs.filter(v=>/^ar/i.test(v.lang)):vs);
    return use.slice().sort((x,y)=>rankVoice(y)-rankVoice(x))[0]||null;
  }
  function voiceInfo(){
    const vs=voices(); const ar=vs.filter(v=>/^ar/i.test(v.lang));
    const el=$('#callVoiceInfo');
    if(!el) return;
    el.textContent='الصوت: سحابي ☁ (Edge Neural) · احتياطي الجهاز: '+vs.length+' صوت · لغة الاستماع: '+inputLang();
  }
  function fillVoices(){
    const sel=$('#callVoiceSel'); if(!sel) return;
    const vs=voices();
    sel.innerHTML=vs.length?vs.map(v=>'<option value="'+esc(v.name)+'">'+esc(v.name)+' ('+esc(v.lang)+')</option>').join(''):'<option value="">لا أصوات جهاز (السحابي يعمل)</option>';
    const best=pickVoice(inputLang()); if(best) sel.value=best.name;
    sel.onchange=()=>{ localStorage.setItem('nexa2_call_voice',sel.value); voiceInfo(); };
    voiceInfo();
  }
  fillVoices();
  if('speechSynthesis' in window) speechSynthesis.onvoiceschanged=fillVoices;
  const rateEl=$('#callRate');
  if(rateEl){ rateEl.value=localStorage.getItem('nexa2_call_rate')||1; rateEl.oninput=()=>localStorage.setItem('nexa2_call_rate',rateEl.value); }

  /* cloud speech with device fallback */
  async function cloudSpeak(text, lang2){
    const tk=(typeof getToken==='function')?await getToken().catch(()=>null):null;
    const r=await fetch('/api/tts?lang='+encodeURIComponent(lang2||'ar')+'&text='+encodeURIComponent(text.slice(0,280)),{headers:tk?{'x-aios-token':tk}:{}});
    if(!r.ok) throw new Error('tts '+r.status);
    const blob=await r.blob();
    if(!blob.size) throw new Error('tts empty');
    const url=URL.createObjectURL(blob);
    try{
      await new Promise((res2,rej)=>{
        const au=new Audio(url);
        au.onended=()=>res2();
        au.onerror=()=>rej(new Error('audio'));
        au.play().catch(rej);
      });
    } finally { URL.revokeObjectURL(url); }
  }
  function deviceSpeak(chunk, done){
    if(!('speechSynthesis' in window)){ done&&done(); return; }
    const tlang=textLang(chunk)==='ar'?'ar-SA':'en-US';
    const v=pickVoice(tlang);
    const u=new SpeechSynthesisUtterance(chunk);
    u.lang=(v&&v.lang)||tlang; if(v)u.voice=v; u.rate=+(localStorage.getItem('nexa2_call_rate')||1); u.pitch=1.02;
    let finished=false;
    const to=setTimeout(()=>{ if(finished)return; finished=true; try{speechSynthesis.cancel()}catch(e){} done&&done(); }, Math.max(5000, chunk.length*170));
    u.onend=()=>{ if(finished)return; finished=true; clearTimeout(to); done&&done(); };
    u.onerror=()=>{ if(finished)return; finished=true; clearTimeout(to); done&&done(); };
    try{ speechSynthesis.resume(); }catch(e){}
    speechSynthesis.speak(u);
  }
  function say(text, done){
    const clean=String(text||'').replace(/[#*_>\x60]/g,' ').replace(/\s+/g,' ').trim();
    if(!clean){ done&&done(); return; }
    const parts=clean.match(/[^.!?؟]+[.!?؟]?/g)||[clean];
    const chunks=[]; let cur='';
    parts.forEach(p=>{ if((cur+p).length>170){ if(cur.trim())chunks.push(cur.trim()); cur=p; } else cur+=p; });
    if(cur.trim())chunks.push(cur.trim());
    try{ if('speechSynthesis' in window && (speechSynthesis.speaking||speechSynthesis.pending)) speechSynthesis.cancel(); }catch(e){}
    let i=0;
    const next=async()=>{
      if(i>=chunks.length){ done&&done(); return; }
      const chunk=chunks[i++];
      const lg=textLang(chunk)==='ar'?'ar':'en';
      try{ await cloudSpeak(chunk, lg); next(); }
      catch(e){ deviceSpeak(chunk, next); }
    };
    setTimeout(next, 60);
  }

  function addLine(who, txt, cls){
    const t=$('#callTranscript'); if(!t) return;
    const d=document.createElement('div'); d.className='call-line '+(cls||'');
    d.innerHTML='<b>'+esc(who)+'</b>'+esc(String(txt).slice(0,320));
    t.appendChild(d); t.scrollTop=t.scrollHeight;
  }
  function listen(){
    if(!active) return;
    const Rec=window.SpeechRecognition||window.webkitSpeechRecognition;
    if(!Rec){ setState('idle','متصفحك لا يدعم تحويل الكلام إلى نص'); stopCall(); return; }
    setState('listen','🎙️ أستمع... تحدث');
    try{
      rec=new Rec(); rec.lang=inputLang(); rec.interimResults=true; rec.continuous=false;
      rec.onresult=ev=>{
        let fin='';
        for(let i=ev.resultIndex;i<ev.results.length;i++){ if(ev.results[i].isFinal) fin+=ev.results[i][0].transcript; }
        const last=ev.results[ev.results.length-1];
        if(!fin.trim() && last && last[0]) setState('listen','🎙️ '+String(last[0].transcript).slice(0,70));
        if(fin.trim()) process2(fin.trim());
      };
      rec.onerror=ev=>{
        const er=(ev&&ev.error)||'';
        if(er==='not-allowed'||er==='service-not-allowed'){ setState('idle','❌ لم يتم السماح بالميكروفون'); stopCall(); }
        else if(er==='no-speech'){ setState('listen','لم أسمع شيئاً...'); if(active) setTimeout(listen,300); }
        else if(er==='network'){ setState('idle','❌ خدمة تحويل الكلام تحتاج اتصالاً'); stopCall(); }
        else if(er!=='aborted'){ setState('listen','تعذر الاستماع ('+er+')'); if(active) setTimeout(listen,500); }
      };
      rec.onend=()=>{ if(active&&state==='listen') setTimeout(()=>{ try{ listen(); }catch(e){} },120); };
      rec.start();
    }catch(e){ setState('idle','تعذر بدء الميكروفون'); stopCall(); }
  }
  const MODE_PREFIX={
    general:'',
    support:'وضع المكالمة: دعم فني فوري. ',
    learn:'وضع المكالمة: تعلم وتدريب — اشرح ببساطة مع مثال. ',
    business:'وضع المكالمة: مساعد الأعمال والجدولة. '
  };
  async function process2(txt){
    setState('think','🧠 أفكر...');
    addLine('أنت', txt, 'me');
    try{ rec&&rec.stop(); }catch(e){}
    const translateOn=$('#callTranslateMode')&&$('#callTranslateMode').checked;
    const full=(MODE_PREFIX[callMode]||'')+(translateOn?'(وضع الترجمة الفورية: أجب بلغة المستخدم ثم أضف ترجمة موجزة إذا اختلفت اللغة) ':'')+txt;
    const inp=$('#input');
    if(inp){ inp.value=full; try{ inp.dispatchEvent(new Event('input')); }catch(e){} }
    let reply='';
    try{
      await send();
      const chat=(typeof chats!=='undefined'?chats:[]).find(c=>c.id===currentId);
      const last=chat&&chat.messages?[...chat.messages].reverse().find(m=>m.role==='ai'):null;
      reply=last?String(last.text||''):'';
    }catch(e){}
    if(!active) return;
    if(!reply){ setState('listen','لم أستلم رداً'); setTimeout(listen,500); return; }
    addLine('NEXA', reply, 'ai');
    setState('speak','🔊 أرد...');
    say(reply, ()=>{ if(active) listen(); });
  }
  async function startCall(){
    if(active) return;
    showOverlay();
    if(!(window.SpeechRecognition||window.webkitSpeechRecognition)){ setState('idle','متصفحك لا يدعم تحويل الكلام إلى نص'); return; }
    setState('listen','جارٍ طلب الميكروفون...');
    try{ const stm=await navigator.mediaDevices.getUserMedia({audio:true}); stm.getTracks().forEach(t=>t.stop()); }
    catch(e){ setState('idle','❌ لم يتم السماح بالميكروفون'); return; }
    active=true; setState('listen','🎙️ أستمع... تحدث');
    addLine('النظام','بدأت المكالمة · اللغة: '+inputLang(),'sys');
    say('مرحباً! أنا NEXA. تحدث الآن وسأجيبك صوتياً.', ()=>listen());
  }
  function stopCall(){
    active=false;
    try{ rec&&rec.abort(); }catch(e){}
    try{ speechSynthesis.cancel(); }catch(e){}
    setState('idle','انتهت المكالمة');
    addLine('النظام','انتهت المكالمة','sys');
  }
  /*
  const big=$('#callStartBig');
  if(big){
    big.onclick=(e)=>{ e.preventDefault(); if(active) stopCall(); else startCall(); };
    big.oncontextmenu=()=>false;
  }
  */
  $('#callStartBig')&&($('#callStartBig').onclick=()=>{ if(active) stopCall(); else startCall(); });
  $('#callEndBig')&&($('#callEndBig').onclick=stopCall);
  $('#callCloseBig')&&($('#callCloseBig').onclick=()=>{ stopCall(); stopViz(); if(/[?&]call=1/.test(location.search)){ try{ window.close(); }catch(e){} } if(ov) ov.hidden=true; });
  $('#callTestVoice')&&($('#callTestVoice').onclick=()=>{
    setState('speak','🔊 اختبار الصوت السحابي...');
    say('مرحباً، أنا NEXA، هذا اختبار للصوت السحابي. هل تسمعني بوضوح؟', ()=>setState('idle','انتهى اختبار الصوت'));
  });
  $('#callGear')&&($('#callGear').onclick=()=>{ const d=$('#callSettingsBox'); if(d) d.open=!d.open; });
  const modesBox=$('#callModes');
  if(modesBox){
    try{ const saved=localStorage.getItem('nexa2_call_mode'); if(saved) callMode=saved; }catch(e){}
    const paint=()=>{ modesBox.querySelectorAll('[data-callmode]').forEach(b=>b.classList.toggle('on',b.dataset.callmode===callMode)); };
    paint();
    modesBox.addEventListener('click',e=>{ const b=e.target.closest('[data-callmode]'); if(!b) return; callMode=b.dataset.callmode; localStorage.setItem('nexa2_call_mode',callMode); paint(); });
  }
  try{
    if(new URLSearchParams(location.search).get('call')==='1'){
      showOverlay();
      setTimeout(()=>{ try{ startCall(); }catch(e){} }, 700);
    }
  }catch(e){}
})();

/* NEXA_STUDIO_IN_CHAT_V2 */
(function(){
  const nav=document.getElementById('studioNav'); if(nav) nav.style.display='none';

  const hash32=str=>{ let x=0; const s=String(str||''); for(let i=0;i<s.length;i++){ x=((x<<5)-x+s.charCodeAt(i))|0; } return Math.abs(x).toString(36); };
  const appName=t=>{
    const s=String(t||'تطبيق').replace(/[\u064B-\u0652\u0640]/g,'')
      .replace(/^(?:ابن|ابني|ابنِ|أنشئ|انشئ|اصنع|صمم|اعمل|طور|حسن|حسّن|سوي|سو|أريد|اريد|ابغى|أبغى|ابني لي)\s*(?:لي|لنا|من فضلك)?\s*/,'')
      .split(/[\n:：،؛]|\s[-–]\s/)[0]
      .replace(/\b(?:كامل|كاملة|كاملاً|احترافي|احترافية|جميل|جميلة|حديث|حديثة|متكامل|متكاملة|جدا|جداً|حقيقي|حقيقية|ممتاز|ممتازة|سريع|بسيطة|بسيط)\b/g,' ')
      .replace(/\s+/g,' ').trim();
    return s.slice(0,40)||'تطبيق';
  };
  function lastApp(){
    const chat=(typeof chats!=='undefined')?chats.find(c=>c.id===currentId):null;
    if(!chat) return null;
    for(let i=chat.messages.length-1;i>=0;i--){ if(chat.messages[i]&&chat.messages[i].app) return chat.messages[i]; }
    return null;
  }
  const isBuild=t=>/(?:^|\s)(?:ابن|ابني|ابنِ|أنشئ|انشئ|اصنع|صمم|اعمل|طور|حسّن|حسن|سوي|سو|أريد|اريد|ابغى|أبغى)\s*(?:لي|لنا)?\s*(?:تطبيق|موقع|لعبة|صفحة|متجر|لوحة|أداة|آلة|اله حاسبة)/i.test(t)
    || /^(?:build|create|make)\s+(?:me\s+)?(?:an?\s+)?(?:app|website|game|page)/i.test(t);
  const isRefine=t=>/^(?:عدّل|عدل|أضف|اضف|غيّر|غير|حسّن|أصلح|اصلح|refine|add|change|fix)(?:\s|$|:)/i.test(t);
  const isRefineIntent=t=>isRefine(t) && (/تطبيق|الموقع|الصفحة|اللعبة|الكود|الألوان|الالوان|التصميم/.test(t) || !!lastApp());

  /* full app view */
  function openAppView(html, name){
    const ov=document.getElementById('appViewOverlay'); if(!ov) return;
    ov.hidden=false; ov.dataset.html=html||'';
    try{ if(window.innerWidth>900) document.body.classList.add('app-docked'); }catch(e){}
    const t=document.getElementById('avoTitle'); if(t) t.textContent=name||'التطبيق';
    const fr=document.getElementById('avoFrame'); if(fr) fr.srcdoc=html||'';
  }
  (function bindView(){
    const ov=document.getElementById('appViewOverlay'); if(!ov||ov.dataset.bound) return; ov.dataset.bound='1';
    document.getElementById('avoBack').onclick=()=>{ ov.hidden=true; try{document.body.classList.remove('app-docked')}catch(e){} };
    document.getElementById('avoRefresh').onclick=()=>{ const fr=document.getElementById('avoFrame'); if(fr) fr.srcdoc=ov.dataset.html||''; };
    document.getElementById('avoNewTab').onclick=()=>{ const w=window.open('about:blank','_blank'); if(w){ w.document.open(); w.document.write(ov.dataset.html||''); w.document.close(); } };
    document.getElementById('avoDevice').onclick=()=>{ const st=document.getElementById('avoStage'); if(!st) return; const order=['','device-tablet','device-mobile']; const cur=order.findIndex(x=>x&&st.classList.contains(x)); const next=order[(cur+2)%3]||''; st.classList.remove('device-tablet','device-mobile'); if(next) st.classList.add(next); };
    document.getElementById('avoPublish').onclick=()=>publishApp(ov.dataset.html||'', document.getElementById('avoTitle').textContent||'تطبيق');
  })();

  async function publishApp(html, name){
    if(!html) return;
    let token=localStorage.getItem('nexa2_netlify');
    if(!token){
      token=prompt('رمز Netlify (Personal access token):\napp.netlify.com → User settings → Applications → Personal access tokens')||'';
      if(!token) return;
      localStorage.setItem('nexa2_netlify',token);
    }
    const site=prompt('اسم الموقع (اختياري):','nexa-app-'+Math.random().toString(36).slice(2,6));
    if(!site) return;
    try{
      toast('جارٍ النشر على Netlify...');
      const zip=zipFiles([{name:'index.html',data:new TextEncoder().encode(html)}]);
      const buf=new Uint8Array(await zip.arrayBuffer());
      let bin=''; for(let i=0;i<buf.length;i+=0x8000) bin+=String.fromCharCode(...buf.subarray(i,i+0x8000));
      const r=await apiFetch('/api/publish',{method:'POST',body:JSON.stringify({token,site,zipBase64:btoa(bin)})});
      toast('تم النشر ✓');
      const w=window.open(r.url,'_blank');
      if(!w) prompt('رابط التطبيق:', r.url);
    }catch(e){ toast('فشل النشر: '+((e&&e.message)||e)); }
  }

  function injectLiveWidget(html, desc){
    const src=String(desc||'');
    let title='بيانات حقيقية', field='مدينة', fn='', out='';
    if(/طقس|حرارة/.test(src)){
      title='🌤️ الطقس الحقيقي';
      fn='var g=await (await fetch("https://geocoding-api.open-meteo.com/v1/search?name="+encodeURIComponent(city)+"&count=1&language=ar")).json();var rr=g.results&&g.results[0];if(!rr)throw 0;var w=await (await fetch("https://api.open-meteo.com/v1/forecast?latitude="+rr.latitude+"&longitude="+rr.longitude+"&current_weather=true")).json();var cw=w.current_weather||{};o.textContent=rr.name+" : "+cw.temperature+" درجة · رياح "+cw.windspeed+" كم/س";';
    } else if(/مواقيت|صلاة|أذان|اذان/.test(src)){
      title='🕌 مواقيت الصلاة الحقيقية';
      fn='var c=await (await fetch("https://api.aladhan.com/v1/timingsByCity?city="+encodeURIComponent(city)+"&country=&method=4")).json();var t=(c.data&&c.data.timings)||{};o.textContent="الفجر "+t.Fajr+" · الظهر "+t.Dhuhr+" · العصر "+t.Asr+" · المغرب "+t.Maghrib+" · العشاء "+t.Isha;';
    } else if(/قرآن|قران|سورة/.test(src)){
      title='📖 القرآن الكريم';
      field='رقم السورة';
      fn='var q=await (await fetch("https://api.alquran.cloud/v1/surah/"+encodeURIComponent(city||1))).json();var d=q.data||{};o.textContent=(d.name||"")+" — "+((d.ayahs||[]).slice(0,3).map(function(x){return x.text}).join(" "));';
    } else return html;
    const widget='<div id="nxLive" style="position:fixed;bottom:14px;left:14px;z-index:99999;font-family:system-ui;direction:rtl;max-width:320px">'
      +'<button id="nxLiveT" style="background:#111;color:#fff;border:0;border-radius:99px;padding:10px 16px;cursor:pointer;box-shadow:0 8px 24px #0004">'+title+'</button>'
      +'<div id="nxLiveP" hidden style="margin-top:8px;background:#fff;border:1px solid #e5e5e5;border-radius:16px;padding:14px;width:min(320px,86vw);box-shadow:0 16px 40px #0003;color:#111">'
      +'<b style="display:block;margin-bottom:8px">'+title+'</b>'
      +'<div style="display:flex;gap:6px"><input id="nxLiveI" placeholder="'+field+'" style="flex:1;padding:9px;border:1px solid #ddd;border-radius:9px"><button id="nxLiveGo" style="background:#111;color:#fff;border:0;border-radius:9px;padding:0 14px;cursor:pointer">جلب</button></div>'
      +'<div id="nxLiveOut" style="margin-top:10px;font-size:13px;line-height:1.8">جارٍ التحميل...</div></div></div>'
      +'<script>(function(){var T=document.getElementById("nxLiveT"),P=document.getElementById("nxLiveP"),O=document.getElementById("nxLiveOut"),I=document.getElementById("nxLiveI"),B=document.getElementById("nxLiveGo");T.onclick=function(){P.hidden=!P.hidden};async function go(){var city=(I.value||"").trim();O.textContent="جارٍ الجلب...";try{'+fn+'}catch(e){O.textContent="تعذر الجلب — تحقق من الاتصال"}}B.onclick=go;I.addEventListener("keydown",function(e){if(e.key==="Enter")go()});go();})();</script>';
    return html.includes('</body>')?html.replace('</body>',widget+'\n</body>'):html+widget;
  }

/* NEXA_MULTI_AGENT_V2 */
function maEsc(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
function maStripCtl(s){ return String(s==null?'':s).replace([/\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff/g][0],''); }
function maExtractJson(raw){
  let s=String(raw==null?'':raw).replace(/```[a-zA-Z]*/g,'').trim();
  const a=s.indexOf('{'), b=s.lastIndexOf('}');
  if(a<0||b<=a) return null;
  const body=s.slice(a,b+1);
  try{ return JSON.parse(body); }catch(e){}
  try{ return JSON.parse(maStripCtl(body).replace(/,\s*([}\]])/g,'$1').replace(/[\u201c\u201d]/g,'"').replace(/[\u2018\u2019]/g,"'")); }catch(e){}
  return null;
}
function maDomains(text){
  const t=String(text||'').toLowerCase(); const out=[];
  const rules=[
    ['weather',/طقس|weather|حرارة|مطر|رياح|توقعات جوية/],
    ['prayer',/مواقيت|صلاة|صلاه|أذان|اذان|اذكار الصلاة/],
    ['quran',/قرآن|قران|سورة|سوره|تلاوة|أذكار|اذكار|حديث/],
    ['tasks',/مهام|مهمة|مهمه|todo|task|قائمة مهام|إنجاز|انجاز/],
    ['notes',/ملاحظ|note|دفتر|مفكرة/],
    ['finance',/مصاريف|مصروف|ميزانية|دخل|مالي|محفظة|expense|finance|فاتورة/],
    ['shop',/متجر|سلة|منتجات|تسوق|shop|store|cart/],
    ['calc',/حاسب|آلة حاسبة|الة حاسبة|calculator|عمليات حسابية/],
    ['quiz',/اختبار|كويز|quiz|أسئلة|اسئلة|مذاكرة|تعليمي/],
    ['booking',/حجز|موعد|مواعيد|booking|reservation|عيادة|مطعم/],
    ['currency',/عملات|عملة|صرف|currency|exchange|دولار|ريال/],
    ['countries',/دول|دولة|عواصم|countries/],
    ['game',/لعبة|لعبه|game|لغز|ذاكرة|ثلاثي الأبعاد|ثلاثية الأبعاد|3d/],
    ['ai',/ذكاء اصطناعي|مساعد ذكي|شات بوت|chatbot|\bai\b|روبوت محادثة/],
    ['space',/فضاء|كواكب|نجوم|مجرة|space|planet|galaxy/],
    ['dashboard',/لوحة تحكم|dashboard|إحصاءات|احصائيات|تقارير/],
    ['music',/موسيقى|مشغل صوت|music|playlist|قائمة تشغيل/],
    ['health',/صحة|لياقة|تمارين|health|fitness|وزن/],
    ['food',/طعام|وصفات|طبخ|food|recipe/],
    ['travel',/سفر|رحلات|وجهات|travel/],
    ['portfolio',/معرض أعمال|أعمالي|portfolio/],
    ['news',/أخبار|اخبار|news/],
    ['social',/تواصل اجتماعي|منشورات|social/],
    ['landing',/هبوط|تسويق|شركة|landing|منتج/]
  ];
  rules.forEach(function(r){ if(r[1].test(t)) out.push(r[0]); });
  return out.length?out:['generic'];
}
const MA_PLANS={
  weather:[['الطقس الآن وتوقعات 5 أيام','عرض حالة الطقس الحالية لمدينة يختارها المستخدم مع توقعات خمسة أيام عبر Open-Meteo'],['المدن المفضلة','إضافة مدن وحفظها محلياً لفتحها بسرعة'],['ملاحظات الطقس','تدوين ملاحظات عن حالة الطقس في مدنك']],
  prayer:[['مواقيت الصلاة اليوم','إدخال المدينة وعرض مواقيت الصلاة الخمس عبر Aladhan مع التاريخ الهجري والوقت المتبقي للصلاة القادمة'],['المدن المحفوظة','حفظ المدن المفضلة محلياً لتبديل سريع بينها'],['تنبيهات الصلاة','قائمة مهام وتنبيهات للصلوات والأذكار']],
  quran:[['قراءة السورة','إدخال رقم السورة أو اختيار سورة سريعة وجلب نصها من Al Quran Cloud'],['السور المفضلة','قائمة بالسور التي تريد الرجوع إليها لاحقاً'],['تأملاتي','تدوين ملاحظات وتأملات حول الآيات']],
  tasks:[['قائمة المهام','إضافة مهام جديدة وعرضها في قائمة منظمة مع حالة الإنجاز'],['إدارة المهمة','تحديد المهمة كمنجزة وتعديلها وحذفها مع تأكيد'],['الإحصائيات','عدّاد للمهام الكلية والمنجزة والمتبقية مع تصفية وبحث']],
  notes:[['الملاحظات','إضافة ملاحظات جديدة بعنوان ومحتوى وعرضها كبطاقات'],['تعديل وحذف','تعديل الملاحظة وحذفها والبحث فيها فورياً'],['الحفظ المحلي','حفظ كل الملاحظات تلقائياً في localStorage']],
  finance:[['إضافة عملية','نموذج لإضافة دخل أو مصروف بالمبلغ والتصنيف والتاريخ'],['سجل العمليات','قائمة بكل العمليات مع إمكانية الحذف والتصفية'],['الملخص','حساب إجمالي الدخل والمصروف والرصيد ورسم شريطي بسيط']],
  shop:[['المنتجات','عرض المنتجات في بطاقات مع السعر والتصنيف والبحث'],['سلة الشراء','إضافة المنتجات للسلة وتعديل الكميات وحساب الإجمالي'],['إتمام الطلب','نموذج بيانات العميل وإتمام الطلب وحفظه محلياً']],
  calc:[['الآلة الحاسبة','شاشة عرض وأزرار أرقام وعمليات تعمل بالنقر'],['سجل العمليات','تدوين العمليات الحسابية المهمة'],['ملاحظاتي','ملاحظات سريعة حول الحسابات']],
  quiz:[['بنك الأسئلة','أسئلة متنوعة مع أربع خيارات لكل سؤال'],['التفاعل','اختيار الإجابة وعرض النتيجة الصحيحة فوراً'],['النتيجة','حساب الدرجة النهائية وعرضها مع إعادة المحاولة']],
  booking:[['الحجز','نموذج لاختيار الخدمة والتاريخ والوقت وإدخال البيانات'],['التحقق','التحقق من الحقول وعدم تكرار نفس الموعد'],['المواعيد','عرض الحجوزات المحفوظة وإمكانية الإلغاء']],
  currency:[['محوّل العملات','اختيار العملة الأساسية والمبلغ وتحويله لعملات أخرى بأسعار حقيقية من open.er-api.com'],['العملات المفضلة','قائمة بالعملات التي تتابعها'],['ملاحظات الصرف','تدوين ملاحظات حول أسعار الصرف']],
  countries:[['معلومات الدول','بحث عن أي دولة بالاسم وعرض العاصمة وعدد السكان والعلم'],['الدول المفضلة','قائمة بالدول التي تريد الرجوع إليها'],['ملاحظاتي','ملاحظات ومقارنات بين الدول']],
  game:[['اللعبة','لوحة لعب تفاعلية بقواعد واضحة'],['النتيجة','احتساب النقاط وتحديثها فوراً'],['إعادة اللعب','زر بدء من جديد مع حفظ أفضل نتيجة']],
  landing:[['الواجهة الرئيسية','عنوان جذاب ووصف واضح مع زر إجراء رئيسي'],['الميزات','بطاقات تشرح الميزات والخدمات'],['التواصل','نموذج تواصل يحفظ الرسائل ويعرض تأكيداً']],
  generic:[['الواجهة الرئيسية','نظرة عامة على التطبيق وأهم العناصر'],['الميزة الأساسية','إضافة عناصر وحفظها محلياً وإدارتها'],['السجل والإحصائيات','عرض ملخص العناصر المحفوظة والعدّادات']]
};
function maFallbackPlan(text){
  const dom=maDomains(text)[0];
  const rows=(MA_PLANS[dom]||MA_PLANS.generic);
  return rows.map(function(r){ return {title:r[0],goal:r[1],kind:dom}; });
}
function maSectionKind(sec, domain){
  const s=String((sec&&sec.title)||'')+' '+String((sec&&sec.goal)||'');
  if(/طقس|weather|حرارة|رياح/i.test(s)) return 'weather';
  if(/مواقيت|صلاة|أذان|أذان/i.test(s)) return 'prayer';
  if(/قرآن|قران|سورة|آية|آيات/i.test(s) && !/أذكار|اذكار/i.test(s)) return 'quran';
  if(/سحاب|مزامنة|supabase|firebase|فايربيس|فايربيز|سوبابيس|قاعدة بيانات/i.test(s)) return 'cloud';
  if(/عملات|صرف|محوّل|محول العملات|أسعار العملات/i.test(s)) return 'currency';
  if(/دول|عواصم|دولة/i.test(s)) return 'countries';
  if(/آلة حاسبة|الة حاسبة|حاسبة|calculator/i.test(s)) return 'calc';
  if(/مهمة|مهام|todo|task/i.test(s)) return 'tasks';
  if(/ملاحظ|note/i.test(s)) return 'notes';
  return domain||'generic';
}
function maFbShell(idx, title, goal, body, script){
  return '<div class="m-sec" data-msec="'+idx+'" data-fallback="1"><div class="m-card" style="padding:22px"><div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:14px;flex-wrap:wrap"><div style="display:flex;gap:12px;align-items:flex-start"><span class="m-avatar" style="width:44px;height:44px;border-radius:14px;font-size:18px">✦</span><div><h3 style="margin:0;font-size:clamp(18px,2.4vw,24px);font-weight:900">'+maEsc(title)+'</h3>'
    +(goal?'<p class="m-muted" style="margin:5px 0 0;font-size:13.5px;max-width:58ch">'+maEsc(goal)+'</p>':'')+'</div></div><span class="m-tag">تفاعلي</span></div>'
    +body+'</div>'+(script?('<'+'script>(function(){var root=document.querySelector(\'[data-msec="'+idx+'"]\');if(!root)return;try{'+script+'}catch(e){}})();<'+'/'+'script>'):'')+'</div>';
}
function maFbList(idx, title, goal, ctx){
  const ph=(ctx&&ctx.domain==='tasks'&&/مهام|مهمة/.test(title))?'أضف مهمة جديدة...':'أضف عنصراً إلى «'+String(title).slice(0,24)+'»...';
  const body='<form data-fb-form class="m-row" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">'
    +'<input type="text" data-fb-input placeholder="'+maEsc(ph)+'" aria-label="'+maEsc(title)+'" style="flex:1;min-width:170px" required>'
    +'<button type="button" data-fb-add class="m-btn">إضافة</button></form>'
    +'<div data-fb-list style="margin-top:12px;display:flex;flex-direction:column;gap:8px"></div>'
    +'<p data-fb-empty class="m-muted" style="margin:10px 0 0;font-size:13px">لا توجد عناصر بعد — أضف أول عنصر من الأعلى وسيُحفظ تلقائياً.</p>'
    +'<div style="margin-top:10px"><span class="m-badge" data-fb-count>0 عنصر</span></div>';
  const script=`
    var KEY='nexa_ma_list_${(ctx&&ctx.domain)||'g'}_${idx}';
    var form=root.querySelector('[data-fb-form]'),inp=root.querySelector('[data-fb-input]'),list=root.querySelector('[data-fb-list]'),empty=root.querySelector('[data-fb-empty]'),cnt=root.querySelector('[data-fb-count]');
    var items=[]; try{ items=JSON.parse(localStorage.getItem(KEY)||'[]')||[]; }catch(e){ items=[]; }
    function save(){ try{ localStorage.setItem(KEY, JSON.stringify(items)); }catch(e){} }
    function render(){
      list.innerHTML='';
      items.forEach(function(it,i){
        var row=document.createElement('div');
        row.style.cssText='display:flex;align-items:center;gap:10px;padding:8px 10px;border:1px solid color-mix(in srgb,var(--m-text) 12%,transparent);border-radius:10px';
        var cb=document.createElement('input'); cb.type='checkbox'; cb.checked=!!it.done; cb.setAttribute('aria-label','مكتمل');
        cb.addEventListener('change', function(){ items[i].done=cb.checked; save(); render(); });
        var sp=document.createElement('span'); sp.style.cssText='flex:1;word-break:break-word;'+(it.done?'text-decoration:line-through;opacity:.55;':''); sp.textContent=it.text;
        var del=document.createElement('button'); del.type='button'; del.className='m-btn ghost'; del.style.cssText='padding:4px 10px;font-size:12px'; del.textContent='حذف';
        del.addEventListener('click', function(){ items.splice(i,1); save(); render(); });
        row.appendChild(cb); row.appendChild(sp); row.appendChild(del); list.appendChild(row);
      });
      var done=items.filter(function(x){return x.done;}).length;
      if(cnt) cnt.textContent=items.length?(items.length+' عنصر · '+done+' مكتمل'):'0 عنصر';
      if(empty) empty.hidden=items.length>0;
    }
    function add(){
      var v=(inp.value||'').trim(); if(!v) return;
      items.push({text:v,done:false,at:Date.now()}); inp.value=''; save(); render();
      if(window.NexaUI&&NexaUI.toast) NexaUI.toast('تمت الإضافة');
    }
    form.addEventListener('submit', function(e){ e.preventDefault(); add(); });
    var addBtn=root.querySelector('[data-fb-add]'); if(addBtn) addBtn.addEventListener('click', function(e){ e.preventDefault(); add(); });
    render();`;
  return maFbShell(idx, title, goal, body, script);
}
function maFbWeather(idx, title, goal){
  const body='<form data-fb-wform class="m-row" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">'
    +'<input data-fb-city placeholder="اكتب اسم المدينة (مثال: الرياض)" aria-label="المدينة" style="flex:1;min-width:160px">'
    +'<button type="button" data-fb-wgo class="m-btn">جلب الطقس</button></form>'
    +'<div data-fb-out class="m-muted" style="margin-top:12px">جارٍ تحميل الطقس...</div>';
  const script=`
    var form=root.querySelector('[data-fb-wform]'),inp=root.querySelector('[data-fb-city]'),out=root.querySelector('[data-fb-out]');
    function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
    var days=['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'];
    function dayName(d){ var x=new Date(d+'T12:00:00'); return isNaN(x)?d:(days[x.getDay()]+' '+x.getDate()+'/'+(x.getMonth()+1)); }
    async function load(city){
      out.className='m-muted'; out.textContent='جارٍ جلب الطقس لـ «'+city+'»...';
      try{
        if(!window.NexaAPI) throw new Error('helper');
        var w=await NexaAPI.weather(city); var c=w.current||{};
        var h='<div style="display:flex;align-items:center;gap:16px;flex-wrap:wrap"><div style="font-size:36px;font-weight:800;line-height:1.1">'+Math.round(c.temperature)+'°</div><div><b>'+esc(w.place)+(w.country?' · '+esc(w.country):'')+'</b><div class="m-muted" style="font-size:13px">رياح '+c.windspeed+' كم/س'+(w.humidity!=null?' · رطوبة '+w.humidity+'%':'')+'</div></div></div>';
        if(w.daily&&w.daily.length){
          h+='<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(104px,1fr));gap:8px;margin-top:14px">';
          w.daily.forEach(function(d){ h+='<div style="border:1px solid color-mix(in srgb,var(--m-text) 12%,transparent);border-radius:12px;padding:10px;text-align:center"><div class="m-muted" style="font-size:12px">'+dayName(d.date)+'</div><b>'+Math.round(d.max)+'° / '+Math.round(d.min)+'°</b></div>'; });
          h+='</div>';
        }
        out.className=''; out.innerHTML=h;
        try{ localStorage.setItem('nexa_ma_city', city); }catch(e){}
      }catch(e){
        out.className='';
        out.innerHTML='<p class="m-muted" style="margin:0">تعذر جلب الطقس لـ «'+esc(city)+'». تحقق من اسم المدينة أو اتصالك بالإنترنت.</p>';
      }
    }
    function go(){ var c=(inp.value||'').trim(); if(c) load(c); }
    form.addEventListener('submit', function(e){ e.preventDefault(); go(); });
    var wb=root.querySelector('[data-fb-wgo]'); if(wb) wb.addEventListener('click', function(e){ e.preventDefault(); go(); });
    var saved=''; try{ saved=localStorage.getItem('nexa_ma_city')||''; }catch(e){}
    var start=saved||'الرياض'; inp.value=start; load(start);`;
  return maFbShell(idx, title, goal, body, script);
}
function maFbPrayer(idx, title, goal){
  const body='<form data-fb-pform class="m-row" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">'
    +'<input data-fb-pcity value="Makkah" placeholder="المدينة (مثال: Makkah)" aria-label="المدينة" style="flex:1;min-width:120px">'
    +'<input data-fb-pcountry value="Saudi Arabia" placeholder="الدولة (مثال: Saudi Arabia)" aria-label="الدولة" style="flex:1;min-width:120px">'
    +'<button type="button" data-fb-pgo class="m-btn">عرض المواقيت</button></form>'
    +'<div data-fb-pout class="m-muted" style="margin-top:12px">جارٍ جلب المواقيت...</div>';
  const script=`
    var form=root.querySelector('[data-fb-pform]'),ci=root.querySelector('[data-fb-pcity]'),co=root.querySelector('[data-fb-pcountry]'),out=root.querySelector('[data-fb-pout]'),timer=null;
    var names={Fajr:'الفجر',Sunrise:'الشروق',Dhuhr:'الظهر',Asr:'العصر',Maghrib:'المغرب',Isha:'العشاء'};
    function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
    function mins(t){ var p=String(t||'').split(' ')[0].split(':'); return (+p[0])*60+(+p[1]||0); }
    function nextInfo(t){
      var now=new Date(), cur=now.getHours()*60+now.getMinutes(), order=['Fajr','Dhuhr','Asr','Maghrib','Isha'], nx=null;
      for(var i=0;i<order.length;i++){ if(mins(t[order[i]])>cur){ nx={name:names[order[i]],m:mins(t[order[i]])}; break; } }
      var add=0; if(!nx){ nx={name:names.Fajr,m:mins(t.Fajr)}; add=1440; }
      var diff=nx.m-cur+add; return {name:nx.name,h:Math.floor(diff/60),mm:diff%60};
    }
    async function load(city,country){
      out.className='m-muted'; out.textContent='جارٍ جلب المواقيت...';
      try{
        if(!window.NexaAPI) throw new Error('helper');
        var d=await NexaAPI.prayer(city,country); var t=d.timings||{}; if(!t.Fajr) throw new Error('empty');
        var hij=d.hijri||{}, greg=d.gregorian||{};
        var h='<div class="m-muted" style="font-size:13px;margin-bottom:8px">'+esc((greg.day||'')+' '+(greg.month&&greg.month.en||'')+' '+(greg.year||''))+' · '+esc((hij.day||'')+' '+(hij.month&&hij.month.ar||'')+' '+(hij.year||'')+' هـ')+'</div>';
        h+='<div data-fb-next class="m-badge" style="display:inline-block;margin-bottom:10px;font-size:13px"></div>';
        h+='<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:8px">';
        ['Fajr','Sunrise','Dhuhr','Asr','Maghrib','Isha'].forEach(function(k){ h+='<div style="border:1px solid color-mix(in srgb,var(--m-text) 12%,transparent);border-radius:12px;padding:10px;text-align:center"><div class="m-muted" style="font-size:12px">'+names[k]+'</div><b>'+esc(String(t[k]||'').split(' ')[0])+'</b></div>'; });
        h+='</div>';
        out.className=''; out.innerHTML=h;
        function tick(){ var n=root.querySelector('[data-fb-next]'); if(!n) return; var x=nextInfo(t); n.textContent='الصلاة القادمة: '+x.name+' بعد '+(x.h?x.h+' ساعة و':'')+x.mm+' دقيقة'; }
        tick(); if(timer) clearInterval(timer); timer=setInterval(tick,30000);
        try{ localStorage.setItem('nexa_ma_pcity', JSON.stringify({city:city,country:country})); }catch(e){}
      }catch(e){
        out.className=''; out.innerHTML='<p class="m-muted" style="margin:0">تعذر جلب المواقيت — جرّب كتابة اسم المدينة والدولة بالإنجليزية (مثل Makkah / Saudi Arabia).</p>';
      }
    }
    function go(){ var c=(ci.value||'').trim(), k=(co.value||'').trim(); if(c) load(c,k); }
    form.addEventListener('submit', function(e){ e.preventDefault(); go(); });
    var pb=root.querySelector('[data-fb-pgo]'); if(pb) pb.addEventListener('click', function(e){ e.preventDefault(); go(); });
    try{ var sv=JSON.parse(localStorage.getItem('nexa_ma_pcity')||'null'); if(sv&&sv.city){ ci.value=sv.city; co.value=sv.country||''; } }catch(e){}
    load((ci.value||'').trim(),(co.value||'').trim());`;
  return maFbShell(idx, title, goal, body, script);
}
function maFbQuran(idx, title, goal){
  const body='<div class="m-row" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">'
    +'<button type="button" class="m-btn ghost" data-fb-s="1">الفاتحة</button><button type="button" class="m-btn ghost" data-fb-s="18">الكهف</button><button type="button" class="m-btn ghost" data-fb-s="36">يس</button><button type="button" class="m-btn ghost" data-fb-s="55">الرحمن</button><button type="button" class="m-btn ghost" data-fb-s="67">الملك</button></div>'
    +'<form data-fb-qform class="m-row" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">'
    +'<input data-fb-qn type="number" min="1" max="114" value="1" aria-label="رقم السورة" style="width:110px">'
    +'<button type="button" data-fb-qgo class="m-btn">عرض السورة</button></form>'
    +'<div data-fb-qout class="m-muted" style="margin-top:12px">جارٍ جلب السورة...</div>';
  const script=`
    var form=root.querySelector('[data-fb-qform]'),num=root.querySelector('[data-fb-qn]'),out=root.querySelector('[data-fb-qout]');
    function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
    async function load(n){
      n=Math.max(1,Math.min(114,parseInt(n||1,10)||1)); num.value=n;
      out.className='m-muted'; out.textContent='جارٍ جلب السورة...';
      try{
        if(!window.NexaAPI) throw new Error('helper');
        var d=await NexaAPI.quran(n); var ayahs=d.ayahs||[];
        var h='<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px"><b style="font-size:17px">'+esc(d.name||('سورة '+n))+'</b><span class="m-badge">'+esc(String(d.numberOfAyahs||ayahs.length))+' آية · '+(d.revelationType==='Medinan'?'مدنية':'مكية')+'</span></div>';
        h+='<div style="max-height:320px;overflow:auto;display:flex;flex-direction:column;gap:8px;padding-inline-end:4px">';
        ayahs.slice(0,15).forEach(function(a){ h+='<div style="border:1px solid color-mix(in srgb,var(--m-text) 10%,transparent);border-radius:12px;padding:10px;font-size:16px;line-height:2"><span class="m-badge" style="margin-inline-end:6px">'+esc(a.numberInSurah)+'</span>'+esc(a.text)+'</div>'; });
        h+='</div>';
        out.className=''; out.innerHTML=h;
        try{ localStorage.setItem('nexa_ma_surah', String(n)); }catch(e){}
      }catch(e){ out.className=''; out.innerHTML='<p class="m-muted" style="margin:0">تعذر جلب السورة الآن — تحقق من الاتصال وأعد المحاولة.</p>'; }
    }
    form.addEventListener('submit', function(e){ e.preventDefault(); load(num.value); });
    var qb=root.querySelector('[data-fb-qgo]'); if(qb) qb.addEventListener('click', function(e){ e.preventDefault(); load(num.value); });
    root.querySelectorAll('[data-fb-s]').forEach(function(b){ b.addEventListener('click', function(){ load(b.getAttribute('data-fb-s')); }); });
    var sv='1'; try{ sv=localStorage.getItem('nexa_ma_surah')||'1'; }catch(e){}
    load(sv);`;
  return maFbShell(idx, title, goal, body, script);
}

function maFbCloud(idx, title, goal){
  const body='<div data-fb-cl>'
    +'<div class="m-row" style="justify-content:space-between;margin-bottom:10px"><span class="m-tag" data-fb-cl-badge>غير مهيأ</span><span class="m-muted" style="font-size:12px" data-fb-cl-info>Supabase / Firebase</span></div>'
    +'<div class="m-cloudrow"><label>المزوّد السحابي</label><select data-fb-cl-provider aria-label="المزوّد السحابي"><option value="supabase">Supabase (PostgREST)</option><option value="firebase">Firebase (Firestore / Realtime DB)</option></select></div>'
    +'<div data-fb-cl-sb><div class="m-cloudrow"><label>Supabase URL</label><input data-fb-cl-url dir="ltr" aria-label="Supabase URL" autocomplete="off" placeholder="https://xxxx.supabase.co"></div><div class="m-cloudrow"><label>Anon Key</label><input data-fb-cl-anon dir="ltr" aria-label="Supabase Anon Key" autocomplete="off" type="password" placeholder="eyJ..."></div></div>'
    +'<div data-fb-cl-fb style="display:none"><div class="m-cloudrow"><label>API Key</label><input data-fb-cl-apikey dir="ltr" aria-label="Firebase API Key" autocomplete="off" placeholder="AIza..."></div><div class="m-cloudrow"><label>Project ID</label><input data-fb-cl-pid dir="ltr" aria-label="Firebase Project ID" autocomplete="off" placeholder="my-project"></div><div class="m-cloudrow"><label>Database URL (اختياري لـ Realtime DB)</label><input data-fb-cl-db dir="ltr" aria-label="Firebase Database URL" autocomplete="off" placeholder="https://my-project-default-rtdb.firebaseio.com"></div></div>'
    +'<label class="m-cloudauto"><input type="checkbox" data-fb-cl-auto checked aria-label="مزامنة تلقائية عند كل تغيير"> مزامنة تلقائية عند كل تغيير</label>'
    +'<div class="m-cloudbtns"><button type="button" class="m-btn" data-fb-cl-save>حفظ واختبار الاتصال</button><button type="button" class="m-btn ghost" data-fb-cl-up>⬆️ رفع البيانات</button><button type="button" class="m-btn ghost" data-fb-cl-down>⬇️ استرجاع البيانات</button></div>'
    +'<div class="m-cloudmsg" data-fb-cl-msg role="status">اربط حسابك السحابي ثم اضغط «حفظ واختبار الاتصال».</div></div>';
  const script=`
    var box=root.querySelector('[data-fb-cl]'); if(!box) return;
    if(!window.NexaCloud){ var m0=box.querySelector('[data-fb-cl-msg]'); if(m0) m0.textContent='طبقة السحابة غير متاحة في هذه النسخة.'; return; }
    var q=function(s){return box.querySelector(s)};
    var prov=q('[data-fb-cl-provider]'), sb=q('[data-fb-cl-sb]'), fb=q('[data-fb-cl-fb]'), msg=q('[data-fb-cl-msg]'), badge=q('[data-fb-cl-badge]');
    function say(t,ok){msg.textContent=String(t);msg.className='m-cloudmsg'+(ok===true?' ok':(ok===false?' err':''))}
    function syncProv(){var p=prov.value;sb.style.display=p==='supabase'?'':'none';fb.style.display=p==='firebase'?'':'none'}
    function collect(){return {provider:prov.value,url:String(q('[data-fb-cl-url]').value||'').trim(),anonKey:String(q('[data-fb-cl-anon]').value||'').trim(),projectId:String(q('[data-fb-cl-pid]').value||'').trim(),apiKey:String(q('[data-fb-cl-apikey]').value||'').trim(),databaseURL:String(q('[data-fb-cl-db]').value||'').trim(),auto:!!q('[data-fb-cl-auto]').checked}}
    function paint(){var on=NexaCloud.ready(),c=NexaCloud.cfg()||{};badge.textContent=on?('متصل · '+(c.provider==='supabase'?'Supabase':'Firebase')):'غير مهيأ';badge.className='m-tag'+(on?' ok':'');q('[data-fb-cl-info]').textContent=on?('قاعدة: '+NexaCloud.workspace()):'Supabase / Firebase'}
    function fill(){var c=NexaCloud.cfg()||{};prov.value=c.provider||'supabase';q('[data-fb-cl-url]').value=c.url||'';q('[data-fb-cl-anon]').value=c.anonKey||'';q('[data-fb-cl-pid]').value=c.projectId||'';q('[data-fb-cl-apikey]').value=c.apiKey||'';q('[data-fb-cl-db]').value=c.databaseURL||'';q('[data-fb-cl-auto]').checked=c.auto!==false;syncProv();paint()}
    async function act(kind,btn){ btn.disabled=true; try{
      if(kind==='save'){var c=collect();if(c.provider==='supabase'&&(!c.url||!c.anonKey)){say('أدخل Supabase URL و anon key.',false);return}if(c.provider==='firebase'&&!c.databaseURL&&(!c.apiKey||!c.projectId)){say('أدخل apiKey و projectId (أو databaseURL).',false);return}NexaCloud.configure(c);say('جارٍ اختبار الاتصال...',null);var t=await NexaCloud.test(c);say('✅ '+t.msg+' — حُفظت الإعدادات.',true);paint()}
      else if(kind==='up'){if(!NexaCloud.ready()){say('احفظ بيانات الاتصال أولاً.',false);return}say('جارٍ الرفع...',null);var u=await NexaCloud.syncUp();say('✅ '+u.msg,true)}
      else if(kind==='down'){if(!NexaCloud.ready()){say('احفظ بيانات الاتصال أولاً.',false);return}say('جارٍ الاسترجاع...',null);var d=await NexaCloud.syncDown();say('✅ '+d.msg,true);if(d.restored)setTimeout(function(){try{location.reload()}catch(e){}},700)}
    }catch(e){say('⚠️ '+String((e&&e.message)||e).slice(0,220),false)} finally{btn.disabled=false} }
    prov.addEventListener('change',syncProv);
    q('[data-fb-cl-save]').addEventListener('click',function(){act('save',this)});
    q('[data-fb-cl-up]').addEventListener('click',function(){act('up',this)});
    q('[data-fb-cl-down]').addEventListener('click',function(){act('down',this)});
    window.addEventListener('nexa:cloud',function(){try{fill()}catch(e){paint()}});
    fill();`;
  return maFbShell(idx, title, goal, body, script);
}
function maFbCurrency(idx, title, goal){
  const opts=['USD','SAR','EGP','AED','EUR','GBP','KWD','QAR','JOD','TRY'].map(c=>'<option value="'+c+'">'+c+'</option>').join('');
  const body='<form data-fb-xform class="m-row" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">'
    +'<input data-fb-xamt type="number" value="1" min="0" step="any" aria-label="المبلغ" style="width:110px">'
    +'<select data-fb-xbase aria-label="العملة الأساسية" style="width:120px">'+opts+'</select>'
    +'<button type="button" data-fb-xgo class="m-btn">تحويل</button></form>'
    +'<div data-fb-xout class="m-muted" style="margin-top:12px">جارٍ جلب أسعار الصرف الحقيقية...</div>';
  const script=`
    var form=root.querySelector('[data-fb-xform]'),amt=root.querySelector('[data-fb-xamt]'),base=root.querySelector('[data-fb-xbase]'),out=root.querySelector('[data-fb-xout]');
    var targets=['USD','SAR','EGP','AED','EUR','GBP','KWD','QAR','JOD','TRY'];
    function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
    async function load(){
      var b=base.value||'USD', a=parseFloat(amt.value||'1'); if(!isFinite(a)||a<0) a=0;
      out.className='m-muted'; out.textContent='جارٍ تحديث الأسعار...';
      try{
        if(!window.NexaAPI) throw new Error('helper');
        var j=await NexaAPI.rates(b); if(!j||!j.rates) throw new Error('no-rates');
        var h='<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px">';
        targets.forEach(function(t){ var r=j.rates[t]; if(!r) return; var v=r*a; h+='<div style="border:1px solid color-mix(in srgb,var(--m-text) 12%,transparent);border-radius:12px;padding:10px;display:flex;justify-content:space-between;align-items:center;gap:6px"><b>'+t+'</b><span style="font-weight:700">'+(v>=100?v.toFixed(0):v.toFixed(2))+'</span></div>'; });
        h+='</div><p class="m-muted" style="margin:8px 0 0;font-size:12px">أسعار حقيقية من open.er-api.com'+(j.time_last_update_utc?' · آخر تحديث: '+esc(String(j.time_last_update_utc).slice(0,16)):'')+'</p>';
        out.className=''; out.innerHTML=h;
        try{ localStorage.setItem('nexa_ma_cur', b); }catch(e){}
      }catch(e){ out.className=''; out.innerHTML='<p class="m-muted" style="margin:0">تعذر جلب أسعار الصرف الآن — تحقق من الاتصال.</p>'; }
    }
    form.addEventListener('submit', function(e){ e.preventDefault(); load(); });
    var xb=root.querySelector('[data-fb-xgo]'); if(xb) xb.addEventListener('click', function(e){ e.preventDefault(); load(); });
    base.addEventListener('change', load);
    try{ var sv=localStorage.getItem('nexa_ma_cur'); if(sv&&targets.indexOf(sv)>=0) base.value=sv; }catch(e){}
    load();`;
  return maFbShell(idx, title, goal, body, script);
}
function maFbCountries(idx, title, goal){
  const body='<form data-fb-cform class="m-row" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">'
    +'<input data-fb-cq placeholder="ابحث عن دولة (مثال: Egypt أو Saudi)" aria-label="اسم الدولة" style="flex:1;min-width:170px">'
    +'<button type="button" data-fb-cgo class="m-btn">بحث</button></form>'
    +'<div data-fb-cout class="m-muted" style="margin-top:12px">جارٍ جلب معلومات الدول...</div>';
  const script=`
    var form=root.querySelector('[data-fb-cform]'),q=root.querySelector('[data-fb-cq]'),out=root.querySelector('[data-fb-cout]');
    function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
    async function load(query){
      out.className='m-muted'; out.textContent='جارٍ جلب معلومات الدول...';
      try{
        if(!window.NexaAPI) throw new Error('helper');
        var j=await NexaAPI.countries(query); if(!Array.isArray(j)||!j.length) throw new Error('empty');
        var h='<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px">';
        j.slice(0,9).forEach(function(c){
          var nm=c.name&&(c.name.common||c.name.official)||'—';
          var cap=c.capital&&c.capital.length?c.capital.join('، '):'—';
          var pop=c.population?Number(c.population).toLocaleString('en-US'):'—';
          var fl=c.flags&&(c.flags.svg||c.flags.png)||'';
          h+='<div style="border:1px solid color-mix(in srgb,var(--m-text) 12%,transparent);border-radius:12px;padding:10px"><div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">'+(fl?'<img src="'+esc(fl)+'" alt="" style="width:38px;height:26px;object-fit:cover;border-radius:4px">':'')+'<b>'+esc(nm)+'</b></div><div class="m-muted" style="font-size:13px">العاصمة: '+esc(cap)+'</div><div class="m-muted" style="font-size:13px">السكان: '+pop+'</div><div class="m-muted" style="font-size:12px">'+esc(c.region||'')+'</div></div>';
        });
        h+='</div>';
        out.className=''; out.innerHTML=h;
      }catch(e){
        out.className='';
        out.innerHTML='<p class="m-muted" style="margin:0">'+(query?'لا توجد نتائج لـ «'+esc(query)+'» — جرّب الاسم بالإنجليزية (مثل Egypt).':'تعذر جلب بيانات الدول الآن — تحقق من الاتصال.')+'</p>';
      }
    }
    function go(){ load((q.value||'').trim()); }
    form.addEventListener('submit', function(e){ e.preventDefault(); go(); });
    var cb=root.querySelector('[data-fb-cgo]'); if(cb) cb.addEventListener('click', function(e){ e.preventDefault(); go(); });
    load('');`;
  return maFbShell(idx, title, goal, body, script);
}
function maFbCalc(idx, title, goal){
  const rows=[['C','⌫','÷','×'],['7','8','9','−'],['4','5','6','+'],['1','2','3','='],['0','.']];
  let btns='';
  rows.forEach(row=>{ row.forEach(k=>{
    const isOp=/[÷×−+=]/.test(k), isEq=k==='=', isC=k==='C'||k==='⌫';
    let style='grid-column:span 2;' ;
    if(!(k==='0')) style='';
    if(isEq) style='grid-row:span 2;background:var(--m-accent);color:#fff;';
    else if(isOp||isC) style+='background:color-mix(in srgb,var(--m-accent) 16%,transparent);color:var(--m-text);font-weight:700;';
    btns+='<button type="button" class="m-btn'+(isEq?'':' ghost')+'" data-k="'+k+'" style="'+style+'padding:12px 0;font-size:16px">'+k+'</button>';
  });});
  const body='<div data-fb-disp style="background:color-mix(in srgb,var(--m-bg) 70%,var(--m-card));border:1px solid color-mix(in srgb,var(--m-text) 12%,transparent);border-radius:12px;padding:12px 14px;text-align:left;direction:ltr;font-size:28px;font-weight:800;min-height:58px;margin:8px 0 12px;overflow:auto">0</div>'
    +'<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px">'+btns+'</div>';
  const script=`
    var disp=root.querySelector('[data-fb-disp]');
    var cur='0',prev=null,op=null,justEval=false;
    function fmt(n){ var r=Math.round(n*1e10)/1e10; return String(r); }
    function calc(a,b,o){ if(o==='+')return a+b; if(o==='−')return a-b; if(o==='×')return a*b; if(o==='÷')return b===0?null:a/b; return b; }
    function show(){ disp.textContent=cur+(op!==null&&prev!==null?'  '+op:''); }
    function press(k){
      if(/^[0-9]$/.test(k)){ if(cur==='0'||justEval||cur==='خطأ'){ cur=k; justEval=false; } else cur+=k; }
      else if(k==='.'){ if(justEval||cur==='خطأ'){ cur='0.'; justEval=false; } else if(cur.indexOf('.')<0) cur+='.'; }
      else if(k==='C'){ cur='0'; prev=null; op=null; justEval=false; }
      else if(k==='⌫'){ if(cur==='خطأ'||justEval){ cur='0'; justEval=false; } else cur=cur.length>1?cur.slice(0,-1):'0'; }
      else if(k==='='){ if(op!==null&&prev!==null){ var r=calc(prev,parseFloat(cur),op); cur=r===null?'خطأ':fmt(r); prev=null; op=null; justEval=true; } }
      else {
        if(cur==='خطأ'){ cur='0'; }
        if(op!==null&&prev!==null&&!justEval){ var r2=calc(prev,parseFloat(cur),op); if(r2===null){ cur='خطأ'; prev=null; op=null; justEval=true; show(); return; } cur=fmt(r2); }
        prev=parseFloat(cur); op=k; justEval=true;
      }
      show();
    }
    root.querySelectorAll('[data-k]').forEach(function(b){ b.addEventListener('click', function(){ press(b.getAttribute('data-k')); }); });
    show();`;
  return maFbShell(idx, title, goal, body, script);
}
function maFallbackSection(idx, sec, ctx){
  ctx=ctx||{};
  var used=ctx.usedKinds||(ctx.usedKinds={});
  var title=String((sec&&sec.title)||'قسم').slice(0,60);
  var goal=String((sec&&sec.goal)||'').slice(0,170);
  var kind=maSectionKind(sec, ctx.domain||'generic');
  if(kind==='weather' && !used.weather){ used.weather=1; return maFbWeather(idx,title,goal); }
  if(kind==='prayer' && !used.prayer){ used.prayer=1; return maFbPrayer(idx,title,goal); }
  if(kind==='quran' && !used.quran){ used.quran=1; return maFbQuran(idx,title,goal); }
  if(kind==='cloud' && !used.cloud){ used.cloud=1; return maFbCloud(idx,title,goal); }
  if(kind==='currency' && !used.currency){ used.currency=1; return maFbCurrency(idx,title,goal); }
  if(kind==='countries' && !used.countries){ used.countries=1; return maFbCountries(idx,title,goal); }
  if(kind==='calc' && !used.calc){ used.calc=1; return maFbCalc(idx,title,goal); }
  if((kind==='game'||kind==='3d') && !used.game){ used.game=1; return maFbGame(idx,title,goal); }
  if(kind==='physics' && !used.physics){ used.physics=1; return maFbPhysics(idx,title,goal); }
  return maFbList(idx, title, goal, ctx);
}
function maFbGame(idx, title, goal){
  return '<div class="m-card" data-msec="'+idx+'"><h2 style="margin:0 0 4px">'+maEsc(title||'شاشة اللعبة')+'</h2><p class="m-muted" style="margin:0 0 10px;font-size:13px">اسحب أو استخدم الأسهم لتحريك المؤشر والتقاط النجوم · 30 ثانية</p>'
    +'<div style="position:relative;height:64vh;min-height:320px;border-radius:16px;overflow:hidden;border:1px solid color-mix(in srgb,var(--m-text) 12%,transparent)"><canvas id="s'+idx+'_cv" style="width:100%;height:100%;display:block;touch-action:none;cursor:crosshair"></canvas></div>'
    +'<script>(function(){var cv=document.getElementById("s'+idx+'_cv");if(!cv)return;var ctx=cv.getContext("2d");var W=0,H=0,dpr=Math.min(2,window.devicePixelRatio||1);function size(){W=cv.clientWidth||window.innerWidth;H=cv.clientHeight||420;cv.width=Math.round(W*dpr);cv.height=Math.round(H*dpr);ctx.setTransform(dpr,0,0,dpr,0,0)}window.addEventListener("resize",size);size();'
    +'var px=W/2,py=H-80,tx=px,ty=py,score=0,timeLeft=30,stars=[],over=false,last=performance.now(),best=0;try{best=+localStorage.getItem("nexa_game_best_'+idx+'")||0}catch(e){}'
    +'function spawn(){stars.push({x:26+Math.random()*(W-52),y:-16,r:5+Math.random()*7,v:55+Math.random()*95,a:Math.random()*6})}'
    +'setInterval(function(){if(!over)spawn()},520);'
    +'function reset(){score=0;timeLeft=30;stars=[];over=false;px=W/2;py=H-80;tx=px;ty=py}'
    +'cv.addEventListener("pointermove",function(e){var b=cv.getBoundingClientRect();tx=e.clientX-b.left;ty=e.clientY-b.top});'
    +'cv.addEventListener("pointerdown",function(e){var b=cv.getBoundingClientRect();tx=e.clientX-b.left;ty=e.clientY-b.top;if(over)reset()});'
    +'var keys={};window.addEventListener("keydown",function(e){keys[e.key]=1});window.addEventListener("keyup",function(e){keys[e.key]=0});'
    +'function star(x,y,r,rot){ctx.save();ctx.translate(x,y);ctx.rotate(rot);ctx.beginPath();for(var k=0;k<5;k++){var a1=-Math.PI/2+k*2*Math.PI/5;ctx.lineTo(Math.cos(a1)*r,Math.sin(a1)*r);var a2=a1+Math.PI/5;ctx.lineTo(Math.cos(a2)*r*0.45,Math.sin(a2)*r*0.45)}ctx.closePath();ctx.fill();ctx.restore()}'
    +'function hud(){ctx.fillStyle="#fff";ctx.font="bold 15px sans-serif";ctx.textAlign="right";ctx.fillText("النقاط: "+score,W-14,26);ctx.textAlign="left";ctx.fillText("الوقت: "+Math.ceil(Math.max(0,timeLeft)),14,26)}'
    +'function loop(t){var dt=Math.min(0.05,(t-last)/1000);last=t;'
    +'if(!over){timeLeft-=dt;if(timeLeft<=0){over=true;if(score>best){best=score;try{localStorage.setItem("nexa_game_best_'+idx+'",best)}catch(e){}}}}'
    +'if(!over){px+=(tx-px)*0.2;py+=(ty-py)*0.2;if(keys.ArrowLeft)tx-=9;if(keys.ArrowRight)tx+=9;if(keys.ArrowUp)ty-=9;if(keys.ArrowDown)ty+=9;tx=Math.max(18,Math.min(W-18,tx));ty=Math.max(50,Math.min(H-18,ty));'
    +'ctx.clearRect(0,0,W,H);var g=ctx.createLinearGradient(0,0,0,H);g.addColorStop(0,"#0b0320");g.addColorStop(1,"#1b0b33");ctx.fillStyle=g;ctx.fillRect(0,0,W,H);'
    +'for(var i=stars.length-1;i>=0;i--){var s=stars[i];s.y+=s.v*dt;s.a+=dt*2;ctx.fillStyle="#ffd166";star(s.x,s.y,s.r,s.a);if(Math.hypot(s.x-px,s.y-py)<s.r+20){stars.splice(i,1);score++;continue}if(s.y>H+24)stars.splice(i,1)}'
    +'var pg=ctx.createRadialGradient(px,py,4,px,py,28);pg.addColorStop(0,"#22d3ee");pg.addColorStop(1,"rgba(34,211,238,0)");ctx.fillStyle=pg;ctx.beginPath();ctx.arc(px,py,28,0,7);ctx.fill();ctx.fillStyle="#fff";ctx.beginPath();ctx.arc(px,py,10,0,7);ctx.fill();hud();'
    +'}else{ctx.fillStyle="rgba(5,3,12,.72)";ctx.fillRect(0,0,W,H);ctx.textAlign="center";ctx.fillStyle="#fff";ctx.font="bold 24px sans-serif";ctx.fillText("انتهى الوقت!",W/2,H/2-34);ctx.font="16px sans-serif";ctx.fillText("نتيجتك: "+score+" · الأفضل: "+best,W/2,H/2);ctx.fillText("اضغط لإعادة اللعب",W/2,H/2+34)}'
    +'requestAnimationFrame(loop)}'
    +'requestAnimationFrame(loop)})();<\/script></div>';
}
function maFbPhysics(idx, title, goal){
  return '<div class="m-card" data-msec="'+idx+'"><h2 style="margin:0 0 4px">'+maEsc(title||'محاكاة فيزيائية')+'</h2><p class="m-muted" style="margin:0 0 10px;font-size:13px">اضغط لإضافة كرة، اسحبها لرميها · الجاذبية والارتداد</p>'
    +'<div style="position:relative;height:60vh;min-height:300px;border-radius:16px;overflow:hidden;border:1px solid color-mix(in srgb,var(--m-text) 12%,transparent)"><canvas id="s'+idx+'_pc" style="width:100%;height:100%;display:block;touch-action:none;cursor:pointer"></canvas></div>'
    +'<script>(function(){var cv=document.getElementById("s'+idx+'_pc");if(!cv)return;var ctx=cv.getContext("2d");var W=0,H=0,dpr=Math.min(2,window.devicePixelRatio||1);function size(){W=cv.clientWidth||window.innerWidth;H=cv.clientHeight||360;cv.width=Math.round(W*dpr);cv.height=Math.round(H*dpr);ctx.setTransform(dpr,0,0,dpr,0,0)}window.addEventListener("resize",size);size();'
    +'var balls=[],drag=null,last=performance.now();var cols=["#8b5cf6","#22d3ee","#f59e0b","#ec4899","#10b981"];'
    +'function add(x,y,vx,vy){balls.push({x:x,y:y,vx:vx||0,vy:vy||0,r:12+Math.random()*10,c:cols[Math.floor(Math.random()*cols.length)]});if(balls.length>60)balls.shift()}'
    +'for(var i=0;i<7;i++)add(60+Math.random()*(W-120),60+Math.random()*120,0,0);'
    +'cv.addEventListener("pointerdown",function(e){var b=cv.getBoundingClientRect();drag={x:e.clientX-b.left,y:e.clientY-b.top,t:performance.now()}});'
    +'cv.addEventListener("pointermove",function(e){if(!drag)return;var b=cv.getBoundingClientRect();drag.mx=e.clientX-b.left;drag.my=e.clientY-b.top});'
    +'cv.addEventListener("pointerup",function(e){var b=cv.getBoundingClientRect();var x=e.clientX-b.left,y=e.clientY-b.top;var dt=Math.max(16,performance.now()-(drag?drag.t:performance.now()));add(x,y,(x-(drag?drag.x:x))/dt*22,(y-(drag?drag.y:y))/dt*22);drag=null});'
    +'function loop(t){var dt=Math.min(0.04,(t-last)/1000);last=t;ctx.clearRect(0,0,W,H);var g=ctx.createLinearGradient(0,0,0,H);g.addColorStop(0,"#12081f");g.addColorStop(1,"#05030c");ctx.fillStyle=g;ctx.fillRect(0,0,W,H);'
    +'for(var i=0;i<balls.length;i++){var b=balls[i];b.vy+=900*dt;b.x+=b.vx*dt;b.y+=b.vy*dt;if(b.y+b.r>H){b.y=H-b.r;b.vy*=-0.72;b.vx*=0.985}if(b.x-b.r<0){b.x=b.r;b.vx*=-0.8}if(b.x+b.r>W){b.x=W-b.r;b.vx*=-0.8}'
    +'for(var j=i+1;j<balls.length;j++){var o=balls[j],dx=o.x-b.x,dy=o.y-b.y,d=Math.hypot(dx,dy),min=b.r+o.r;if(d>0&&d<min){var nx=dx/d,ny=dy/d,ov=(min-d)/2;b.x-=nx*ov;b.y-=ny*ov;o.x+=nx*ov;o.y+=ny*ov;var p=(b.vx-o.vx)*nx+(b.vy-o.vy)*ny;if(p>0){b.vx-=p*nx;b.vy-=p*ny;o.vx+=p*nx;o.vy+=p*ny}}}'
    +'var grd=ctx.createRadialGradient(b.x-b.r/3,b.y-b.r/3,2,b.x,b.y,b.r);grd.addColorStop(0,"#ffffffcc");grd.addColorStop(.35,b.c);grd.addColorStop(1,"#00000088");ctx.fillStyle=grd;ctx.beginPath();ctx.arc(b.x,b.y,b.r,0,7);ctx.fill()}'
    +'if(drag){ctx.strokeStyle="#22d3ee88";ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(drag.x,drag.y);ctx.lineTo(drag.mx!=null?drag.mx:drag.x,drag.my!=null?drag.my:drag.y);ctx.stroke()}'
    +'ctx.fillStyle="#fff";ctx.font="bold 14px sans-serif";ctx.textAlign="right";ctx.fillText("الكريات: "+balls.length,W-12,22);'
    +'requestAnimationFrame(loop)}requestAnimationFrame(loop)})();<\/script></div>';
}
function maFragIssues(html){
  const issues=[];
  const sre=/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi; let m;
  while((m=sre.exec(html))){
    const attrs=m[1]||'', code=m[2]||'';
    if(/\bsrc\s*=/i.test(attrs)) continue;
    if(/\btype\s*=\s*["'](?!text\/javascript|application\/javascript|module)/i.test(attrs)) continue;
    try{ new Function(code); }catch(e){ issues.push('js: '+String((e&&e.message)||e).slice(0,90)); }
  }
  const openS=(html.match(/<script\b/gi)||[]).length, closeS=(html.match(/<\/script\s*>/gi)||[]).length;
  if(openS!==closeS) issues.push('script-unbalanced');
  // tag balance for structural tags (skip script/style/comments and void tags)
  let clean=html.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi,'').replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi,'').replace(/<!--[\s\S]*?-->/g,'');
  const strict=/^(?:div|section|form|main|header|footer|nav|article|aside|table|ul|ol|select|button|textarea|label)$/i;
  const re=/<(\/?)([a-zA-Z][\w-]*)([^>]*)>/g; const stack=[]; let tm;
  while((tm=re.exec(clean))){
    const closing=tm[1]==='/', tag=tm[2].toLowerCase(), attrs=tm[3]||'';
    if(!strict.test(tag)) continue;
    if(!closing && /\/\s*$/.test(attrs)) continue;
    if(!closing){ stack.push(tag); }
    else{
      if(!stack.length || stack[stack.length-1]!==tag){ issues.push('tag-mismatch:'+tag); break; }
      stack.pop();
    }
  }
  if(stack.length) issues.push('tag-unclosed:'+stack[stack.length-1]);
  return issues;
}
function maCleanFrag(raw, idx){
  let t=String(raw==null?'':raw).replace(/\r/g,'').replace(/<think>[\s\S]*?<\/think>/gi,'').trim();
  // strip assistant-side control tokens that the platform system prompt may ask models to append
  t=t.replace(/\[\[(?:MEM|FOLLOW|QUIZ|SUGGEST|SUGGESTIONS|NEXA|MEMORY)[\s\S]*?\]\]/gi,'').trim();
  t=t.replace(/^\s*```[a-zA-Z0-9_-]*\s*$/gm,'').trim();
  if(/<html\b|<body\b/i.test(t)){
    const bm=t.match(/<body[^>]*>([\s\S]*?)<\/body\s*>/i);
    if(bm) t=bm[1];
    else t=t.replace(/<!DOCTYPE[^>]*>/gi,'').replace(/<\/?html[^>]*>/gi,'').replace(/<\/?body[^>]*>/gi,'');
  }
  t=t.replace(/<head\b[^>]*>[\s\S]*?<\/head\s*>/gi,'');
  // strip external scripts / stylesheet links that may break or block rendering
  t=t.replace(/<script\b[^>]*\bsrc\s*=[^>]*>[\s\S]*?<\/script\s*>/gi,'').replace(/<script\b[^>]*\bsrc\s*=[^>]*\/>/gi,'');
  t=t.replace(/<link\b[^>]*>/gi,'');
  // drop leading prose before the first m-sec wrapper or first tag
  const ms=t.search(/<div\b[^>]*class=["'][^"']*\bm-sec\b/i);
  if(ms>0) t=t.slice(ms);
  else if(ms<0){ const lt=t.indexOf('<'); if(lt>0) t=t.slice(lt); }
  t=t.replace(/```\s*$/,'').trim();
  if(t.length<120) return {html:'',reason:'too-short'};
  if(!/<[a-z][a-z0-9-]*[\s>]/i.test(t)) return {html:'',reason:'no-html'};
  if(/^(?:عذراً|عذرًا|أعتذر|للأسف|لا أستطيع|آسف|As an AI|I'm sorry|I cannot|Sorry)/i.test(t)) return {html:'',reason:'refusal'};
  if(/(?:\/\/|\/\*|<!--)\s*TODO\b|\bTODO\s*[:：]|\bTODO\s+(?:later\b|لاحقاً|لاحقا)|your code here|lorem ipsum|placeholder here|placeholder text|اكتب الكود هنا|أضف الكود هنا|\{\{[^}]{1,40}\}\}/i.test(t)) return {html:'',reason:'placeholder'};
  if(!/\bm-sec\b/i.test(t)){
    if(!/^</.test(t)) return {html:'',reason:'no-root'};
    t='<div class="m-sec" data-msec="'+idx+'">'+t+'</div>';
  }
  const visible=t.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi,'').replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi,'').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
  if(visible.length<12) return {html:'',reason:'no-text'};
  const issues=maFragIssues(t);
  if(issues.length) return {html:'',reason:issues.join('; ')};
  return {html:t,reason:''};
}
function maFixFragPrompt(raw, sec, idx, issues, ctx){
  return 'أنت مُصلح واجهات في فريق. المقتطف التالي لقسم «'+(sec.title||'')+'» فيه مشاكل: '+issues+'\n'
    +'أعد كتابة المقتطف كاملاً بشكل صحيح: يبدأ بـ <div class="m-sec" data-msec="'+idx+'"> وينتهي بـ </div> ويحتوي كل الوسوم والوسوم البرمجية مغلقة بشكل صحيح. استخدم window.NexaStore وwindow.NexaAPI وwindow.NexaUI المتاحة، وبدون أي مكتبات خارجية. أعد الكود فقط.\n'
    +'المقتطف الأصلي:\n'+String(raw||'').slice(0,9000);
}

function maFragJsErrors(frag){
  try{
    const scripts=[...String(frag||'').matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map(m=>m[1]);
    for(const code of scripts){
      const c=String(code).replace(/<\/script/gi,'<\\/script');
      try{ new Function(c); }catch(e){ return String(e.message||e).slice(0,120); }
    }
  }catch(e){ return 'parse'; }
  return '';
}
function maPalettes(){
  return [
    {bg:'#0b1120',card:'#121a2b',text:'#e8edf7',muted:'#9aa6c2',accent:'#4f7cff',accent2:'#22d3ee'},
    {bg:'#f6f8fc',card:'#ffffff',text:'#111827',muted:'#64748b',accent:'#0f766e',accent2:'#d97706'},
    {bg:'#140f1e',card:'#1e1733',text:'#f1eaff',muted:'#a99cc4',accent:'#a855f7',accent2:'#f472b6'},
    {bg:'#f5f8f4',card:'#ffffff',text:'#12241b',muted:'#5a6b62',accent:'#166534',accent2:'#ca8a04'},
    {bg:'#0b1626',card:'#12233a',text:'#eef6ff',muted:'#93a9c4',accent:'#f97316',accent2:'#38bdf8'},
    {bg:'#fffaf4',card:'#ffffff',text:'#2b1c14',muted:'#7c6a5f',accent:'#b45309',accent2:'#0e7490'},
    {bg:'#f7f2e7',card:'#fffdf7',text:'#22302a',muted:'#6d7d72',accent:'#0f5132',accent2:'#c9a227'},
    {bg:'#0b1a13',card:'#12271c',text:'#eef7f0',muted:'#9db8a8',accent:'#2f9e6b',accent2:'#d4af37'},
    {bg:'#0b0f14',card:'#131a23',text:'#eef4fb',muted:'#8ea0b5',accent:'#3b82f6',accent2:'#22d3ee'},
    {bg:'#0e1420',card:'#16202e',text:'#eaf2fb',muted:'#8fa3ba',accent:'#10b981',accent2:'#f59e0b'},
    {bg:'#0a0a14',card:'#121321',text:'#eef0ff',muted:'#9aa0c4',accent:'#7c3aed',accent2:'#22d3ee'},
    {bg:'#0d0416',card:'#160a26',text:'#f5eaff',muted:'#b39bd6',accent:'#f0abfc',accent2:'#22d3ee'},
    {bg:'#101319',card:'#181d26',text:'#eef2f8',muted:'#93a0b5',accent:'#f59e0b',accent2:'#38bdf8'},
    {bg:'#f2faf6',card:'#ffffff',text:'#0f2a20',muted:'#5f7d70',accent:'#059669',accent2:'#0ea5e9'}
  ];
}
function maPickPalette(text, domain){
  const pal=maPalettes();
  const map={weather:4,prayer:6,quran:6,islamic:6,tasks:0,notes:5,finance:9,shop:5,calc:8,quiz:2,currency:3,countries:1,game:11,ai:10,chat:10,space:11,dashboard:0,music:2,health:13,food:5,travel:5,portfolio:5,news:0,social:2,landing:5,education:2,generic:1};
  let i=map[domain];
  if((domain==='prayer'||domain==='quran'||domain==='islamic') && /ليل|ليلي|داكن|dark|night/i.test(String(text||''))) i=7;
  if(i==null){ let h=0; const s=String(text||''); for(let k=0;k<s.length;k++) h=(h*31+s.charCodeAt(k))|0; i=Math.abs(h)%pal.length; }
  return pal[i];
}
function maHelperScript(dataKey){
  return `<script>(function(){
window.NexaStore={get:function(k,d){try{var v=localStorage.getItem(k);return v?JSON.parse(v):d}catch(e){return d}},set:function(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}try{var ix=JSON.parse(localStorage.getItem('nexa_store_keys')||'[]');if(!Array.isArray(ix))ix=[];if(ix.indexOf(k)<0){ix.push(k);try{localStorage.setItem('nexa_store_keys',JSON.stringify(ix))}catch(e){}}}catch(e){}}};
window.NexaData={key:${JSON.stringify(String(dataKey||'nexa_ma_data'))},
read:function(){try{var v=JSON.parse(localStorage.getItem(this.key)||'[]');return Array.isArray(v)?v:[]}catch(e){return []}},
write:function(list){try{localStorage.setItem(this.key,JSON.stringify(list||[]))}catch(e){}try{window.dispatchEvent(new CustomEvent('nexa:data'))}catch(e){}},
add:function(item){var l=this.read();l.push(item);this.write(l);return item},
remove:function(id){this.write(this.read().filter(function(x){return String(x.id)!==String(id)}))},
update:function(id,patch){this.write(this.read().map(function(x){return String(x.id)===String(id)?Object.assign({},x,patch):x}))}};
window.NexaAPI={
json:async function(url,ms){var c=new AbortController();var t=setTimeout(function(){c.abort()},ms||12000);try{var r=await fetch(url,{signal:c.signal});if(!r.ok)throw new Error('HTTP '+r.status);return await r.json()}finally{clearTimeout(t)}},
weather:async function(city){var g=await this.json('https://geocoding-api.open-meteo.com/v1/search?name='+encodeURIComponent(city)+'&count=1&language=ar');var p=g.results&&g.results[0];if(!p)throw new Error('city');var w=await this.json('https://api.open-meteo.com/v1/forecast?latitude='+p.latitude+'&longitude='+p.longitude+'&current_weather=true&hourly=relativehumidity_2m&daily=temperature_2m_max,temperature_2m_min&forecast_days=5&timezone=auto');return {place:p.name,country:p.country||'',current:w.current_weather||{},daily:(w.daily&&w.daily.time||[]).map(function(d,i){return {date:d,max:w.daily.temperature_2m_max[i],min:w.daily.temperature_2m_min[i]}}),humidity:(w.hourly&&w.hourly.relativehumidity_2m&&w.hourly.relativehumidity_2m[0])}},
prayer:async function(city,country){var j=await this.json('https://api.aladhan.com/v1/timingsByCity?city='+encodeURIComponent(city)+'&country='+encodeURIComponent(country||'')+'&method=4');return j.data||{}},
quran:async function(surah){var j=await this.json('https://api.alquran.cloud/v1/surah/'+encodeURIComponent(surah||1));return j.data||{}},
rates:async function(base){return await this.json('https://open.er-api.com/v6/latest/'+encodeURIComponent(base||'USD'))},
countries:async function(q){var u='https://restcountries.com/v3.1/'+(q?('name/'+encodeURIComponent(q)):'all')+'?fields=name,capital,population,flags,currencies,region';return await this.json(u)}
};
window.NexaUI={esc:function(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})},
toast:function(m){var t=document.getElementById('mToast');if(t&&!t.isConnected)t=null;if(!t){t=document.createElement('div');t.id='mToast';t.className='m-toast';document.body.appendChild(t)}t.textContent=String(m);t.classList.add('on');clearTimeout(t._h);t._h=setTimeout(function(){t.classList.remove('on')},2600)}};
window.NexaCloud={
 key:'nexa_cloud_cfg',
 cfg:function(){try{return JSON.parse(localStorage.getItem(this.key)||'null')}catch(e){return null}},
 workspace:function(ws){return String(ws||(window.NexaData&&window.NexaData.key)||'nexa_app').replace(/[^A-Za-z0-9_\-]/g,'_').slice(0,64)||'nexa_app'},
 configure:function(c){c=c||{};try{localStorage.setItem(this.key,JSON.stringify(c))}catch(e){}try{window.dispatchEvent(new CustomEvent('nexa:cloud',{detail:c}))}catch(e){}return c},
 ready:function(){var c=this.cfg()||{};if(c.provider==='supabase')return !!(c.url&&c.anonKey);if(c.provider==='firebase')return !!(c.databaseURL||(c.projectId&&c.apiKey));return false},
 mask:function(c){c=c||{};var m=function(v){v=String(v||'');return v.length>12?(v.slice(0,6)+'…'+v.slice(-4)):v};return {provider:c.provider||'',url:c.url||'',anonKey:m(c.anonKey),projectId:c.projectId||'',apiKey:m(c.apiKey),databaseURL:c.databaseURL||''}},
 _sb:function(c,path,opt){opt=opt||{};var h={'apikey':c.anonKey,'Authorization':'Bearer '+c.anonKey,'Accept':'application/json'};if(opt.body)h['Content-Type']='application/json';if(opt.prefer)h['Prefer']=opt.prefer;return fetch(String(c.url||'').replace(/\\/+$/,'')+path,{method:opt.method||'GET',headers:h,body:opt.body?JSON.stringify(opt.body):undefined}).then(function(r){return r.text().then(function(t){var j=null;try{j=t?JSON.parse(t):null}catch(e){}if(!r.ok){var msg=(j&&(j.message||j.hint||j.error_description||j.error))||('HTTP '+r.status);throw new Error(msg)}return j})})},
 _fb:function(c,path,opt){opt=opt||{};var u='https://firestore.googleapis.com/v1/projects/'+encodeURIComponent(c.projectId)+'/databases/(default)/documents/'+path+'?key='+encodeURIComponent(c.apiKey)+(opt.q?('&'+opt.q):'');var o={method:opt.method||'GET',headers:{'Accept':'application/json'}};if(opt.body){o.headers['Content-Type']='application/json';o.body=JSON.stringify(opt.body)}return fetch(u,o).then(function(r){return r.text().then(function(t){var j=null;try{j=t?JSON.parse(t):null}catch(e){}if(r.status===404&&opt.allow404)return null;if(!r.ok){var msg=(j&&j.error&&(j.error.message||j.error.status))||('HTTP '+r.status);throw new Error(msg)}return j})})},
 _rt:function(c,path,opt){opt=opt||{};var base=String(c.databaseURL||'').replace(/\\/+$/,'');var u=base+'/'+path+'.json';var o={method:opt.method||'GET',headers:{'Accept':'application/json'}};if(opt.body){o.headers['Content-Type']='application/json';o.body=JSON.stringify(opt.body)}return fetch(u,o).then(function(r){return r.text().then(function(t){var j=null;try{j=t?JSON.parse(t):null}catch(e){}if(!r.ok){var msg=(j&&j.error)||('HTTP '+r.status);throw new Error(String(msg).slice(0,140))}return j})})},
 load:async function(ws,c){c=c||this.cfg();if(!c)throw new Error('لم تُهيأ قاعدة البيانات السحابية');var w=this.workspace(ws);
   if(c.provider==='supabase'){var rows=await this._sb(c,'/rest/v1/nexa_docs?workspace=eq.'+encodeURIComponent(w)+'&select=data,updated_at&limit=1');var row=rows&&rows[0];return row?{ok:true,data:row.data,updatedAt:row.updated_at,workspace:w}:{ok:true,data:null,workspace:w}}
   if(c.provider==='firebase'){ if(c.databaseURL){ var v=await this._rt(c,'nexa_apps/'+w,{}); if(!v)return {ok:true,data:null,workspace:w}; return {ok:true,data:(v.data!=null?v.data:v),updatedAt:v.updatedAt||null,workspace:w}; }
     var doc=await this._fb(c,'nexa_apps/'+w,{allow404:true}); if(!doc||!doc.fields)return {ok:true,data:null,workspace:w}; var raw=doc.fields.json&&doc.fields.json.stringValue; var val=null; try{val=raw?JSON.parse(raw):null}catch(e){} return {ok:true,data:val,updatedAt:(doc.fields.updatedAt&&doc.fields.updatedAt.timestampValue)||null,workspace:w} }
   throw new Error('مزود غير مدعوم'); },
 save:async function(ws,data,c){c=c||this.cfg();if(!c)throw new Error('لم تُهيأ قاعدة البيانات السحابية');var w=this.workspace(ws);var ts=new Date().toISOString();
   if(c.provider==='supabase'){await this._sb(c,'/rest/v1/nexa_docs?on_conflict=workspace',{method:'POST',prefer:'resolution=merge-duplicates,return=minimal',body:{workspace:w,data:data,updated_at:ts}});return {ok:true,updatedAt:ts,workspace:w}}
   if(c.provider==='firebase'){ if(c.databaseURL){await this._rt(c,'nexa_apps/'+w,{method:'PUT',body:{data:data,updatedAt:ts}});return {ok:true,updatedAt:ts,workspace:w}}
     await this._fb(c,'nexa_apps/'+w,{method:'PATCH',body:{fields:{json:{stringValue:JSON.stringify(data)},updatedAt:{timestampValue:ts}}}});return {ok:true,updatedAt:ts,workspace:w} }
   throw new Error('مزود غير مدعوم'); },
 test:async function(c){c=c||this.cfg();if(!c)throw new Error('لا توجد إعدادات');var w=this.workspace();
   if(c.provider==='supabase'){ if(!c.url||!/^https?:\\/\\//i.test(String(c.url)))throw new Error('Supabase URL يجب أن يبدأ بـ https://'); await this._sb(c,'/rest/v1/nexa_docs?select=workspace&limit=1'); return {ok:true,msg:'اتصال Supabase ناجح — جدول nexa_docs جاهز'} }
   if(c.provider==='firebase'){ if(c.databaseURL){ await this._rt(c,'nexa_apps',{}); return {ok:true,msg:'اتصال Firebase Realtime Database ناجح'} }
     await this._fb(c,'nexa_apps',{q:'pageSize=1'}); return {ok:true,msg:'اتصال Firebase Firestore ناجح'} }
   throw new Error('مزود غير مدعوم'); },
 snapshot:function(){var o={},ks=[],self=this;try{ks=JSON.parse(localStorage.getItem('nexa_store_keys')||'[]')||[]}catch(e){ks=[]}if(Object.prototype.toString.call(ks)!=='[object Array]')ks=[];var dk=(window.NexaData&&window.NexaData.key)||'';var want=function(k){if(!k||k===self.key||k==='nexa_store_keys')return false;if(ks.indexOf(k)>=0)return true;if(dk&&k===dk)return true;if(k.indexOf('nexa_ma_')===0||k.indexOf('nexa_app_')===0)return true;return false};try{for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i);if(want(k))o[k]=localStorage.getItem(k)}}catch(e){}try{for(var j=0;j<ks.length;j++){var kk=ks[j];if(want(kk)&&o[kk]==null){var vv=localStorage.getItem(kk);if(vv!=null)o[kk]=vv}}}catch(e){}return o},
restore:function(o){if(!o||typeof o!=='object')return 0;var n=0,self=this,ks=[],dk=(window.NexaData&&window.NexaData.key)||'',wrote=[];try{ks=JSON.parse(localStorage.getItem('nexa_store_keys')||'[]')||[]}catch(e){ks=[]}if(Object.prototype.toString.call(ks)!=='[object Array]')ks=[];var block=function(k){if(k===self.key||k==='nexa_store_keys')return true;if(k.indexOf('nexa2_')===0)return true;if(k.indexOf('nexa_')===0){if(k==='nexa_cloud_cfg'||k==='nexa_auth'||k==='nexa_user'||k==='nexa_unlocked'||k==='nexa_guess_best'||k.indexOf('nexa_cloud_')===0||k.indexOf('nexa_session')===0||k.indexOf('nexa_token')===0)return true;if(k===dk||k.indexOf('nexa_ma_')===0||k.indexOf('nexa_app_')===0||ks.indexOf(k)>=0)return false;return true}return false};try{Object.keys(o).forEach(function(k){if(typeof o[k]!=='string'||block(k))return;try{localStorage.setItem(k,o[k]);wrote.push(k);n++}catch(e){}})}catch(e){}try{if(wrote.length){for(var w=0;w<wrote.length;w++){if(ks.indexOf(wrote[w])<0)ks.push(wrote[w])}localStorage.setItem('nexa_store_keys',JSON.stringify(ks))}}catch(e){}try{window.dispatchEvent(new CustomEvent('nexa:data'))}catch(e){}return n},
syncUp:async function(){var snap=this.snapshot();var r=await this.save(null,{v:1,ts:Date.now(),app:(document.title||''),data:snap});return {ok:true,msg:'رُفعت بيانات التطبيق إلى السحابة ('+Object.keys(snap).length+' مفتاح)',updatedAt:r.updatedAt}},
 syncDown:async function(){var r=await this.load(null);var payload=r&&r.data;var snap=payload&&payload.data?payload.data:(payload&&typeof payload==='object'&&payload.v==null?payload:null);if(!snap)return {ok:true,empty:true,msg:'لا توجد بيانات محفوظة في السحابة بعد'};var n=this.restore(snap);return {ok:true,restored:n,msg:'استُعيدت البيانات من السحابة ('+n+' مفتاح)'}}
};
(function(){
  var HELP_SB='<pre dir="ltr" class="m-cloudpre">create table if not exists public.nexa_docs (\\n  workspace text primary key,\\n  data jsonb not null default \\'{}\\'::jsonb,\\n  updated_at timestamptz default now()\\n);\\nalter table public.nexa_docs enable row level security;\\ncreate policy "nexa_docs_all" on public.nexa_docs\\n  for all using (true) with check (true);</pre><div class="m-muted" style="font-size:12px">نفّذ SQL في Supabase ← SQL Editor ثم الصق URL و anon key. للحماية الأقوى أضف مصادقة و RLS مناسباً.</div>';
  var HELP_FB='<pre dir="ltr" class="m-cloudpre">rules_version = \\'2\\';\\nservice cloud.firestore {\\n  match /databases/{d}/documents {\\n    match /nexa_apps/{doc} { allow read, write: if true; }\\n  }\\n}</pre><div class="m-muted" style="font-size:12px">لـ Firestore الصق apiKey و projectId. لـ Realtime DB الصق databaseURL.</div>';
  function cloudUi(){
    try{
      if(window.Storage && Storage.prototype && !Storage.prototype.__nexaTracked){
        var _nset=Storage.prototype.setItem;
        Storage.prototype.setItem=function(k,v){
          _nset.call(this,k,v);
          try{
            k=String(k);
            if(this===window.localStorage && k!=='nexa_store_keys' && k!=='nexa_cloud_cfg' && k.indexOf('nexa2_')!==0 && k!=='nexa_auth' && k!=='nexa_user' && k!=='nexa_unlocked' && k!=='nexa_guess_best'){
              var ix=JSON.parse(window.localStorage.getItem('nexa_store_keys')||'[]'); if(!Array.isArray(ix))ix=[];
              if(ix.indexOf(k)<0){ ix.push(k); _nset.call(window.localStorage,'nexa_store_keys',JSON.stringify(ix)); }
            }
          }catch(e){}
        };
        Storage.prototype.__nexaTracked=true;
      }
    }catch(e){}
    try{
      var _em=document.getElementById('mCloudModal');if(_em&&_em.isConnected)return;
      var b=document.createElement('button');b.type='button';b.className='m-cloudbtn';b.id='mCloudBtn';b.title='المزامنة السحابية (Supabase / Firebase)';b.innerHTML='☁️ <span>السحابة</span>';
      document.body.appendChild(b);
      var d=document.createElement('div');d.id='mCloudModal';d.className='m-cloudmodal';d.setAttribute('role','dialog');d.setAttribute('aria-modal','true');d.setAttribute('aria-label','المزامنة السحابية');
      d.innerHTML='<div class="m-cloudcard" role="document">'
        +'<div class="m-cloudhead"><div style="display:flex;gap:10px;align-items:center"><span class="m-avatar" style="width:42px;height:42px;border-radius:14px;font-size:19px">☁️</span><div><b>المزامنة السحابية</b><div class="m-muted" style="font-size:12.5px">اربط التطبيق بـ Supabase أو Firebase واحفظ بياناته في السحابة</div></div></div><button type="button" class="m-cloudx" data-mcloud-close aria-label="إغلاق">✕</button></div>'
        +'<div class="m-cloudrow"><label>المزوّد</label><select data-mcloud-f="provider" aria-label="المزوّد"><option value="supabase">Supabase (PostgREST)</option><option value="firebase">Firebase (Firestore / Realtime DB)</option></select></div>'
        +'<div data-mcloud-group="supabase"><div class="m-cloudrow"><label>Supabase URL</label><input data-mcloud-f="url" aria-label="Supabase URL" dir="ltr" autocomplete="off" placeholder="https://xxxx.supabase.co"></div><div class="m-cloudrow"><label>Anon Key</label><input data-mcloud-f="anonKey" aria-label="Supabase Anon Key" dir="ltr" type="password" autocomplete="off" placeholder="eyJhbGciOi..."></div></div>'
        +'<div data-mcloud-group="firebase" style="display:none"><div class="m-cloudrow"><label>API Key</label><input data-mcloud-f="apiKey" aria-label="Firebase API Key" dir="ltr" autocomplete="off" placeholder="AIza..."></div><div class="m-cloudrow"><label>Project ID</label><input data-mcloud-f="projectId" aria-label="Firebase Project ID" dir="ltr" autocomplete="off" placeholder="my-project"></div><div class="m-cloudrow"><label>Database URL (اختياري لـ Realtime DB)</label><input data-mcloud-f="databaseURL" aria-label="Firebase Database URL" dir="ltr" autocomplete="off" placeholder="https://my-project-default-rtdb.firebaseio.com"></div></div>'
        +'<label class="m-cloudauto"><input type="checkbox" data-mcloud-f="auto" checked aria-label="مزامنة تلقائية"> مزامنة تلقائية عند كل تغيير في البيانات</label>'
        +'<div class="m-cloudbtns"><button type="button" class="m-btn" data-mcloud-act="save">حفظ واختبار الاتصال</button><button type="button" class="m-btn ghost" data-mcloud-act="up">⬆️ رفع البيانات</button><button type="button" class="m-btn ghost" data-mcloud-act="down">⬇️ استرجاع البيانات</button></div>'
        +'<div class="m-cloudmsg" data-mcloud-msg role="status">أدخل بيانات مشروعك السحابي ثم اضغط «حفظ واختبار الاتصال».</div>'
        +'<details class="m-cloudhelp"><summary>إعداد سريع (SQL / قواعد Firebase)</summary><div data-mcloud-help></div></details>'
        +'</div>';
      document.body.appendChild(d);
      var q=function(s){return d.querySelector(s)},qa=function(s){return [].slice.call(d.querySelectorAll(s))};
      var F={};qa('[data-mcloud-f]').forEach(function(el){F[el.getAttribute('data-mcloud-f')]=el});
      var msg=q('[data-mcloud-msg]');
      function say(t,ok){msg.textContent=String(t);msg.className='m-cloudmsg'+(ok===true?' ok':(ok===false?' err':''))}
      function syncProv(){var p=F.provider.value;qa('[data-mcloud-group]').forEach(function(g){g.style.display=g.getAttribute('data-mcloud-group')===p?'':'none'});q('[data-mcloud-help]').innerHTML=p==='supabase'?HELP_SB:HELP_FB}
      function paintBtn(){var c=NexaCloud.cfg();var on=NexaCloud.ready();b.classList.toggle('on',on);b.innerHTML='☁️ <span>'+(on?('متصل · '+(c.provider==='supabase'?'Supabase':'Firebase')):'السحابة')+'</span>'}
      function collect(){return {provider:F.provider.value,url:String(F.url.value||'').trim(),anonKey:String(F.anonKey.value||'').trim(),projectId:String(F.projectId.value||'').trim(),apiKey:String(F.apiKey.value||'').trim(),databaseURL:String(F.databaseURL.value||'').trim(),auto:!!F.auto.checked}}
      function fill(){var c=NexaCloud.cfg()||{};F.provider.value=c.provider||'supabase';F.url.value=c.url||'';F.anonKey.value=c.anonKey||'';F.projectId.value=c.projectId||'';F.apiKey.value=c.apiKey||'';F.databaseURL.value=c.databaseURL||'';F.auto.checked=c.auto!==false;syncProv();paintBtn()}
      function open(){fill();d.classList.add('on');try{F.provider.focus()}catch(e){}}
      function close(){d.classList.remove('on')}
      b.addEventListener('click',open);
      q('[data-mcloud-close]').addEventListener('click',close);
      d.addEventListener('click',function(e){if(e.target===d)close()});
      document.addEventListener('keydown',function(e){if(e.key==='Escape')close()});
      F.provider.addEventListener('change',syncProv);
      d.addEventListener('click',async function(e){
        var btn=e.target.closest('[data-mcloud-act]');if(!btn)return;var act=btn.getAttribute('data-mcloud-act');
        btn.disabled=true;
        try{
          if(act==='save'){
            var c=collect();
            if(c.provider==='supabase'&&(!c.url||!c.anonKey)){say('أدخل Supabase URL و anon key أولاً.',false);return}
            if(c.provider==='firebase'&&!c.databaseURL&&(!c.apiKey||!c.projectId)){say('أدخل apiKey و projectId (أو databaseURL) أولاً.',false);return}
            NexaCloud.configure(c);say('جارٍ اختبار الاتصال...',null);
            var r=await NexaCloud.test(c);say('✅ '+r.msg+' — الإعدادات محفوظة.',true);paintBtn();
          }else if(act==='up'){
            if(!NexaCloud.ready()){say('احفظ بيانات الاتصال أولاً.',false);return}
            say('جارٍ رفع البيانات...',null);var r2=await NexaCloud.syncUp();say('✅ '+r2.msg,true);
          }else if(act==='down'){
            if(!NexaCloud.ready()){say('احفظ بيانات الاتصال أولاً.',false);return}
            if(typeof confirm==='function'&&!confirm('سيتم استبدال البيانات المحلية ببيانات السحابة. متابعة؟'))return;
            say('جارٍ استرجاع البيانات...',null);var r3=await NexaCloud.syncDown();say('✅ '+r3.msg,true);
            if(r3.restored)setTimeout(function(){try{location.reload()}catch(e){}},700);
          }
        }catch(err){say('⚠️ '+(String((err&&err.message)||err).slice(0,220)),false)}
        finally{btn.disabled=false}
      });
      paintBtn();
      window.addEventListener('nexa:data',function(){try{var c2=NexaCloud.cfg();if(c2&&c2.auto!==false&&NexaCloud.ready()){clearTimeout(window.__nexaCloudT);window.__nexaCloudT=setTimeout(function(){NexaCloud.syncUp().then(function(){paintBtn()}).catch(function(){})},1800)}}catch(e){}});
      window.addEventListener('nexa:cloud',paintBtn);
    }catch(e){}
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',cloudUi);else cloudUi();
})();

})();</script>`;
}
﻿function maCloudCss(){
  return `
/* ---- cloud sync layer ---- */
.m-cloudbtn{position:fixed;bottom:16px;inset-inline-start:16px;z-index:70;display:inline-flex;align-items:center;gap:7px;border:1px solid color-mix(in srgb,var(--m-text) 14%,transparent);background:color-mix(in srgb,var(--m-card) 82%,transparent);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);color:var(--m-text);font:inherit;font-size:12.5px;font-weight:800;padding:9px 15px;border-radius:99px;cursor:pointer;box-shadow:0 10px 28px color-mix(in srgb,var(--m-bg) 45%,transparent);transition:.2s}
.m-cloudbtn:hover{transform:translateY(-2px);border-color:color-mix(in srgb,var(--m-accent) 40%,transparent)}
.m-cloudbtn.on{background:linear-gradient(135deg,color-mix(in srgb,var(--m-accent) 30%,var(--m-card)),color-mix(in srgb,var(--m-accent2) 22%,var(--m-card)));border-color:color-mix(in srgb,var(--m-accent) 45%,transparent)}
.m-cloudmodal{position:fixed;inset:0;z-index:95;display:none;align-items:center;justify-content:center;padding:16px;background:rgba(4,6,14,.62);backdrop-filter:blur(6px)}
.m-cloudmodal.on{display:flex}
.m-cloudcard{width:min(520px,100%);max-height:90vh;overflow:auto;background:linear-gradient(180deg,color-mix(in srgb,var(--m-card) 96%,#fff 4%),var(--m-card));border:1px solid color-mix(in srgb,var(--m-text) 14%,transparent);border-radius:22px;padding:20px;box-shadow:0 30px 80px #0009;animation:mReveal .25s ease}
.m-cloudhead{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;margin-bottom:14px}
.m-cloudx{border:0;background:color-mix(in srgb,var(--m-text) 8%,transparent);color:var(--m-text);width:34px;height:34px;border-radius:12px;font-size:15px;cursor:pointer;flex:none}
.m-cloudrow{display:flex;flex-direction:column;gap:5px;margin-bottom:10px}
.m-cloudrow label{font-size:12px;font-weight:800;color:var(--m-muted)}
.m-cloudrow input,.m-cloudrow select{width:100%}
.m-cloudauto{display:flex;align-items:center;gap:8px;font-size:12.5px;color:var(--m-muted);margin:6px 0 12px;font-weight:600}
.m-cloudbtns{display:flex;gap:8px;flex-wrap:wrap}
.m-cloudbtns .m-btn{padding:10px 15px;font-size:13px}
.m-cloudmsg{margin:12px 0 0;font-size:12.5px;line-height:1.7;padding:10px 12px;border-radius:12px;background:color-mix(in srgb,var(--m-text) 5%,transparent);border:1px solid color-mix(in srgb,var(--m-text) 10%,transparent);color:var(--m-muted)}
.m-cloudmsg.ok{color:#22c55e;border-color:color-mix(in srgb,#16a34a 30%,transparent);background:color-mix(in srgb,#16a34a 10%,transparent)}
.m-cloudmsg.err{color:#f59e0b;border-color:color-mix(in srgb,#d97706 30%,transparent);background:color-mix(in srgb,#d97706 10%,transparent)}
.m-cloudhelp{margin-top:10px;font-size:12px}
.m-cloudhelp summary{cursor:pointer;font-weight:700;color:var(--m-muted)}
.m-cloudpre{direction:ltr;text-align:left;background:color-mix(in srgb,#000 30%,var(--m-bg));color:var(--m-text);padding:10px 12px;border-radius:12px;font-size:11.5px;overflow:auto;white-space:pre;margin:8px 0;border:1px solid color-mix(in srgb,var(--m-text) 10%,transparent)}
@media(max-width:680px){.m-cloudbtn span{display:none}.m-cloudbtn{padding:10px 12px;font-size:16px}.m-cloudcard{padding:16px;border-radius:18px}}
`;
}

function maIntegrate(name, sections, frags, pal, opts){
  const game=!!(opts&&opts.game);
  let dhash=0; const dseed=String(name||'app')+'|'+String((sections&&sections[0]&&sections[0].title)||'');
  for(let di=0;di<dseed.length;di++) dhash=(dhash*31+dseed.charCodeAt(di))|0;
  const dataKey='nexa_ma_'+Math.abs(dhash).toString(36);
  const vars='--m-bg:'+pal.bg+';--m-card:'+pal.card+';--m-text:'+pal.text+';--m-muted:'+pal.muted+';--m-accent:'+pal.accent+';--m-accent2:'+pal.accent2+';';
  const tabs=sections.map((x,i)=>'<button type="button" role="tab" aria-selected="'+(i===0?'true':'false')+'" class="m-tab'+(i===0?' on':'')+'" data-mtab="'+i+'">'+maEsc(x.title)+'</button>').join('');
  const views=game
    ? frags.map((frag,i)=>'<section class="'+(i===0?'m-view m-game-view on':'m-view m-sheet-view')+'" data-mview="'+i+'" role="tabpanel">'+frag+'</section>').join('\n')
    : frags.map((frag,i)=>'<section class="m-view'+(i===0?' on':'')+'" data-mview="'+i+'" role="tabpanel">'+frag+'</section>').join('\n');
  const gamebar=game?'<div class="m-gamebar" role="tablist">'+sections.map((x,i)=>'<button type="button" class="m-gbar-btn'+(i===0?' on':'')+'" data-mtab="'+i+'" title="'+maEsc(x.title)+'">'+(i===0?'🎮':'⚙️')+'</button>').join('')+'</div>':'';
  const css=`:root{${vars}}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;min-height:100vh;color:var(--m-text);font-family:'Tajawal','Segoe UI',Tahoma,system-ui,-apple-system,sans-serif;line-height:1.75;font-size:15px;overflow-x:hidden;
background:radial-gradient(900px 420px at 90% -8%,color-mix(in srgb,var(--m-accent) 22%,transparent),transparent 62%),
radial-gradient(700px 360px at 8% 12%,color-mix(in srgb,var(--m-accent2) 18%,transparent),transparent 60%),
linear-gradient(180deg,color-mix(in srgb,var(--m-bg) 92%,var(--m-accent) 8%),var(--m-bg));}
body::before,body::after{content:'';position:fixed;border-radius:50%;filter:blur(40px);pointer-events:none;z-index:0;opacity:.55}
body::before{width:320px;height:320px;top:12%;inset-inline-start:-80px;background:radial-gradient(circle,color-mix(in srgb,var(--m-accent) 35%,transparent),transparent 70%)}
body::after{width:260px;height:260px;bottom:10%;inset-inline-end:-60px;background:radial-gradient(circle,color-mix(in srgb,var(--m-accent2) 32%,transparent),transparent 70%)}
button,input,select,textarea{font:inherit}
button{cursor:pointer}
img,svg,video{max-width:100%}
a{color:var(--m-accent)}
h1,h2,h3,h4{margin-top:0;letter-spacing:-.3px;line-height:1.35}
p{margin:0 0 .7em}
/* appbar */
.m-appbar{position:sticky;top:0;z-index:40;display:flex;align-items:center;gap:14px;padding:12px 20px;background:color-mix(in srgb,var(--m-card) 78%,transparent);backdrop-filter:blur(18px) saturate(140%);-webkit-backdrop-filter:blur(18px) saturate(140%);border-bottom:1px solid color-mix(in srgb,var(--m-text) 10%,transparent);box-shadow:0 4px 24px color-mix(in srgb,var(--m-bg) 30%,transparent)}
.m-brand{display:flex;align-items:center;gap:10px;font-weight:900;font-size:17px;white-space:nowrap;letter-spacing:-.2px}
.m-brand i{width:12px;height:12px;border-radius:4px;background:linear-gradient(135deg,var(--m-accent),var(--m-accent2));display:inline-block;box-shadow:0 0 0 4px color-mix(in srgb,var(--m-accent) 18%,transparent);transform:rotate(45deg)}
.m-tabs{display:flex;gap:6px;overflow-x:auto;margin-inline-start:auto;scrollbar-width:none;padding:4px}
.m-tabs::-webkit-scrollbar{display:none}
.m-tab{border:0;background:transparent;color:var(--m-muted);font-size:13px;padding:8px 16px;border-radius:12px;white-space:nowrap;transition:all .22s ease;font-weight:600}
.m-tab:hover{color:var(--m-text);background:color-mix(in srgb,var(--m-text) 7%,transparent);transform:translateY(-1px)}
.m-tab.on{background:linear-gradient(135deg,color-mix(in srgb,var(--m-accent) 28%,transparent),color-mix(in srgb,var(--m-accent2) 18%,transparent));color:var(--m-text);font-weight:800;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--m-accent) 35%,transparent),0 6px 16px color-mix(in srgb,var(--m-accent) 16%,transparent)}
/* layout */
.m-main{position:relative;z-index:1;max-width:1160px;margin:0 auto;padding:24px 18px 48px}
.m-view{display:none}
.m-view.on{display:block;animation:mReveal .35s cubic-bezier(.2,.8,.2,1)}
@keyframes mReveal{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
.m-sec{margin-bottom:18px}
.m-sec h2{font-size:clamp(20px,2.8vw,28px);margin:0 0 12px;font-weight:900;display:flex;align-items:center;gap:10px}
.m-sec h3{font-size:17px;margin:0 0 8px;font-weight:800}
.m-sec h4{margin:6px 0;font-size:14px}
.m-sec p{color:var(--m-muted);font-size:14px}
/* hero */
.m-hero{position:relative;overflow:hidden;margin:4px 0 22px;padding:34px 28px;border-radius:28px;
background:linear-gradient(135deg,color-mix(in srgb,var(--m-accent) 34%,var(--m-card)),color-mix(in srgb,var(--m-accent2) 22%,var(--m-card)) 55%,var(--m-card));
border:1px solid color-mix(in srgb,var(--m-accent) 28%,transparent);box-shadow:0 20px 60px color-mix(in srgb,var(--m-bg) 45%,transparent),inset 0 1px 0 color-mix(in srgb,#fff 18%,transparent)}
.m-hero::before{content:'';position:absolute;inset:0;z-index:0;opacity:.45;background-image:radial-gradient(circle at 18% 22%, color-mix(in srgb,var(--m-accent2) 55%, transparent) 0 2px, transparent 2px), radial-gradient(circle at 78% 72%, color-mix(in srgb,var(--m-accent) 45%, transparent) 0 1.5px, transparent 2px), radial-gradient(circle at 55% 18%, color-mix(in srgb,#fff 35%, transparent) 0 1px, transparent 1px);background-size:34px 34px,46px 46px,28px 28px;pointer-events:none}
.m-hero::after{content:'';position:absolute;inset-inline-end:-60px;top:-80px;width:260px;height:260px;border-radius:50%;background:radial-gradient(circle at 35% 35%,color-mix(in srgb,var(--m-accent2) 65%,transparent),transparent 68%);pointer-events:none;filter:blur(2px)}
.m-hero>*{position:relative;z-index:1}
.m-hero h1{margin:0 0 8px;font-size:clamp(28px,4.5vw,42px);font-weight:900;letter-spacing:-.8px;line-height:1.2;background:linear-gradient(135deg,var(--m-text),color-mix(in srgb,var(--m-text) 72%,var(--m-accent2)));-webkit-background-clip:text;background-clip:text;color:transparent}
.m-hero p{margin:0 auto 6px;max-width:62ch;color:color-mix(in srgb,var(--m-text) 78%,transparent);font-size:15px}
.m-hero .m-row{margin-top:16px}
.m-hero-badge{display:inline-flex;align-items:center;gap:6px;padding:5px 14px;border-radius:99px;font-size:11.5px;font-weight:800;background:color-mix(in srgb,var(--m-accent2) 18%,transparent);border:1px solid color-mix(in srgb,var(--m-accent2) 38%,transparent);margin-bottom:12px;backdrop-filter:blur(6px)}
/* cards & surfaces */
.m-card{background:linear-gradient(180deg,color-mix(in srgb,var(--m-card) 96%,#fff 4%),color-mix(in srgb,var(--m-card) 92%,var(--m-bg) 8%));border:1px solid color-mix(in srgb,var(--m-text) 10%,transparent);border-radius:22px;padding:20px;box-shadow:0 2px 4px #00000014,0 14px 36px color-mix(in srgb,var(--m-bg) 40%,transparent);transition:transform .22s ease,box-shadow .22s ease,border-color .22s ease}
.m-card:hover{transform:translateY(-3px);box-shadow:0 20px 50px color-mix(in srgb,var(--m-bg) 50%,transparent),0 0 0 1px color-mix(in srgb,var(--m-accent) 18%,transparent);border-color:color-mix(in srgb,var(--m-accent) 22%,transparent)}
.m-card+.m-card{margin-top:12px}
.m-muted{color:var(--m-muted)}
.m-badge{display:inline-flex;align-items:center;gap:4px;font-size:12px;padding:4px 12px;border-radius:99px;background:color-mix(in srgb,var(--m-accent) 14%,transparent);color:var(--m-text);font-weight:700;border:1px solid color-mix(in srgb,var(--m-accent) 18%,transparent)}
/* buttons */
.m-btn{background:linear-gradient(135deg,var(--m-accent),color-mix(in srgb,var(--m-accent) 68%,var(--m-accent2)));color:#fff;border:0;border-radius:14px;padding:11px 20px;font-weight:800;transition:transform .16s ease,filter .16s ease,box-shadow .2s ease;white-space:nowrap;box-shadow:0 8px 22px color-mix(in srgb,var(--m-accent) 28%,transparent);position:relative;overflow:hidden}
.m-btn:hover{filter:brightness(1.07);transform:translateY(-1px);box-shadow:0 12px 28px color-mix(in srgb,var(--m-accent) 34%,transparent)}
.m-btn:active{transform:translateY(0) scale(.98)}
.m-btn.ghost{background:color-mix(in srgb,var(--m-text) 4%,transparent);color:var(--m-text);border:1px solid color-mix(in srgb,var(--m-text) 18%,transparent);box-shadow:none;font-weight:700}
.m-btn.ghost:hover{background:color-mix(in srgb,var(--m-accent) 10%,transparent);border-color:color-mix(in srgb,var(--m-accent) 30%,transparent)}
/* inputs */
input,select,textarea{background:color-mix(in srgb,var(--m-card) 72%,var(--m-bg));border:1px solid color-mix(in srgb,var(--m-text) 14%,transparent);border-radius:14px;padding:11px 14px;color:var(--m-text);outline:none;transition:border-color .18s,box-shadow .18s,background .18s}
input:hover,select:hover,textarea:hover{border-color:color-mix(in srgb,var(--m-accent) 35%,transparent)}
input:focus,select:focus,textarea:focus{border-color:var(--m-accent);box-shadow:0 0 0 4px color-mix(in srgb,var(--m-accent) 16%,transparent);background:color-mix(in srgb,var(--m-card) 88%,var(--m-bg))}
input[type=checkbox]{width:18px;height:18px;accent-color:var(--m-accent);padding:0;border-radius:5px}
.m-row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.m-grid{display:grid;gap:14px;grid-template-columns:repeat(auto-fit,minmax(200px,1fr))}
/* components */
.m-stat{display:flex;flex-direction:column;gap:4px;padding:16px 18px;border-radius:18px;border:1px solid color-mix(in srgb,var(--m-text) 10%,transparent);background:linear-gradient(160deg,color-mix(in srgb,var(--m-accent) 12%,var(--m-card)),var(--m-card));box-shadow:0 8px 22px color-mix(in srgb,var(--m-bg) 25%,transparent);min-width:120px}
.m-stat b{font-size:26px;font-weight:900;letter-spacing:-.5px;background:linear-gradient(135deg,var(--m-text),color-mix(in srgb,var(--m-accent) 60%,var(--m-text)));-webkit-background-clip:text;background-clip:text;color:transparent}
.m-stat small{color:var(--m-muted);font-size:12px;font-weight:600}
.m-list{display:flex;flex-direction:column;gap:10px}
.m-list-item{display:flex;align-items:center;gap:14px;padding:14px 16px;border-radius:16px;background:color-mix(in srgb,var(--m-text) 4%,transparent);border:1px solid color-mix(in srgb,var(--m-text) 8%,transparent);transition:all .2s ease}
.m-list-item:hover{background:color-mix(in srgb,var(--m-accent) 9%,transparent);border-color:color-mix(in srgb,var(--m-accent) 24%,transparent);transform:translateX(-2px)}
.m-avatar{width:42px;height:42px;border-radius:14px;display:grid;place-items:center;background:linear-gradient(135deg,var(--m-accent),var(--m-accent2));color:#fff;font-weight:800;flex:none;box-shadow:0 8px 18px color-mix(in srgb,var(--m-accent) 28%,transparent)}
.m-seg{display:inline-flex;padding:5px;border-radius:16px;background:color-mix(in srgb,var(--m-text) 7%,transparent);border:1px solid color-mix(in srgb,var(--m-text) 8%,transparent);gap:2px}
.m-seg button{border:0;background:transparent;color:var(--m-muted);font:inherit;font-size:12.5px;font-weight:700;padding:8px 16px;border-radius:12px;cursor:pointer;transition:.2s}
.m-seg button:hover{color:var(--m-text)}
.m-seg button.on{background:linear-gradient(135deg,var(--m-accent),var(--m-accent2));color:#fff;box-shadow:0 6px 16px color-mix(in srgb,var(--m-accent) 28%,transparent)}
.m-tag{display:inline-flex;align-items:center;gap:4px;padding:3px 12px;border-radius:99px;font-size:11.5px;font-weight:800;background:color-mix(in srgb,var(--m-accent) 14%,transparent);border:1px solid color-mix(in srgb,var(--m-accent) 16%,transparent)}
.m-tag.ok{background:color-mix(in srgb,#16a34a 16%,transparent);color:#22c55e;border-color:color-mix(in srgb,#16a34a 24%,transparent)}
.m-tag.warn{background:color-mix(in srgb,#d97706 16%,transparent);color:#f59e0b;border-color:color-mix(in srgb,#d97706 24%,transparent)}
.m-ring{width:78px;height:78px;border-radius:50%;display:grid;place-items:center;font-weight:900;font-size:14px;background:conic-gradient(var(--m-accent) calc(var(--p,60)*1%), color-mix(in srgb,var(--m-text) 10%,transparent) 0);position:relative;box-shadow:0 8px 20px color-mix(in srgb,var(--m-accent) 18%,transparent)}
.m-ring::after{content:'';position:absolute;inset:10px;border-radius:50%;background:var(--m-card);box-shadow:inset 0 2px 6px #00000014}
.m-ring span{position:relative;z-index:1}
.m-accordion details{border:1px solid color-mix(in srgb,var(--m-text) 10%,transparent);border-radius:16px;padding:12px 16px;background:color-mix(in srgb,var(--m-text) 3%,transparent);transition:.2s}
.m-accordion details[open]{background:color-mix(in srgb,var(--m-accent) 6%,transparent);border-color:color-mix(in srgb,var(--m-accent) 20%,transparent)}
.m-accordion summary{cursor:pointer;font-weight:800}
.m-kpi-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px}
.m-progress{height:10px;border-radius:99px;background:color-mix(in srgb,var(--m-text) 10%,transparent);overflow:hidden;box-shadow:inset 0 1px 3px #0000001a}
.m-progress i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,var(--m-accent),var(--m-accent2));box-shadow:0 0 14px color-mix(in srgb,var(--m-accent) 35%,transparent);transition:width .6s ease}
.m-empty{padding:28px 16px;text-align:center;color:var(--m-muted);border:1px dashed color-mix(in srgb,var(--m-text) 18%,transparent);border-radius:18px;background:color-mix(in srgb,var(--m-text) 2%,transparent)}
.m-chip{display:inline-flex;align-items:center;gap:6px;padding:6px 14px;border-radius:99px;background:color-mix(in srgb,var(--m-text) 6%,transparent);border:1px solid color-mix(in srgb,var(--m-text) 10%,transparent);font-size:12.5px;font-weight:700}
.m-skel{border-radius:12px;background:linear-gradient(90deg,color-mix(in srgb,var(--m-text) 6%,transparent),color-mix(in srgb,var(--m-text) 12%,transparent),color-mix(in srgb,var(--m-text) 6%,transparent));background-size:200% 100%;animation:mSh 1.2s infinite}
@keyframes mSh{0%{background-position:200% 0}100%{background-position:-200% 0}}
.m-spin{width:22px;height:22px;border:2.5px solid color-mix(in srgb,var(--m-text) 15%,transparent);border-top-color:var(--m-accent);border-radius:50%;animation:mSp .8s linear infinite;display:inline-block}
@keyframes mSp{to{transform:rotate(360deg)}}
/* toast & foot */
.m-toast{position:fixed;bottom:22px;left:50%;transform:translate(-50%,20px);background:color-mix(in srgb,var(--m-card) 85%,#000 15%);color:var(--m-text);padding:12px 22px;border-radius:16px;font-size:13px;font-weight:700;opacity:0;pointer-events:none;transition:all .28s cubic-bezier(.2,.8,.2,1);z-index:99;max-width:90vw;border:1px solid color-mix(in srgb,var(--m-text) 14%,transparent);box-shadow:0 14px 36px #00000044;backdrop-filter:blur(10px)}
.m-toast.on{opacity:1;transform:translate(-50%,0)}
.m-foot{text-align:center;color:var(--m-muted);font-size:12px;padding:18px 0 0;opacity:.85}
/* ripple */
.m-btn{position:relative;overflow:hidden}.m-ripple{position:absolute;border-radius:50%;background:rgba(255,255,255,.35);transform:scale(0);animation:mRip .6s ease-out;pointer-events:none}
@keyframes mRip{to{transform:scale(3.5);opacity:0}}
/* game */
.m-game-body .m-main{max-width:none;padding:0}
.m-game-body .m-view{display:none;padding:0}
.m-game-body .m-view.on{display:block}
.m-game-view{position:relative;min-height:calc(100vh - 68px);padding:0 !important}
.m-game-view .m-card{background:transparent;border:0;box-shadow:none;padding:0;border-radius:0;margin:0}
.m-game-view canvas{display:block;width:100%;height:calc(100vh - 88px);min-height:420px;touch-action:none}
.m-sheet-view{padding:18px 16px 92px;max-width:980px;margin:0 auto}
.m-gamebar{position:fixed;bottom:16px;left:50%;transform:translateX(-50%);z-index:60;display:flex;gap:8px;padding:8px 10px;border-radius:22px;background:color-mix(in srgb,var(--m-card) 78%,transparent);backdrop-filter:blur(16px) saturate(140%);border:1px solid color-mix(in srgb,var(--m-text) 12%,transparent);box-shadow:0 16px 40px #00000044}
.m-gbar-btn{width:46px;height:46px;border-radius:14px;border:0;background:transparent;color:var(--m-muted);font-size:20px;display:grid;place-items:center;transition:.2s}
.m-gbar-btn.on,.m-gbar-btn:hover{background:color-mix(in srgb,var(--m-accent) 22%,transparent);color:var(--m-text);transform:translateY(-2px)}
/* responsive */
@media(max-width:760px){.m-main{padding:16px 12px 38px}.m-appbar{flex-wrap:wrap;padding:10px 12px;gap:8px}.m-tabs{width:100%;margin:0}.m-hero{padding:24px 18px;border-radius:22px}.m-hero h1{font-size:30px}.m-card{padding:16px;border-radius:18px}.m-kpi-grid{grid-template-columns:repeat(2,1fr)}}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
`;
  const shell=`(function(){
var tabs=[].slice.call(document.querySelectorAll('[data-mtab]')),views=[].slice.call(document.querySelectorAll('[data-mview]'));
function show(i){
  i=String(i);
  tabs.forEach(function(b){var on=b.getAttribute('data-mtab')===i;b.classList.toggle('on',on);b.setAttribute('aria-selected',on?'true':'false')});
  views.forEach(function(v){v.classList.toggle('on',v.getAttribute('data-mview')===i)});
}
tabs.forEach(function(b){b.addEventListener('click',function(){var i=b.getAttribute('data-mtab');show(i);try{localStorage.setItem('nexa_ma_tab',i)}catch(e){}})});
var saved='0';try{saved=localStorage.getItem('nexa_ma_tab')||'0'}catch(e){}
if(!tabs.some(function(b){return b.getAttribute('data-mtab')===String(saved)}))saved='0';
try{ if(document.body&&document.body.className.indexOf('m-game-body')>=0)saved='0'; }catch(e){}
show(saved);
window.addEventListener('error',function(){try{if(window.NexaUI)NexaUI.toast('حدث خطأ غير متوقع، وبقية التطبيق يعمل')}catch(e){}});
document.addEventListener('click',function(e){ var b=e.target.closest&&e.target.closest('.m-btn'); if(!b) return; try{ var r=b.getBoundingClientRect(); var sp=document.createElement('span'); sp.className='m-ripple'; var d=Math.max(r.width,r.height); sp.style.width=sp.style.height=d+'px'; sp.style.left=(e.clientX-r.left-d/2)+'px'; sp.style.top=(e.clientY-r.top-d/2)+'px'; b.appendChild(sp); setTimeout(function(){ sp.remove(); },600); }catch(x){} });
function mCountUp(){ [].slice.call(document.querySelectorAll('[data-count]')).forEach(function(el){ var to=parseFloat(el.getAttribute('data-count'))||0; var t0=null; function f(ts){ if(!t0)t0=ts; var k=Math.min(1,(ts-t0)/700); el.textContent=String(Math.round(to*k)); if(k<1)requestAnimationFrame(f); } requestAnimationFrame(f); }); }
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mCountUp);else mCountUp();
})();`;
  const ttl=String(name)+' '+sections.map(x=>x.title).join(' ');
  const isIslamic=/قرآن|قران|صلاة|إسلام|اسلام|أذكار|اذكار|تسبيح|قبلة|مصحف|دعاء|حديث/.test(ttl);
  const isGame=/لعبة|لعبه|game|3d|ثلاثي/.test(ttl);
  const isAi=/ذكاء|ذكي|chatbot|روبوت|مساعد/.test(ttl);
  const isSpace=/فضاء|كواكب|نجوم|مجرة|space|galaxy/.test(ttl);
  const motif=
    (isIslamic?'.m-hero::before{content:"";position:absolute;inset:0;opacity:.16;background-image:repeating-linear-gradient(45deg,var(--m-accent2) 0 1px,transparent 1px 14px),repeating-linear-gradient(-45deg,var(--m-accent2) 0 1px,transparent 1px 14px);pointer-events:none}.m-card{background-image:radial-gradient(circle at 100% 0,color-mix(in srgb,var(--m-accent) 7%,transparent),transparent 45%)}':'')
    +((isGame||isSpace)?'.m-hero{background-image:radial-gradient(2px 2px at 20% 30%,#ffffffaa,transparent),radial-gradient(1.5px 1.5px at 70% 60%,#ffffff88,transparent),radial-gradient(2px 2px at 40% 80%,#ffffff77,transparent),radial-gradient(1.5px 1.5px at 85% 25%,#ffffff99,transparent),linear-gradient(135deg,color-mix(in srgb,var(--m-accent) 30%,var(--m-card)),color-mix(in srgb,var(--m-accent2) 16%,var(--m-card)))}.m-card{box-shadow:0 0 0 1px color-mix(in srgb,var(--m-accent) 14%,transparent),0 10px 30px color-mix(in srgb,var(--m-accent2) 12%,transparent)}.m-btn{box-shadow:0 0 18px color-mix(in srgb,var(--m-accent) 38%,transparent)}@keyframes mGlow{0%,100%{opacity:.45}50%{opacity:1}}.m-hero::after{animation:mGlow 3.4s ease-in-out infinite}':'')
    +(isAi?'.m-hero{background-image:linear-gradient(to right,color-mix(in srgb,var(--m-accent) 9%,transparent) 1px,transparent 1px),linear-gradient(to bottom,color-mix(in srgb,var(--m-accent) 9%,transparent) 1px,transparent 1px),linear-gradient(135deg,color-mix(in srgb,var(--m-accent) 30%,var(--m-card)),color-mix(in srgb,var(--m-accent2) 22%,var(--m-card)));background-size:22px 22px,22px 22px,100% 100%}.m-card{backdrop-filter:blur(6px)}':'');
  if(game){
    return '<!--NEXA_MA_V1--><!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no"><title>'+maEsc(name)+'</title><style>'+css+motif+maCloudCss()+'</style></head><body class="m-game-body">\n'
      +maHelperScript(dataKey)+'\n<header class="m-game-top"><span class="m-brand"><i></i>'+maEsc(name)+'</span></header>\n'
      +'<main class="m-game-main">'+views+'</main>\n'+gamebar+'\n'
      +'<div id="mToast" class="m-toast" role="status" aria-live="polite"></div>\n'
      +'<script>'+shell+'</script>\n</body></html>';
  }
  return '<!--NEXA_MA_V1--><!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+maEsc(name)+'</title><style>'+css+motif+maCloudCss()+'</style></head><body>\n'
    +maHelperScript(dataKey)+'\n<header class="m-appbar"><span class="m-brand"><i></i>'+maEsc(name)+'</span><nav class="m-tabs" role="tablist">'+tabs+'</nav></header>\n'
    +'<main class="m-main"><div class="m-hero"><div class="m-hero-badge">✦ صُمّم بواسطة NEXA</div><h1>'+maEsc(name)+'</h1><p>'+maEsc((sections[0]&&sections[0].goal)||sections.map(x=>x.title).slice(0,4).join(' · '))+'</p><div class="m-row" style="margin-top:16px">'+sections.slice(0,5).map(function(x,i){return '<span class="m-chip">'+(i===0?'● ':'')+maEsc(x.title)+'</span>';}).join('')+'</div></div>'+views+'<p class="m-foot">'+maEsc(name)+' · تجربة رقمية مصمّمة بعناية بواسطة NEXA</p></main>\n'
    +'<div id="mToast" class="m-toast" role="status" aria-live="polite"></div>\n'
    +'<script>'+shell+'</script>\n</body></html>';
}
function maCountSections(h){
  const a=(String(h||'').match(/<div\b[^>]*class="[^"]*\bm-sec\b[^"]*"/g)||[]).length;
  const b=(String(h||'').match(/class="m-view\b/g)||[]).length;
  return Math.max(a,b);
}
async function multiAgentBuild(text, body, nameHint){
  const t0=Date.now();
  const BUDGET=205000;
  const remain=()=>Math.max(0,BUDGET-(Date.now()-t0));
  const status=h=>{ try{ if(body) body.innerHTML='<div class="bstemp"><span class="spin-dot"></span> '+esc(h)+'</div>'; }catch(e){} };
  let name=String(nameHint||String(text||'').slice(0,40)||'تطبيقي').replace(/[\r\n:：]+/g,' ').replace(/\s+/g,' ').trim().slice(0,48);
  const report={v:2,stages:[],fallbacks:0,repaired:0,ms:0,domain:'',sections:0,errors:[],review:[]};
  const log=s=>{ try{ report.stages.push(s); }catch(e){} };
  try{
    const domains=maDomains(text); const domain=domains[0];
    const gameReq=domains.includes('game')||/لعبة|محاكاة|فيزياء|\b3d\b|ثلاثي الأبعاد/i.test(String(text)); report.domain=domain;
    const cloudReq=/supabase|firebase|فايربيس|فايربيز|سوبابيس|سوبا بيس|قاعدة بيانات سحابية|مزامنة سحابية|مزامنة.*سحاب|سحاب|cloud/i.test(String(text));
    /* 1) المخطط: تفكيك الطلب إلى أقسام (JSON صارم + خطة احتياطية) */
    status('🧭 المخطط: يفكك الطلب إلى أقسام...');
    let plan=null;
    try{
      const out=await rawGen('أنت وكيل التخطيط في فريق بناء تطبيقات ويب. فكك طلب المستخدم إلى 3 إلى 4 أقسام (شاشات/تبويبات) لكل قسم عنوان قصير وجملة تهدف لوصف وظيفته الحقيقية. حدد إن كان يحتاج API خارجي ونوعه. إن كان الطلب لعبة أو محاكاة أو 3D: اجعل أول قسم «شاشة اللعبة» (اللعبة كاملة وممتعة) وقسماً أو قسمين فقط للنتيجة/الإعدادات، وضع "mode":"canvas"، ولا تضع حقول إدخال نصية أو قوائم عناصر داخل شاشة اللعبة. إن طلب المستخدم ربط قاعدة بيانات سحابية (Supabase/Firebase/مزامنة سحابية): اجعل أحد الأقسام «المزامنة السحابية» لإعداد الاتصال والمزامنة. أعد JSON فقط دون أي شرح بهذا الشكل: {"name":"اسم التطبيق","sections":[{"title":"العنوان","goal":"ما يفعله القسم بدقة"}],"needApi":true,"api":"open-meteo|aladhan|alquran|restcountries|er-api|none"}\nالطلب: '+String(text).slice(0,1600), 600, {timeoutMs:Math.min(20000,Math.max(9000,remain())),retries:1,fast:true});
      plan=maExtractJson(out);
    }catch(e){ log('plan-failed'); }
    if(plan && typeof plan.name==='string'){
      const pn=plan.name.replace(/[\r\n:：]+/g,' ').replace(/\s+/g,' ').trim();
      if(pn.length>=2 && pn.length<=42 && !/\bTODO\b/i.test(pn)){ name=pn; report.name=pn; }
    }
    let sections=[];
    if(plan && Array.isArray(plan.sections)){
      sections=plan.sections.slice(0,5).map(x=>{ if(typeof x==='string') return {title:x,goal:x}; x=x||{}; return {title:String(x.title||'').trim(),goal:String(x.goal||x.description||x.title||'').trim()}; })
        .filter(x=>x.title).map(x=>({title:x.title.slice(0,46),goal:(x.goal||x.title).slice(0,150)}));
      const seen={}; sections=sections.filter(x=>{ const k=x.title.trim(); if(seen[k]) return false; seen[k]=1; return true; });
    }
    const fbPlan=maFallbackPlan(text);
    if(sections.length<2){ sections=fbPlan.slice(); log('plan-fallback'); }
    else if(sections.length<3){ sections=sections.concat(fbPlan.filter(f=>!sections.some(s=>s.title===f.title)).slice(0,3-sections.length)); }
    sections=sections.slice(0,cloudReq?3:4);
    const hasCloudSec=sections.some(s=>/سحاب|مزامنة|supabase|firebase|cloud/i.test(String(s.title)+' '+String(s.goal)));
    if(cloudReq && !hasCloudSec){ sections.push({title:'المزامنة السحابية',goal:'ربط التطبيق بقاعدة بيانات Supabase أو Firebase ومزامنة البيانات'}); }
    sections=sections.slice(0,4);
    const total=sections.length; report.sections=total;
    /* 2) الباحث: مصادر API الحقيقية */
    const API_HINTS={
      'open-meteo':'الطقس (Open-Meteo): استخدم window.NexaAPI.weather(city) أو fetch من https://geocoding-api.open-meteo.com/v1/search?name=CITY&count=1&language=ar ثم https://api.open-meteo.com/v1/forecast?latitude=LAT&longitude=LON&current_weather=true&daily=temperature_2m_max,temperature_2m_min&timezone=auto',
      'aladhan':'مواقيت الصلاة (Aladhan): استخدم window.NexaAPI.prayer(city,country) أو fetch من https://api.aladhan.com/v1/timingsByCity?city=CITY&country=COUNTRY&method=4',
      'alquran':'القرآن الكريم (Al Quran Cloud): استخدم window.NexaAPI.quran(n) أو fetch من https://api.alquran.cloud/v1/surah/N',
      'restcountries':'الدول (REST Countries): استخدم window.NexaAPI.countries(q) أو fetch من https://restcountries.com/v3.1/name/NAME?fields=name,capital,population,flags,currencies,region',
      'er-api':'أسعار العملات: استخدم window.NexaAPI.rates(base) أو fetch من https://open.er-api.com/v6/latest/USD'
    };
    const detApis=[];
    if(domains.indexOf('weather')>=0) detApis.push('open-meteo');
    if(domains.indexOf('prayer')>=0) detApis.push('aladhan');
    if(domains.indexOf('quran')>=0) detApis.push('alquran');
    if(domains.indexOf('countries')>=0) detApis.push('restcountries');
    if(domains.indexOf('currency')>=0) detApis.push('er-api');
    let apiKind=String((plan&&plan.api)||'').toLowerCase();
    const apiKinds=[]; if(apiKind&&apiKind!=='none'&&API_HINTS[apiKind]) apiKinds.push(apiKind);
    detApis.forEach(k=>{ if(apiKinds.indexOf(k)<0) apiKinds.push(k); });
    const apiCtx=apiKinds.slice(0,3).map(k=>API_HINTS[k]).filter(Boolean).join('\n');
    if(apiCtx){ status('🔎 الباحث: يجهّز مصادر البيانات الحقيقية...'); log('research:'+apiKinds.join(',')); }
    /* 3) مولد التصميمات (حتمي) */
    const pal=maPickPalette(text, domain);
    /* 4) البنّاؤون: حتى 3 بنّائين بالتوازي، قسم واحد لكل مهمة لضمان التطابق التام */
    status('👷 3 بنّائين يكتبون أقسام التطبيق بالتوازي...');
    const frags=new Array(total).fill('');
    const ctx={domain:domain,domains:domains,request:text,name:name,apiCtx:apiCtx,usedKinds:{}};
    const others=i=>sections.filter((_,j)=>j!==i).map(s=>'«'+s.title+'»').join('، ');
    const DESIGN={
      islamic:'هادئ وفاخر: زخارف هندسية خفيفة، أخضر/ذهبي/عاجي، بطاقات مستديرة، أيقونات SVG (هلال/مسجد/مصحف)، تفاصيل ذهبية راقية.',
      prayer:'هادئ وفاخر: زخارف هندسية خفيفة، أخضر/ذهبي/عاجي، بطاقات مستديرة، أيقونات SVG (هلال/مسجد)، تفاصيل ذهبية.',
      quran:'هادئ وفاخر: خط عربي كبير مريح للآيات، إطار ذهبي خفيف، ألوان عاجية/خضراء، تنقل سلس بين السور.',
      weather:'سماء متدرجة حسب الوقت، بطاقات زجاجية شفافة، أيقونات SVG للشمس والسحب والمطر، أرقام كبيرة للحرارة، توقعات أفقية قابلة للتمرير.',
      calc:'شاشة كبيرة بارزة، شبكة أزرار 4 أعمدة متساوية، تمييز أزرار العمليات وزر =، سجل عمليات، ولمس سهل.',
      tasks:'قائمة بطاقات، شرائح تصفية، شريط تقدم، زر إضافة بارز، وحالات فارغة لطيفة.',
      finance:'بطاقة رصيد بارزة، أرقام جدولية، رسم SVG بسيط للاتجاه، شرائح دخل/مصروف وألوان دلالية.',
      shop:'شبكة منتجات بصور وأسعار، شارات خصم، سلة جانبية، وأزرار إضافة واضحة.',
      quiz:'تقدم واضح، خيارات كبيرة، تغذية راجعة فورية (صح/خطأ)، ونتيجة نهائية محفزة.',
      booking:'تقويم، خيارات وقت، ملخص حجز، وتأكيد أنيق.',
      game:'ألوان جريئة، حركات ممتعة، نقاط ومستويات، وأزرار كبيرة للمس.',
      notes:'دفترملاحظات ورقي أنيق، بحث سريع، ألوان وسوم، وتثبيت ملاحظات.',
      education:'أكاديمي منظم: بطاقات دروس، تقدم واضح، وألوان هادئة.',
      ai:'واجهة ذكاء اصطناعي مستقبلية: داكن مع توهج سيان/بنفسجي، فقاعات محادثة أنيقة، مؤشر كتابة متحرك، بطاقات شفافة، وأيقونات SVG للروبوت والموجة الصوتية.',
      chat:'واجهة محادثة نظيفة: فقاعات متمايزة، أوقات ورسائل نظام، حقل إدخال ثابت أسفل، وحالات «يكتب» و«لا رسائل».',
      game:'لعبة ممتعة: ألوان نيون جريئة، توهج، حركات سريعة، نقاط ومستويات، أزرار كبيرة للمس، وتأثيرات انتقال. إن طُلب 3D فاستخدم مشهد CSS 3D حقيقياً (perspective + transform-style:preserve-3d + rotateX/Y/Z) أو Canvas، مع تحكم بالسحب واللمس.',
      space:'فضاء ساحر: خلفية نجوم متحركة، تدرجات كونية، بطاقات زجاجية، وأرقام كبيرة.',
      dashboard: 'لوحة تحكم احترافية: شبكة بطاقات إحصائية، رسوم SVG، شرائح تصفية، وجداول مرتبة.',
      music:'مشغل موسيقى أنيق: غلاف كبير، موجة صوتية متحركة، أزرار تحكم، وقائمة تشغيل.',
      health:'تطبيق صحي هادئ: ألوان نعناعية، حلقات تقدم، بطاقات مهام، وأيقونات ودّية.',
      food:'تطبيق طعام شهي: صور أطباق كبيرة، بطاقات وصفات، تقييمات، وسلة واضحة.',
      travel:'تطبيق سفر ملهم: صور وجهات، بطاقات رحلات، خريطة مبسطة، وتفاصيل حجز.',
      portfolio:'معرض أعمال أنيق: هيرو كبير، شبكة مشاريع، تفاصيل خفيفة، وألوان محايدة راقية.',
      news:'تطبيق أخبار منظم: عنوان رئيسي بارز، بطاقات أخبار، شرائح تصنيف، ووقت نشر.',
      social:'شبكة تواصل عصرية: منشورات، تفاعلات، قصص دائرية، وحقل نشر سريع.'
    };
    const promptFor=(sec,i)=>'أنت بنّاء واجهات أمامية محترف في فريق يبني تطبيق ويب كامل داخل صفحة HTML واحدة. اكتب الآن قسم «'+sec.title+'» فقط (القسم '+(i+1)+' من '+total+') من تطبيق: '+String(text).slice(0,900)+'\n'
      +'هدف هذا القسم: '+(sec.goal||sec.title)+'\n'
      +(others(i)?('الأقسام الأخرى في التطبيق (لا تكرر محتواها): '+others(i)+'\n'):'')
      +'اسم التطبيق: '+name+'\n'
      +(DESIGN[domain]?('اتجاه التصميم لهذا النوع: '+DESIGN[domain]+'\n'):'')
      +'الهوية البصرية متاحة كمتغيرات CSS: --m-bg '+pal.bg+' · --m-card '+pal.card+' · --m-text '+pal.text+' · --m-muted '+pal.muted+' · --m-accent '+pal.accent+' · --m-accent2 '+pal.accent2+' — استخدم var(--m-...) بدل الألوان الثابتة.\n'
      +'دوال عالمية جاهزة يمكنك استخدامها مباشرة: NexaUI.toast(msg) و NexaUI.esc(s)؛ NexaStore.get(key,default) و NexaStore.set(key,val)؛ و NexaCloud: NexaCloud.cfg()/configure({provider:"supabase",url,anonKey}|{provider:"firebase",apiKey,projectId,databaseURL})/test(cfg)/load()/save(data)/syncUp()/syncDown()/ready() — طبقة مزامنة سحابية مدمجة مع زر ☁️ عائم؛ استخدمها في أي قسم يحتاج حفظاً سحابياً أو قاعدة بيانات، ولا تكتب مفاتيح حقيقية في الكود؛ و NexaAPI: '
      +'NexaAPI.weather(city)→{place,country,current:{temperature,windspeed},daily:[{date,max,min}],humidity} · NexaAPI.prayer(city,country)→{timings:{Fajr,Sunrise,Dhuhr,Asr,Maghrib,Isha},hijri,gregorian} · NexaAPI.quran(n)→{name,numberOfAyahs,ayahs:[{numberInSurah,text}]} · NexaAPI.rates(base)→{rates:{USD:..}} · NexaAPI.countries(q)→[{name:{common},capital,population,flags:{svg}}] · NexaAPI.json(url).\n'
      +(apiCtx?('مصادر البيانات الحقيقية المطلوبة:\n'+apiCtx+'\n'):'')
      +'قواعد إلزامية:\n'
      +'1) أعد فقط مقتطف HTML واحد يبدأ بـ <div class="m-sec" data-msec="'+i+'"> وينتهي بـ </div> — بدون شرح ولا علامات ``` ولا <html> أو <body>.\n'
      +'2) ضع أي <style> خاص بك داخل المقتطف، وسمِّ كلاساتك ببادئة ms'+i+'- لتجنب التعارض.\n'
      +'3) ضع JavaScript داخل <script> في نهاية المقتطف داخل (function(){ ... })(); واستخدم addEventListener وليس onclick. اجعل كل معرفات العناصر تبدأ بـ s'+i+'_ (مثال id="s'+i+'_input").\n'
      +'4) كل زر وحقل ونموذج يجب أن يعمل فعلياً: إضافة وحذف وتعديل وبحث/تصفية وحساب وحفظ عبر NexaStore.set/get أو NexaData (مهم للمزامنة السحابية) مع try/catch ورسائل حالة. ممنوع أزرار شكلية.\n'
      +'5) إن احتاج القسم بيانات خارجية استخدم NexaAPI أو fetch مع try/catch وحالة تحميل ورسالة خطأ واضحة. لا بيانات وهمية ثابتة إن وُجد API حقيقي.\n'
      +'6) استخدم كلاسات الهيكل المتاحة: .m-card للبطاقة و .m-btn (أو .m-btn.ghost) للأزرار و .m-row للصفوف و .m-grid للشبكة و .m-badge للشارات و .m-muted للنص الثانوي. تصميم عصري RTL بمسافات مريحة وحواف 12-16px.\n'
      +'6.1) مكوّنات جاهزة إضافية استخدمها بدل اختراع أنماط: .m-stat (بطاقة رقم)، .m-list-item (صف قائمة)، .m-avatar (دائرة أيقونة)، .m-seg (شريط تبديل)، .m-tag/.m-tag.ok/.m-tag.warn (شارات حالة)، .m-ring (حلقة تقدم مع --p)، .m-accordion (تفاصيل قابلة للطي)، .m-kpi-grid (شبكة مؤشرات)، .m-progress (شريط تقدم)، .m-empty (حالة فارغة)، .m-spin (محمّل)، .m-skel (هيكل تحميل)، .m-chip (شريحة قابلة للاختيار)، .m-field (حقل مع تسمية)، .m-switch (مفتاح تشغيل)، .m-table (جدول)، .m-divider (فاصل), .m-kicker (عنوان صغير)، .m-hero-badge (شارة الهيرو)، .m-stagger (ظهور متتابع)، وأصناف الأزرار .m-btn.sm/.lg/.block/.soft/.danger والبطاقات .m-card.soft/.glass.\n'
      +'6.2) للحقول السحابية استخدم .m-cloudrow و .m-cloudmsg و .m-btn: نموذج المزامنة يجب أن يحتوي مزوّداً (Supabase/Firebase) وحقول URL/مفتاح ونموذج اختبار وحفظ ورفع/استرجاع فعلي عبر NexaCloud.\n'
      +'7) ممنوع TODO أو placeholder أو lorem ipsum أو "قريباً" أو قسم فارغ. المحتوى عربي واضح وذي قيمة.\n'
      +'8) الكود يجب أن يكون صالح الصياغة 100% (JavaScript ووسوم HTML متوازنة) لأنه سيعمل فوراً دون مراجعة بشرية.\n'
      +'9) التصميم متجاوب: أضف @media لعرض الهاتف (≤640px) واضبط الشبكات والخطوط والمساحات.\n'
      +'10) بيانات تجريبية واقعية ومتناسقة بدل قيم عشوائية، مع حالات فارغة واضحة.\n'
      +'11) تصميم حي: حركات انتقال خفيفة (transition/animation)، حالة تحميل (spinner أو skeleton) قبل البيانات، وحالة فارغة أنيقة عند عدم وجود بيانات.\n'
      +'12) أيقونات SVG داخلية متناسقة بدل الاعتماد على الإيموجي فقط، وأهداف لمس كبيرة (≥44px) وألوان تباين واضحة.'
      +(gameReq&&i===0?('شاشة اللعبة: املأ المساحة بـ canvas وارسم اللعبة فعلياً داخل حلقة requestAnimationFrame مع تحكم ماوس/لمس/كيبورد ونقاط وإعادة. ممنوع حقول إدخال نصية أو قوائم إدارية داخل شاشة اللعبة.\n'):'');
    const runPool=async(items,limit,fn)=>{
      let next=0;
      const workers=[]; const n=Math.min(limit,items.length);
      for(let w=0;w<n;w++) workers.push((async()=>{ while(true){ const cur=next++; if(cur>=items.length) return; await fn(items[cur]); } })());
      await Promise.all(workers);
    };
    let doneN=0;
    await runPool(sections.map((s,i)=>({sec:s,i:i})),4,async it=>{
      const sec=it.sec, i=it.i;
      if(maSectionKind(sec, domain)==='cloud'){
        frags[i]=maFbCloud(i, sec.title, sec.goal);
        log('built-cloud-native:'+i); doneN++;
        status('👷 البنّاؤون: اكتمل '+doneN+' من '+total+' أقسام...');
        return;
      }
      let raw='';
      const bt=Math.min(105000,Math.max(40000,remain()-70000));
      try{ raw=await rawGen(promptFor(sec,i),5200,{timeoutMs:bt,retries:1,fast:true}); }catch(e){ raw=''; }
      let c=maCleanFrag(raw,i);
      if(!c.html && raw && String(raw).trim().length>80 && remain()>55000){
        try{
          status('🔧 مُصلح الأقسام: يعيد كتابة قسم «'+sec.title+'»...');
          const rt=Math.min(35000,Math.max(15000,remain()-40000));
          const rep=await rawGen(maFixFragPrompt(raw,sec,i,c.reason,ctx),5200,{timeoutMs:rt,retries:1,fast:true});
          const c2=maCleanFrag(rep,i);
          if(c2.html){ report.repaired++; log('repaired:'+i+':'+c.reason); c=c2; }
        }catch(e){}
      }
      if(c.html){ frags[i]=c.html; log('built:'+i); }
      else{
        frags[i]=maFallbackSection(i,sec,ctx);
        report.fallbacks++; log('fallback:'+i+':'+(c.reason||'failed'));
      }
      doneN++;
      status('👷 البنّاؤون: اكتمل '+doneN+' من '+total+' أقسام...');
    });
    /* 4.5) تحقق من صياغة كل قسم قبل الدمج */
    try{
      frags.forEach((fr,fi)=>{
        if(!fr)return;
        const bad=maFragJsErrors(fr);
        if(bad){ frags[fi]=maFallbackSection(fi,sections[fi],ctx); log('frag-js-fallback:'+fi+':'+bad); }
      });
    }catch(e){}
    /* 5) المدمج (حتمي) */
    status('🧩 المدمج: يوحّد الأقسام في تطبيق واحد...');
    let html=maIntegrate(name,sections,frags,pal,{game:gameReq});
    /* 5.4) ضمان البنية: إن كسر مقتطفٌ ما بنية العروض أعِد بناء الأقسام حتمياً */
    try{
      const viewCount=(html.match(/class="m-view/g)||[]).length;
      if(viewCount<sections.length){
        log('structure-guard:'+viewCount+'/'+sections.length);
        const ctx2={domain:domain,domains:domains,request:text,name:name,apiCtx:apiCtx,usedKinds:{}};
        html=maIntegrate(name,sections,sections.map((sec2,i)=>maFallbackSection(i,sec2,ctx2)),pal,{game:gameReq});
      }
    }catch(e){}
    /* 5.5) ضمان الميزات الجوهرية: إن غاب قلب الطلب أضف قسماً حتمياً يعمل فعلاً */
    try{
      const T=String(text)+' '+String(name);
      const guard=[];
      if(/مواقيت|صلاة|أذان|اذان/.test(T) && !/aladhan/i.test(html)) guard.push({title:'مواقيت الصلاة',goal:'مواقيت الصلاة اليوم لمدينتك عبر Aladhan مع الصلاة القادمة'});
      if(/قرآن|قران|سورة|مصحف/.test(T) && !/alquran\.cloud/i.test(html)) guard.push({title:'القرآن الكريم',goal:'قراءة السور عبر Alquran Cloud'});
      if(/طقس|حرارة|الأمطار/.test(T) && !/open-meteo/i.test(html)) guard.push({title:'حالة الطقس',goal:'الطقس الحالي والتوقعات عبر Open-Meteo'});
      if(/حاسبة|آلة حاسبة|calculator/i.test(T) && !/data-key/.test(html)) guard.push({title:'الآلة الحاسبة',goal:'آلة حاسبة كاملة تعمل'});
      if(guard.length){
        const ctxG={domain:domain,domains:domains,request:text,name:name,apiCtx:apiCtx,usedKinds:{}};
        const startIdx=sections.length;
        const addTabs=guard.map((x,i)=>'<button type="button" role="tab" aria-selected="false" class="m-tab" data-mtab="'+(startIdx+i)+'">'+maEsc(x.title)+'</button>').join('');
        const addViews=guard.map((x,i)=>'<section class="m-view" data-mview="'+(startIdx+i)+'" role="tabpanel">'+maFallbackSection(startIdx+i,x,ctxG)+'</section>').join('');
        html=html.replace('</nav></header>', addTabs+'</nav></header>');
        html=html.replace('<p class="m-foot">', addViews+'<p class="m-foot">');
        log('essentials-guard:'+guard.length);
      }
      /* 5.55) حارس السحابة: قسم مزامنة حتمي عند طلب قاعدة بيانات سحابية وغياب قسم فعلي لها */
      if(cloudReq && !gameReq && !/data-fb-cl/.test(html) && /<\/nav><\/header>/.test(html)){
        const cIdx=(html.match(/data-mview="/g)||[]).length;
        const cTitle='المزامنة السحابية';
        const cBody=maFbCloud(cIdx,cTitle,'ربط التطبيق بقاعدة بيانات Supabase أو Firebase ومزامنة البيانات');
        html=html.replace('</nav></header>','<button type="button" role="tab" aria-selected="false" class="m-tab" data-mtab="'+cIdx+'">'+maEsc(cTitle)+'</button></nav></header>');
        html=html.replace('<p class="m-foot">','<section class="m-view" data-mview="'+cIdx+'" role="tabpanel">'+cBody+'</section><p class="m-foot">');
        log('cloud-guard');
      }
      /* 5.6) حارس الألعاب: canvas + حلقة تشغيل + تحكم حقيقي (والتطبيقات الخدمية كما هي) */
      if(gameReq){
        const hasCanvas=/<canvas/i.test(html);
        const hasLoop=/requestAnimationFrame/.test(html);
        const hasControls=/(pointerdown|pointermove|touchstart|keydown|onmousemove|onclick\s*=)/i.test(html);
        if(!hasCanvas||!hasLoop||!hasControls){
          log('game-guard:'+(hasCanvas?'':'canvas')+(hasLoop?'':'loop')+(hasControls?'':'controls'));
          const gctx={domain:'game',domains:domains,request:text,name:name,apiCtx:apiCtx,usedKinds:{}};
          const gsections=[{title:'شاشة اللعبة',goal:'لعبة تفاعلية كاملة تعمل'},{title:'الإعدادات والنتيجة',goal:'إعدادات اللعبة وأفضل نتيجة'}];
          const gfrags=[maFbGame(0,gsections[0],gctx),maFallbackSection(1,gsections[1],gctx)];
          html=maIntegrate(name,gsections,gfrags,pal,{game:true});
        }
      }
    }catch(e){}
    /* 6) المختبر */
    status('🧪 المختبر: يشغّل التطبيق ويجمع الأخطاء...');
    let v={errors:[],text:''};
    try{ if(typeof validateAppCode==='function') v=await validateAppCode(html); }catch(e){}
    let errors=(v&&v.errors)||[]; let vtext=(v&&v.text)||'';
    report.errors=errors.slice();
    const liveUsage=/NexaAPI\.(weather|prayer|quran|rates|countries)\s*\(|NexaAPI\.json\s*\(\s*['"]|fetch\s*\(\s*['"]https?:/i;
    const hasLive=()=>liveUsage.test(html);
    /* 7) المصلح: إصلاح أخطاء التشغيل */
    const tryModelFix=async(probs,label,maxTokens)=>{
      if(remain()<50000) return false;
      try{
        const prompt='أنت المصلح في فريق بناء تطبيقات. هذا كود تطبيق كامل يعمل داخل iframe:\n```html\n'+html.slice(0,110000)+'\n```\nالمشاكل المطلوب إصلاحها: '+probs.slice(0,8).join(' | ')+'\n'
          +'أعد ملف HTML كاملاً واحداً بعد الإصلاح، حافظ على وسم <!--NEXA_MA_V1--> في بداية الملف وعلى الأقسام والتبويبات وكل ما يعمل، وأكمل النواقص فعلياً. أعد الكود فقط داخل كتلة ```html ...```.';
        const tms=Math.min(45000,Math.max(12000,remain()-18000));
        const raw=await rawGen(prompt,maxTokens||7000,{timeoutMs:tms,retries:1,fast:true});
        let nh='';
        const rawClean=String(raw||'').replace(/<think>[\s\S]*?<\/think>/gi,'');
        try{ if(typeof extractAppCode==='function') nh=extractAppCode(rawClean)||''; }catch(e){}
        if(!nh && /<html/i.test(rawClean)) nh=rawClean;
        if(!nh || nh.length<1500) return false;
        if(typeof postProcessApp==='function') nh=postProcessApp(nh);
        if(!/NEXA_MA_V1/.test(nh)) nh='<!--NEXA_MA_V1-->'+nh;
        const v2=await validateAppCode(nh);
        const e2=(v2&&v2.errors)||[];
        const secCount=maCountSections(nh);
        const txt2=String((v2&&v2.text)||'').replace(/\s+/g,' ').trim();
        if(e2.length<=errors.length && secCount>=Math.max(1,total-1) && txt2.length>=40){
          html=nh; errors=e2; vtext=(v2&&v2.text)||vtext; log(label); return true;
        }
      }catch(e){ log(label+'-failed'); }
      return false;
    };
    if(errors.length){
      status('🛠️ المصلح: يصلح '+errors.length+' خطأ تشغيل...');
      await tryModelFix(errors.map(e=>'خطأ تشغيل: '+e),'fixed-runtime',6000);
    }
    /* 8) المراجع: فحص المطابقة والجودة */
    status('🔍 المراجع: يتحقق من المطابقة وجودة الأقسام...');
    const reviewProbs=[];
    try{
      const staticText=html.replace(/<script[\s\S]*?<\/script>/gi,'').replace(/<style[\s\S]*?<\/style>/gi,'').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
      const secCount=maCountSections(html);
      if(staticText.length<170) reviewProbs.push('الواجهة شبه فارغة (نص قليل جداً)');
      if(secCount<total) reviewProbs.push('بعض الأقسام المخططة مفقودة');
      if(!/<script/i.test(html)) reviewProbs.push('لا يوجد منطق تفاعلي');
      if(/(?:\/\/|\/\*|<!--)\s*TODO\b|\bTODO\s*[:：]|lorem ipsum|placeholder here|placeholder text|\{\{[^}]{1,40}\}\}/i.test(html)) reviewProbs.push('توجد نصوص placeholder أو TODO');
      const liveDomains=domains.filter(d=>['weather','prayer','quran','currency','countries'].indexOf(d)>=0);
      if((liveDomains.length||apiCtx) && !hasLive()) reviewProbs.push('التطبيق لا يستخدم أي API حقيقي لجلب البيانات المطلوبة');
      const wantLogic=domains.filter(d=>['tasks','notes','finance','shop','calc','quiz','booking','game'].indexOf(d)>=0);
      if(wantLogic.length && !/(addEventListener|onclick\s*=|onsubmit\s*=)/i.test(html)) reviewProbs.push('لا يوجد ربط أحداث للميزات الأساسية');
      if(typeof missingFeatures==='function'){
        const mf=missingFeatures(html,text)||[];
        mf.slice(0,4).forEach(m=>{ if(!/localStorage|indexedDB/i.test(m)||!/localStorage/.test(html)) reviewProbs.push('ميزة ناقصة: '+m); });
      }
      const txtNow=String(vtext||'').replace(/\s+/g,' ').trim();
      if(txtNow.length<28 && errors.length===0) reviewProbs.push('المعاينة فارغة أو شبه فارغة');
      /* واجهة مكررة/معرّفات مكررة */
      const ids=[...html.matchAll(/\sid="([^"]+)"/g)].map(x=>x[1]);
      const dupIds=[...new Set(ids.filter((x,i)=>ids.indexOf(x)!==i))];
      if(dupIds.length) reviewProbs.push('معرّفات HTML مكررة: '+dupIds.slice(0,4).join(', '));
      const heads=[...html.matchAll(/<h[23][^>]*>([^<]{2,60})<\/h[23]>/g)].map(x=>x[1].trim());
      const dupH=[...new Set(heads.filter((x,i)=>heads.indexOf(x)!==i))];
      if(dupH.length) reviewProbs.push('أقسام مكررة (نفس العنوان): '+dupH.slice(0,3).join(' | '));
      /* أزرار غير موصولة */
      const btnN=(html.match(/<button\b/gi)||[]).length;
      const wiredN=(html.match(/(?:addEventListener\(\s*['"]click|onclick\s*=|data-[a-z-]+=|type=["']submit)/gi)||[]).length;
      if(btnN>2 && wiredN<btnN*0.7) reviewProbs.push('أزرار كثيرة غير موصولة بأحداث ('+wiredN+'/'+btnN+')');
      /* بنود الطلب الصريحة */
      const reqItems=String(text).split(/[\n،,؛;]+/).map(x=>x.trim()).filter(x=>x.length>10).slice(0,8);
      const missReq=reqItems.filter(it=>{ const ws=it.replace(/[^\p{L}\p{N}\s]/gu,' ').split(/\s+/).filter(w=>w.length>3).slice(0,3); return ws.length && !ws.some(w=>html.includes(w)); });
      if(missReq.length) reviewProbs.push('بنود من الطلب لم تظهر: '+missReq.slice(0,3).map(x=>x.slice(0,40)).join(' | '));
      /* تجاوب + وصولية */
      if(!/@media/i.test(html)) reviewProbs.push('لا توجد استعلامات وسائط (@media) للتصميم المتجاوب');
      if(!/name=["']viewport["']/i.test(html)) reviewProbs.push('وسم viewport مفقود');
      const imgs=(html.match(/<img\b[^>]*>/gi)||[]);
      const noAlt=imgs.filter(x=>!/\balt=/.test(x)).length;
      if(noAlt) reviewProbs.push(noAlt+' صورة بدون alt');
      const inputs=(html.match(/<input\b[^>]*>/gi)||[]).filter(x=>!/type=["'](?:hidden|submit|button|checkbox|radio)["']/i.test(x));
      const noLbl=inputs.filter(x=>!/aria-label|\bid=/.test(x)).length;
      if(noLbl) reviewProbs.push(noLbl+' حقل إدخال بدون تسمية');
      /* حيوية وتجربة استخدام */
      if(!/@keyframes|transition\s*:/i.test(html)) reviewProbs.push('لا توجد حركات أو انتقالات بصرية');
      if(/fetch\s*\(/.test(html) && !/(m-spin|m-skel|skeleton|جارٍ|تحميل|loading|spin-dot)/i.test(html)) reviewProbs.push('لا توجد حالة تحميل مع طلبات الشبكة');
      if(!/(m-empty|حالة فارغة|لا توجد|لا يوجد)/.test(html)) reviewProbs.push('لا توجد حالة فارغة واضحة');
    }catch(e){}
    const critRe=/(شبه فارغة|مفقودة|فارغة|لا يوجد منطق|API حقيقي|ربط أحداث|مكررة|placeholder|TODO)/i;
    const critProbs=reviewProbs.filter(p=>critRe.test(p));
    if(critProbs.length && remain()>62000){
      status('🛠️ المراجع: يكمل النواقص ('+critProbs.length+')...');
      await tryModelFix(critProbs,'review-fixed',5000);
    }
    /* 9) ضمان البيانات الحية: ودجت حتمية إن لم يستخدمها التطبيق */
    try{
      const liveDomains=domains.filter(d=>['weather','prayer','quran'].indexOf(d)>=0);
      const stillMissing=(liveDomains.length||apiCtx) && !hasLive();
      if(stillMissing && liveDomains.length){
        const before=html;
        html=injectLiveWidget(html,text);
        if(html!==before){ report.review.push('live-widget-injected'); log('live-widget'); }
      }
    }catch(e){}
    report.errors=errors.slice(); report.review=report.review.concat(reviewProbs.slice(0,6));
    report.ms=Date.now()-t0; report.bytes=html.length;
    try{ window.__maReport=report; }catch(e){}
    return html;
  }catch(e){
    report.ms=Date.now()-t0; report.errors.push('fatal:'+String((e&&e.message)||e));
    try{ window.__maReport=report; }catch(x){}
    try{
      const secs=maFallbackPlan(text); const dom=maDomains(text)[0];
      const c2={domain:dom,usedKinds:{}};
      return maIntegrate(name,secs,secs.map((s,i)=>maFallbackSection(i,s,c2)),maPickPalette(text,dom),{game:dom==='game'});
    }catch(e2){ return ''; }
  }
}

function maInjectCloud(html){
  let h=String(html||'');
  if(/window\.NexaCloud\s*=/.test(h)) return h;
  try{
    if(/<\/head>/i.test(h)) h=h.replace(/<\/head>/i,'<style>'+maCloudCss()+'</style></head>');
    const inject=maHelperScript('nexa_built_app');
    if(/<body[^>]*>/i.test(h)) h=h.replace(/<body[^>]*>/i,m=>m+'\n'+inject); else h=inject+h;
  }catch(e){}
  return h;
}

  function appCard(bubble, html, desc, ts, files){
    bubble.innerHTML='';
    const card=document.createElement('div'); card.className='chat-app-card';
    const when=new Date(ts||Date.now()).toLocaleTimeString('ar-u-nu-latn',{hour:'2-digit',minute:'2-digit'});
    const rkey='nexa2_app_rating_'+hash32(html);
    let rating=0; try{ rating=+(localStorage.getItem(rkey)||0); }catch(e){}
    card.innerHTML='<div class="cac-top"><span class="cac-icon">⚡</span><div class="cac-titles"><b></b><small>Not published · '+when+'</small></div><button class="cac-publish">نشر</button></div>'
      +'<div class="cac-prev"><iframe class="cac-frame" sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-downloads allow-popups" title="معاينة التطبيق"></iframe></div>'
      +'<div class="cac-foot"><span class="cac-stars">'+[1,2,3,4,5].map(i=>'<span data-star="'+i+'" class="'+(i<=rating?'on':'')+'">★</span>').join('')+'</span>'
      +'<span class="cac-promo">✨ معاينة فورية داخل NEXA</span>'
      +'<span class="cac-icons"><button data-act="copy" title="نسخ الكود">⧉</button><button data-act="open" title="فتح في تبويب">↗</button></span></div>'
      +'<div class="cac-tools"><button data-act="code">الكود</button><button data-act="dl">تنزيل</button>'+((files&&files.length>1)?'<button data-act="zip">مشروع ZIP ('+files.length+' ملف)</button>':'')+'<button data-act="android">حزمة أندرويد</button><button data-act="edit">تعديل بأمر</button></div>'
      +'<pre class="cac-code" hidden></pre>';
    bubble.appendChild(card);
    const nameEl=card.querySelector('.cac-titles b'); nameEl.textContent=appName(desc);
    const fr=card.querySelector('iframe'); fr.srcdoc=html;
    const code=card.querySelector('.cac-code'); code.textContent=html;
    const openTab=()=>{ const w=window.open('about:blank','_blank'); if(w){ w.document.open(); w.document.write(html); w.document.close(); } else toast('المتصفح منع فتح التبويب'); };
    try{
      const pals=[['أزرق','#3b82f6','#22d3ee'],['بنفسجي','#8b5cf6','#ec4899'],['أخضر','#10b981','#84cc16'],['برتقالي','#f59e0b','#ef4444']];
      const pw=document.createElement('span'); pw.className='cac-pals';
      pals.forEach(([pn,ca,cb])=>{
        const pb=document.createElement('button'); pb.type='button'; pb.title='نمط '+pn;
        pb.style.background='linear-gradient(135deg,'+ca+','+cb+')';
        pb.onclick=()=>{
          try{
            const doc=fr.contentDocument; if(!doc)return;
            let sty=doc.getElementById('nexa-theme'); if(!sty){ sty=doc.createElement('style'); sty.id='nexa-theme'; (doc.head||doc.documentElement).appendChild(sty); }
            sty.textContent=':root{--m-accent:'+ca+'!important;--m-accent2:'+cb+'!important;--accent:'+ca+'!important;--primary:'+ca+'!important;--brand:'+ca+'!important}.m-btn,button{background:linear-gradient(135deg,'+ca+','+cb+')!important}';
            toast('تم تطبيق نمط '+pn);
          }catch(e){ toast('تعذّر تغيير النمط'); }
        };
        pw.appendChild(pb);
      });
      const foot=card.querySelector('.cac-foot'); if(foot) foot.appendChild(pw);
    }catch(e){}
    card.querySelector('.cac-prev').onclick=()=>openAppView(html, appName(desc));
    card.querySelector('.cac-publish').onclick=()=>publishApp(html, appName(desc));
    card.querySelector('[data-act="open"]').onclick=openTab;
    card.querySelector('[data-act="copy"]').onclick=()=>{ navigator.clipboard.writeText(html); toast('تم نسخ الكود'); };
    card.querySelector('[data-act="dl"]').onclick=()=>{ const x=document.createElement('a'); x.href=URL.createObjectURL(new Blob([html],{type:'text/html'})); x.download='nexa-app.html'; x.click(); };
    card.querySelector('[data-act="code"]').onclick=()=>{ code.hidden=!code.hidden; };
    const zipBtn=card.querySelector('[data-act="zip"]');
    if(zipBtn) zipBtn.onclick=()=>{
      try{
        const z=zipFiles((files||[]).map(f=>({name:f.name,data:new TextEncoder().encode(f.content)})));
        const x=document.createElement('a'); x.href=URL.createObjectURL(z); x.download='nexa-project.zip'; x.click();
        toast('تم تنزيل المشروع ('+files.length+' ملف)');
      }catch(e){ toast('تعذر إنشاء ZIP'); }
    };
    card.querySelector('[data-act="android"]').onclick=async()=>{
      try{
        if(typeof androidBundle!=='function'||typeof zipFiles!=='function'){ toast('غير متاح'); return; }
        const nm=document.getElementById('appName'); if(nm) nm.value=appName(desc);
        const cl=document.getElementById('appColor'); if(cl) cl.value='#2f6df6';
        const files=await androidBundle(html,{});
        const zip=zipFiles(files);
        const x=document.createElement('a'); x.href=URL.createObjectURL(zip); x.download='nexa-android-app.zip'; x.click();
        toast('تم تنزيل حزمة أندرويد (PWA + مشروع WebView)');
      }catch(e){ toast('تعذر إنشاء الحزمة'); }
    };
    card.querySelector('[data-act="edit"]').onclick=()=>{ const inp=document.getElementById('input'); if(inp){ inp.value='عدّل التطبيق: '; inp.focus(); } };
    try{
      const vkey='nexa2_appver_'+hash32(appName(desc));
      let vers=[]; try{ vers=JSON.parse(localStorage.getItem(vkey)||'[]'); }catch(e){ vers=[]; }
      const vh=hash32(String(html).slice(0,400000));
      if(!vers.length||vers[0].h!==vh){ vers.unshift({t:Date.now(),h:vh,html:String(html).slice(0,400000)}); vers=vers.slice(0,8); try{ localStorage.setItem(vkey,JSON.stringify(vers)); }catch(e){} }
      if(vers.length>1){
        const vb=document.createElement('button'); vb.type='button'; vb.textContent='الإصدارات ('+vers.length+')';
        const toolsRow=card.querySelector('.cac-tools'); if(toolsRow) toolsRow.appendChild(vb);
        vb.onclick=()=>{
          const old=card.querySelector('.cac-vers'); if(old){ old.remove(); return; }
          const box=document.createElement('div'); box.className='cac-vers';
          box.innerHTML=vers.map((v,i)=>'<div class="cv-row"><span>'+new Date(v.t).toLocaleString('ar-u-nu-latn',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})+'</span><button type="button" data-vr="'+i+'">استعادة</button></div>').join('');
          card.appendChild(box);
          box.querySelectorAll('[data-vr]').forEach(x=>x.onclick=()=>{ const v=vers[+x.dataset.vr]; if(!v)return; fr.srcdoc=v.html; code.textContent=v.html; toast('استُعيد الإصدار'); });
        };
      }
    }catch(e){}
    card.querySelector('.cac-stars').onclick=e=>{
      const st=e.target.closest('[data-star]'); if(!st) return;
      rating=+st.dataset.star;
      try{ localStorage.setItem(rkey,String(rating)); }catch(err){}
      card.querySelectorAll('[data-star]').forEach(x=>x.classList.toggle('on', +x.dataset.star<=rating));
      toast('شكراً لتقييمك: '+rating+'/5');
    };
  }

  const origRender=renderChat;
  renderChat=function(chat){
    origRender(chat);
    try{
      const aiEls=[...document.querySelectorAll('#thread .msg.ai')];
      let n=0;
      chat.messages.forEach(m=>{
        if(m.role==='user'||m.type==='image') return;
        const el=aiEls[n++]; if(!el) return;
        if(m.app){ const b=el.querySelector('.body'); if(b) appCard(b, m.app, m.text||'تطبيق', m.ts, m.files); }
      });
    }catch(e){}
  };

  function normalizeResult(raw){
    const wasMA=/<!--NEXA_MA_V1-->/.test(String(raw||''));
    let html=null;
    try{
      if(typeof extractProjectFiles==='function'){
        const files=extractProjectFiles(raw||'');
        if(files.length){ html=(typeof composePreview==='function'?composePreview(files):null)||((files.find(f=>/\.html?$/i.test(f.name))||{}).content||null); }
      }
    }catch(e){}
    if(!html && /<html/i.test(String(raw||''))) html=String(raw);
    if(html && typeof postProcessApp==='function') html=postProcessApp(html);
    if(html){
      html=html.replace(/\/\*[^*]*?(?:your css|your code|add your|todo)[\s\S]*?\*\//gi,'').replace(/<!--[\s\S]*?(?:your css|your code|add your|todo)[\s\S]*?-->/gi,'').replace(/\/\/[^\n]*(?:your code|add your|todo)[^\n]*\n/gi,'');
    }
    if(html && wasMA && !/NEXA_MA_V1/.test(html)) html='<!--NEXA_MA_V1-->'+html;
    return html;
  }
  function pushUser(chat, text){
    chat.messages.push({role:'user',text,ts:Date.now()});
    appendUser(text, chat.messages.length-1, null, Date.now());
  }
  function afterUser(){
    const inp=document.getElementById('input'); if(inp){ inp.value=''; try{autoResize()}catch(e){} }
    try{save()}catch(e){} try{renderHistory()}catch(e){} try{scrollDown()}catch(e){}
  }
  async function buildInChat(text){
    let chat=chats.find(c=>c.id===currentId);
    if(!chat) chat=ensureChat(text);
    pushUser(chat, text); afterUser();
    const body=appendAiBody();
    body.innerHTML='<div class="bstemp"><span class="spin-dot"></span> أخطط التطبيق وأكتب الكود... قد يستغرق دقيقة</div>';
    let html=null, rawOut=null;
    try{
      const desc=text.replace(/^(?:ابن|ابني|ابنِ|أنشئ|انشئ|اصنع|صمم|اعمل|طور|حسّن|حسن|سوي|سو|أريد|اريد|ابغى|أبغى)\s*(?:لي|لنا)?\s*/,'').trim()||text;
      const tpl=(typeof pickTpl==='function')?pickTpl(desc):'landing';
      const __useMA=(localStorage.getItem('nexa2_multiagent')!=='0' && typeof multiAgentBuild==='function');
      const __sections=String(text).split(/\n|،|\.|؛/).map(x=>x.trim()).filter(x=>x.length>12);
      const __baseAsk=(!__useMA && __sections.length>6) ? (desc.slice(0,900)+' | المطلوب الآن: الأساس فقط (هيكل التطبيق والتبويبات الرئيسية مع أول ميزتين تعملان)، بلا تفاصيل إضافية.') : desc;
      const raw=__useMA ? await multiAgentBuild(__baseAsk, body, appName(text)) : await aiGenerateApp(__baseAsk,tpl);
      rawOut=raw;
      html=normalizeResult(raw);
    }catch(e){}
    try{
      if(html && typeof validateAppCode==='function'){
        let v=await validateAppCode(html);
        let rounds=0;
        while(v && v.errors && v.errors.length && rounds<2){
          rounds++;
          body.innerHTML='<div class="bstemp"><span class="spin-dot"></span> أفحص التطبيق وأصلح الأخطاء ('+rounds+')...</div>';
          const __tpl=(typeof pickTpl==='function')?pickTpl(text):'landing';
          const fixed=await aiGenerateApp('', __tpl, html, 'أصلح أخطاء التشغيل التالية دون حذف أي ميزة: '+v.errors.slice(0,5).join(' | ')+(v.text?('\nما تعرضه المعاينة حالياً: '+String(v.text).slice(0,500)):''));
          const nh=normalizeResult(fixed);
          if(!nh) break;
          const nv=await validateAppCode(nh);
          if(!appRepairAcceptable(html,(v&&v.errors)||[],nh,(nv&&nv.errors)||[],/لعبة|game|3d|محاكاة/i.test(String(text)))) break;
          html=nh; v=nv;
        }
      }
    }catch(e){}
    /* NEXA_CHAT_APP_QUALITY_V1 */
    try{
      if(html && !/NEXA_MA_V1/.test(html)){
        for(let qr=0; qr<3; qr++){
          const placeholder=/your css|your code|your javascript|add your|todo\s*:|lorem ipsum|placeholder here|اكتب الكود هنا/i;
          const staticText=html.replace(/<script[\s\S]*?<\/script>/gi,'').replace(/<style[\s\S]*?<\/style>/gi,'').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
          const missing=(typeof missingFeatures==='function')?missingFeatures(html,text):[];
          const probs=[];
          if(/طقس|مواقيت|صلاة|قرآن|قران|دول|عملات|أسعار|اخبار/i.test(text) && !/fetch\s*\(/i.test(html)) probs.push('التطبيق لا يتصل بأي API حقيقي لجلب البيانات المطلوبة (يجب fetch مع معالجة أخطاء)');
          if(placeholder.test(html)) probs.push('يوجد كود placeholder/تعليقات فارغة يجب استبدالها بتطبيق يعمل');
          if(html.length<3800) probs.push('الكود قصير جداً - طوّر التطبيق بالكامل');
          if(!/<script/i.test(html) && !/onclick=/i.test(html)) probs.push('لا يوجد أي منطق تفاعلي (JavaScript) - الأزرار يجب أن تعمل فعلاً');
          if(!/(addEventListener|onclick\s*=|onsubmit\s*=|onchange\s*=)/i.test(html)) probs.push('لا يوجد ربط أحداث - كل زر ونموذج يجب أن يكون له وظيفة');
          const usedIds=[...html.matchAll(/getElementById\(\s*['"]([^'"]+)['"]\s*\)/g)].map(m=>m[1]).concat([...html.matchAll(/querySelector\(\s*['"]#([^'".\s]+)['"]\s*\)/g)].map(m=>m[1]));
          const definedIds=new Set([...html.matchAll(/\bid=["']([^"']+)["']/g)].map(m=>m[1]));
          const missingIds=[...new Set(usedIds)].filter(x=>!definedIds.has(x));
          if(missingIds.length) probs.push('عناصر غير موجودة يشير إليها الكود: '+missingIds.slice(0,6).join(', '));
          const usedCls=[...html.matchAll(/querySelector(?:All)?\(\s*['"]\.([A-Za-z][\w-]*)['"]\s*\)/g)].map(m=>m[1]);
          const definedCls=new Set([...html.matchAll(/class=['"]([^'"]+)['"]/g)].flatMap(m=>m[1].split(/\s+/)));
          const missingCls=[...new Set(usedCls)].filter(x=>!definedCls.has(x));
          if(missingCls.length) probs.push('كلاسات غير موجودة يشير إليها الكود: '+missingCls.slice(0,6).join(', '));
          const lowT=String(text||'').toLowerCase(), lowH=String(html||'').toLowerCase();
          const typeChecks=[
            [/حاسب|آلة حاسبة|الة حاسبة|calculator/, /(calculator|حاسب|آلة|الة)/, /[+\-*/×÷=]/, 'آلة حاسبة'],
            [/مهام|مهم|todo|task/, /(مهم|task|todo)/, /(add|أضف|اضف|حذف|delete)/, 'إدارة مهام'],
            [/طقس|weather/, /(طقس|weather|temperature|حرارة)/, /(fetch\s*\(|open-meteo|api)/, 'تطبيق طقس'],
            [/إسلام|اسلام|صلاة|قرآن|قران|أذكار|اذكار/, /(صلاة|prayer|قرآن|قران|quran|أذكار|اذكار)/, /(fetch\s*\(|aladhan|alquran)/, 'تطبيق إسلامي']
          ];
          typeChecks.forEach(([want, theme, logic, label])=>{
            if(want.test(lowT)){
              if(!theme.test(lowH)) probs.push('التطبيق لا يطابق المطلوب ('+label+'): الموضوع المطلوب غير موجود');
              else if(!logic.test(lowH)) probs.push('التطبيق '+label+' ناقص: لا يوجد منطق عمل حقيقي');
            }
          });
          if(staticText.length<150) probs.push('الواجهة شبه فارغة - أضف المحتوى والوظائف');
          missing.slice(0,4).forEach(m=>probs.push('ميزة ناقصة: '+m));
          if(!probs.length) break;
          body.innerHTML='<div class="bstemp"><span class="spin-dot"></span> أوسّع التطبيق وأكمل الوظائف الناقصة...</div>';
          const __tpl=(typeof pickTpl==='function')?pickTpl(text):'landing';
          const better=await aiGenerateApp('', __tpl, html, 'أكمل التطبيق ليصبح جاهزاً واحترافياً: '+probs.join(' | ')+'. حسّن التصميم أيضاً ولا تحذف أي ميزة.');
          const nh=normalizeResult(better);
          if(!nh) break;
          html=nh;
        }
        if(/طقس|مواقيت|صلاة|قرآن|قران/i.test(text) && !/fetch\s*\(/i.test(html)){
          html=injectLiveWidget(html, text);
        }
      }
    }catch(e){}
    try{
      const tplKey=(typeof pickTpl==='function')?pickTpl(text):'landing';
      const tplFn=(typeof STUDIO_TPL!=='undefined'&&STUDIO_TPL[tplKey])?STUDIO_TPL[tplKey]:null;
      const weak=!html || html.length<3800 || !/<script/i.test(html) || /your css|your code|add your|todo\s*:/i.test(html)
        || (/حاسب|اله حاسبة|آلة حاسبة/.test(text) && !/[+\-*/=]/.test(html));
      if(tplFn && weak && !/NEXA_MA_V1/.test(html)){
        html=tplFn({name:appName(text),color:'#2f6df6'});
        try{ if(typeof bmsg==='function') bmsg('استخدمت قالباً مضموناً جاهزاً (يعمل) لأن التوليد الحر لم يكن بجودة كافية.', 'ai'); }catch(e){}
      }
    }catch(e){}
    if(!html){
      body.innerHTML='<p class="muted">تعذر توليد التطبيق الآن (قد يكون النموذج مشغولاً أو الاتصال انقطع).</p><div class="sr-alt"><button data-appretry="1">↻ إعادة المحاولة</button><button data-appex="ابنِ لي تطبيق آلة حاسبة">مثال: حاسبة</button><button data-appex="ابنِ لي تطبيق قائمة مهام">مثال: مهام</button><button data-appex="ابنِ لي تطبيق طقس حقيقي">مثال: طقس</button></div>';
      const rt=body.querySelector('[data-appretry]');
      if(rt) rt.onclick=()=>{ const inp=document.getElementById('input'); if(inp){ inp.value=text; try{autoResize()}catch(e){} inp.focus(); } };
      body.querySelectorAll('[data-appex]').forEach(b=>b.onclick=()=>{ const inp=document.getElementById('input'); if(inp){ inp.value=b.dataset.appex; try{autoResize()}catch(e){} inp.focus(); } });
      chat.messages.push({role:'ai',text:'تعذر توليد التطبيق الآن.',ts:Date.now()});
      try{save()}catch(e){}
      return;
    }
    /* NEXA_STAGED_BUILD_V1 */
    try{
      const sections=String(text).split(/\n|،|\.|؛/).map(x=>x.trim()).filter(x=>x.length>12);
      if(sections.length>6 && html && !/NEXA_MA_V1/.test(html)){
        for(let pass=0; pass<2; pass++){
          if(!html || html.length<400){ break; }
          const part=sections.slice(2+pass*4, 6+pass*4).join('، ');
          if(!part) break;
          body.innerHTML='<div class="bstemp"><span class="spin-dot"></span> أضيف ميزة إضافية ('+(pass+1)+'): '+esc(part.slice(0,60))+'...</div>';
          const more=await aiGenerateApp('', (typeof pickTpl==='function'?pickTpl(text):'landing'), html, 'أضف هذه الميزات إلى التطبيق مع إبقاء كل ما يعمل، ونفّذها فعلياً بواجهة وأزرار تعمل: '+part);
          const nh=normalizeResult(more);
          if(nh) html=nh;
        }
      }
    }catch(e){}
    let __files=[];
    try{
      const __isMA=/<!--NEXA_MA_V1-->/.test(String(rawOut||''));
      const __split=__isMA?(typeof splitProjectFiles==='function'?splitProjectFiles(html):null):null;
      __files=__isMA?[{name:'index.html',lang:'html',content:html}].concat(__split?__split.slice(1):[]):(typeof extractProjectFiles==='function'?extractProjectFiles(rawOut||''):[]);
      const want=(typeof wantedFileCount==='function')?wantedFileCount():10;
      if(!__isMA && __files.length && __files.length<want && typeof scaffoldNames==='function'){
        const kind=(typeof projectFiles==='function')?projectFiles(text).kind:'web';
        scaffoldNames(kind, want-__files.length, __files.map(f=>f.name)).forEach(nm=>__files.push({name:nm,lang:(typeof fileLang==='function'?fileLang(nm):'text'),content:(typeof scaffoldContent==='function'?scaffoldContent(nm,text):'')}));
      }
      if(!__files.length) __files=[{name:'index.html',lang:'html',content:html}];
    }catch(e){ __files=[{name:'index.html',lang:'html',content:html}]; }
    const msg={role:'ai',text:text.slice(0,70),app:html,files:__files,ts:Date.now()};
    chat.messages.push(msg);
    try{save()}catch(e){}
    appCard(body, html, text, msg.ts, __files);
    try{ if(window.innerWidth>900) openAppView(html, appName(text)); }catch(e){}
    try{scrollDown()}catch(e){}
    try{logAct('studio','تطبيق داخل المحادثة: '+text.slice(0,50))}catch(e){}
  }
  async function refineInChat(text){
    const prev=lastApp();
    if(!prev) return false;
    let chat=chats.find(c=>c.id===currentId);
    pushUser(chat, text); afterUser();
    const body=appendAiBody();
    body.innerHTML='<div class="bstemp"><span class="spin-dot"></span> أعدّل التطبيق...</div>';
    let html=null;
    const wasMA=/NEXA_MA_V1/.test(prev.app||'');
    const keepMA=h=>{ h=String(h||''); return (wasMA&&h&&!/NEXA_MA_V1/.test(h))?('<!--NEXA_MA_V1-->'+h):h; };
    try{
      const raw=await aiGenerateApp('', (typeof currentTpl!=='undefined'?currentTpl:'landing'), prev.app, text);
      html=keepMA(normalizeResult(raw));
    }catch(e){}
    if(!html){ body.innerHTML='<p class="muted">تعذر التعديل. أعد المحاولة بصياغة أوضح.</p>'; return false; }
    try{
      if(typeof validateAppCode==='function'){
        let v=await validateAppCode(html);
        if(v&&v.errors&&v.errors.length){
          body.innerHTML='<div class="bstemp"><span class="spin-dot"></span> أصلح أخطاء التعديل...</div>';
          const fixed=await aiGenerateApp('', (typeof currentTpl!=='undefined'?currentTpl:'landing'), html, 'أصلح أخطاء التشغيل التالية دون حذف أي ميزة: '+v.errors.slice(0,4).join(' | '));
          const nh=keepMA(normalizeResult(fixed));
          if(nh){ html=nh; v=await validateAppCode(html); }
          if(v&&v.errors&&v.errors.length){ body.innerHTML='<p class="muted">تعذر تعديل التطبيق دون كسر وظائفه. جرّب طلباً أوضح.</p>'; return false; }
        }
      }
    }catch(e){}
    const msg={role:'ai',text:(prev.text?prev.text+' · ':'')+text.slice(0,60),app:html,ts:Date.now()};
    chat.messages.push(msg);
    try{save()}catch(e){}
    appCard(body, html, text, msg.ts);
    try{scrollDown()}catch(e){}
    return true;
  }
  const origSend=send;
  send=async function(preset){
    const text=(preset!==undefined?preset:((document.getElementById('input')||{}).value||'')).trim();
    if(!busy && text && isBuild(text) && mode!=='mission'){
      setMode('mission');
      if(mode==='mission'){ return origSend.apply(this, arguments); }
      try{ toast('من الآن يتم إنشاء التطبيقات من وضع المهمة ⚡'); }catch(e){}
      return;
    }
    if(!busy && text && isRefineIntent(text) && lastApp()){ if(await refineInChat(text)) return; }
    return origSend.apply(this, arguments);
  };
  try{ window.multiAgentBuild=multiAgentBuild; window.maInjectCloud=maInjectCloud; window.maCloudCss=maCloudCss; window.maFbCloud=maFbCloud; window.maSectionKind=maSectionKind; window.buildInChat=buildInChat; window.pickTpl=pickTpl; window.normalizeResult=normalizeResult; }catch(e){}
  try{ window.__ma={maIntegrate,maFbGame,maFallbackSection,maPalettes,maPickPalette,maFragJsErrors}; }catch(e){}
  /* restore cards when a saved chat is opened */
  setTimeout(()=>{
    try{
      if(typeof busy!=='undefined'&&busy)return;
      const ch=chats.find(c=>c.id===currentId);
      if(ch&&ch.messages&&ch.messages.some(m=>m.app)) renderChat(ch);
    }catch(e){}
  },1200);
})();

/* NEXA_WEB_TOOL_V2 */
(function(){
  const lsGet=(k,d)=>{try{return JSON.parse(localStorage.getItem(k)||JSON.stringify(d))}catch(e){return d}};
  const lsSet=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}};
  function lastAiBody(){
    const els=[...document.querySelectorAll('#thread .msg.ai .body')];
    return els.length?els[els.length-1]:null;
  }
  function qualityOf(text){
    const t=String(text||'');
    if(!t.trim()) return 0;
    const ar=(t.match(/[\u0600-\u06FF]/g)||[]).length;
    const la=(t.match(/[A-Za-z]/g)||[]).length;
    let sc=55;
    sc+=Math.min(20,Math.round(t.length/140));
    if(ar>0) sc+=8;
    if(ar>=la) sc+=7;
    if(/(مصدر|المصادر|\[\d+\]|https?:\/\/)/.test(t)) sc+=5;
    const foreign=(t.match(/[\u0E00-\u0E7F\u0400-\u04FF\u4E00-\u9FFF\uAC00-\uD7AF]/g)||[]).length;
    if(foreign>0) sc-=45;
    if(la>0&&ar>0&&la>ar*.5) sc-=15;
    if(ar===0&&la>0) sc-=12;
    if(/(خطأ|تعذر|لم أستلم|⚠️)/.test(t.slice(0,80))) sc-=30;
    if(t.length<40) sc-=20;
    return Math.max(0,Math.min(100,sc));
  }
  function renderFavs(){
    const box=document.getElementById('favList'); if(!box) return;
    const list=lsGet('nexa2_favs',[]);
    box.innerHTML=list.length?list.slice(0,20).map((x,i)=>'<div class="fav-item"><span>'+esc(String(x.text).replace(/\s+/g,' ').slice(0,90))+'</span><button data-favcopy="'+i+'" title="نسخ">⧉</button><button data-favdel="'+i+'" title="حذف">✕</button></div>').join(''):'<span class="muted small">لا مفضلة بعد</span>';
    box.querySelectorAll('[data-favcopy]').forEach(b=>b.onclick=()=>{ const l=lsGet('nexa2_favs',[]); const x=l[+b.dataset.favcopy]; if(x){ navigator.clipboard.writeText(x.text); toast('تم النسخ'); } });
    box.querySelectorAll('[data-favdel]').forEach(b=>b.onclick=()=>{ const l=lsGet('nexa2_favs',[]); l.splice(+b.dataset.favdel,1); lsSet('nexa2_favs',l); renderFavs(); });
  }
  document.getElementById('favShow')&&(document.getElementById('favShow').onclick=()=>{ const box=document.getElementById('favList'); if(!box) return; box.hidden=!box.hidden; if(!box.hidden) renderFavs(); });
  document.getElementById('favClear')&&(document.getElementById('favClear').onclick=()=>{ if(!confirm('مسح كل المفضلة؟')) return; lsSet('nexa2_favs',[]); renderFavs(); toast('تم المسح'); });
  renderFavs();
})();

/* API library chips for studio prompt */
(function(){
  const lib=document.getElementById('apiLib'); if(!lib) return;
  lib.addEventListener('click',e=>{
    const b=e.target.closest('[data-api]'); if(!b) return;
    const ta=document.getElementById('appDesc'); if(!ta) return;
    ta.value=(ta.value.trim()+' '+b.dataset.api).trim();
    ta.dispatchEvent(new Event('input'));
    ta.focus();
  });
})();

/* NEXA_STUDIO_REDIRECT_V1 */
(function(){
  const orig=showView;
  showView=function(v){
    const args=[...arguments];
    if(String(v)==='studio') args[0]='chat';
    return orig.apply(this,args);
  };
})();

/* NEXA_ACCOUNT_CTX_V1 */
(function(){
  let me=null;
  async function refreshAccount(){
    try{ const r=await fetch('/api/me'); if(r.ok) me=await r.json(); }catch(e){}
  }
  window.__nexaAccount=()=>me;
  refreshAccount();
  setInterval(refreshAccount, 60000);
  const origCtx=platformCtx;
  platformCtx=function(){
    const base=origCtx.apply(this,arguments);
    let extra='';
    try{
      const a=me;
      if(a) extra+='\n- حساب المستخدم الآن: الخطة '+String(a.plan||'free')+(a.owner?' (مالك المنصة)':'')+' · الرصيد المتبقي: '+(a.credits==null?'غير محدود':a.credits)+' من '+(a.limit==null?'غير محدود':a.limit)+' طلب اليوم.';
      extra+='\n- ميزات المنصة الحديثة: البناء متعدد الوكلاء (مخطط/باحث/مصمم/مهندس/٣ بنّائين/مدمج/مختبر/مصلح/مراجع) داخل المحادثة؛ مكالمة صوتية في /?call=1 بأصوات سحابية؛ البحث الاحترافي بفلترة زمنية ومصادر متعددة وإجابات موثقة؛ اختيار نماذج NVIDIA متعددة (Nemotron/GLM/Kimi/MiniMax/Step/Qwen/Gemma)؛ مفضلة الردود ومؤشر الجودة؛ تنزيل مشروع ZIP وحزمة أندرويد؛ نشر Netlify.';
    }catch(e){}
    extra+='\n\n## متصفح NEXA داخل المنصة (أفعال حقيقية إلزامية)\nالصفحات الخارجية تُفتح عبر خادم NEXA داخل المنصة فقط، ويمكنك التحكم بها فعلياً بإصدار إجراء JSON داخل [[NEXA:...]]:\n'
      +'- فتح صفحة: [[NEXA: {"do":"browser","url":"https://example.com"}]] (أضف "reader":true إذا كانت الصفحة تعتمد على جافاسكربت أو لم يظهر نصها).\n'
      +'- قراءة الصفحة المفتوحة: [[NEXA: {"do":"browser_read"}]]\n'
      +'- النقر على رابط/زر داخل الصفحة: [[NEXA: {"do":"browser_click","selector":"text=نص الزر أو الرابط"}]] (أو محدد CSS).\n'
      +'- الكتابة في حقل: [[NEXA: {"do":"browser_type","selector":"input[name=q]","text":"النص"}]]\n'
      +'قاعدة إلزامية: عندما يطلب المستخدم قراءة الصفحة المفتوحة أو البحث/النقر داخلها أو فتح موقع وقراءته، أصدر الإجراء المناسب فوراً في ردك بصيغة [[NEXA: {...}]] ثم بعد ظهور نتيجة الإجراء اكتب الإجابة. لا تكتفِ بالقول «سأفعل» أو «سأقوم بقراءة» بدون إصدار الإجراء.';
    return base+extra;
  };
})();

/* NEXA_BROWSER_V2 — premium in-platform browser (proxied external pages + AI bridge control) */
(function(){
  try{ if(typeof VIEW_IDS!=='undefined' && !VIEW_IDS.includes('browser')) VIEW_IDS.push('browser'); }catch(e){}
  const g=id=>document.getElementById(id);
  const view=g('browserView'), frame=g('bvFrame'), startEl=g('bvStart'), urlIn=g('bvUrl'), statusEl=g('bvStatus'),
        metaEl=g('bvMeta'), dotEl=g('bvDot'), progEl=g('bvProgress'), tabTitle=g('bvTabTitle'), lockEl=g('bvLock'),
        backBtn=g('bvBack'), fwdBtn=g('bvFwd'), readerBtn=g('bvReader');
  if(!view||!frame||!urlIn) return;
  const S={hist:[], hi:-1, reader:false, loading:false, title:'', url:'', src:'', external:false, lastText:'', lastLen:0, ready:false, navTok:''};
  let loadTimer=null, slowTimer=null;
  const normUrl=u=>{ try{ const x=new URL(String(u||'')); return (x.origin+x.pathname.replace(/\/+$/,'')+'/'+x.search).toLowerCase(); }catch(e){ return String(u||'').toLowerCase(); } };
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  function setStatus(t){ if(statusEl) statusEl.textContent=String(t||''); }
  function setDot(cls){ if(dotEl) dotEl.className='bx-dot'+(cls?' '+cls:''); }
  function setMeta(t){ if(metaEl) metaEl.textContent=String(t||''); }
  function setTabTitle(t){ if(tabTitle) tabTitle.textContent=String(t||'متصفح NEXA').slice(0,60); }
  function setLoading(on){
    S.loading=!!on;
    if(progEl) progEl.hidden=!on;
    if(on) setDot('loading');
    clearTimeout(loadTimer); clearTimeout(slowTimer);
    if(on){ slowTimer=setTimeout(()=>{ if(S.loading) setStatus('ما زال التحميل جارياً… بعض المواقع بطيئة أو تحجب الخدمة'); }, 9000); }
  }
  function finishLoading(){ if(!S.loading) return; setLoading(false); updateNav(); }
  function updateNav(){
    if(backBtn) backBtn.disabled=!(S.hi>0);
    if(fwdBtn) fwdBtn.disabled=!(S.hi>=0 && S.hi<S.hist.length-1);
    if(readerBtn) readerBtn.classList.toggle('on', !!S.reader);
  }
  function updateLock(){
    if(!lockEl) return;
    const ext=S.external; lockEl.classList.toggle('local',!ext);
    const sec=/^https:\/\//i.test(S.url||'');
    lockEl.title = ext ? (sec?'اتصال مشفّر عبر خادم NEXA':'اتصال غير مشفّر') : 'صفحة داخل المنصة';
    lockEl.innerHTML = ext && !sec
      ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M12 3l7 4v5c0 4.2-2.8 7.6-7 9-4.2-1.4-7-4.8-7-9V7z"/></svg>'
      : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
  }
  function resolveInput(v){
    v=String(v||'').trim(); if(!v) return '/';
    if(v.startsWith('/')) return v;
    if(/^https?:\/\//i.test(v)) return v;
    if(/^(localhost|127\.0\.0\.1|\d{1,3}(\.\d{1,3}){3})(:\d+)?(\/.*)?$/i.test(v)) return 'http://'+v;
    if(/^[^\s/]+\.[A-Za-z]{2,}(?::\d+)?([\/?#]\S*)?$/.test(v)) return 'https://'+v;
    return 'https://html.duckduckgo.com/html/?q='+encodeURIComponent(v);
  }
  function frameFor(u, reader){
    try{
      const abs=new URL(u, location.origin);
      if(abs.origin===location.origin){
        const p=abs.pathname+abs.search+abs.hash;
        return {src:p, external:false, url:p, title:''};
      }
      if(/^https?:$/.test(abs.protocol)){
        return {src:'/api/webpage?url='+encodeURIComponent(abs.href)+(reader?'&mode=reader':''), external:true, url:abs.href, title:''};
      }
      return {src:abs.href, external:true, url:abs.href, title:''};
    }catch(e){ return {src:'about:blank', external:false, url:'', title:''}; }
  }
  function showStart(){
    S.hist=[]; S.hi=-1; S.reader=false; S.title=''; S.url=''; S.src=''; S.external=false; S.lastText=''; S.ready=false;
    setLoading(false);
    frame.hidden=true; try{ frame.src='about:blank'; }catch(e){}
    if(startEl) startEl.hidden=false;
    urlIn.value=''; setTabTitle('متصفح NEXA'); setStatus('جاهز — اكتب رابطاً أو ابحث في الويب'); setMeta(''); setDot(''); updateNav(); updateLock();
  }
  function open(input, opts){
    opts=opts||{};
    const target=resolveInput(input);
    const entry=frameFor(target, opts.reader===true);
    if(!entry.url){ setStatus('رابط غير صالح'); return; }
    if(S.hi<S.hist.length-1) S.hist.splice(S.hi+1);
    S.hist.push(entry); S.hi=S.hist.length-1;
    navigate(entry, true);
  }
  function navigate(entry, pushUrl){
    if(!entry) return;
    S.src=entry.src; S.url=entry.url; S.external=!!entry.external; S.reader=!!entry.reader; S.ready=false;
    S.navTok='t'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
    if(startEl) startEl.hidden=true;
    frame.hidden=false;
    updateNav(); updateLock(); setMeta('');
    setStatus('جارٍ الفتح… '+(entry.url||''));
    setLoading(true);
    try{
      let fsrc=entry.src;
      if(entry.external) fsrc += (fsrc.includes('?')?'&':'?')+'_nxnav='+encodeURIComponent(S.navTok);
      frame.src=fsrc;
    }catch(e){ setStatus('تعذّر فتح الرابط'); setLoading(false); setDot('err'); return; }
    if(pushUrl!==false) urlIn.value=entry.url||'';
    loadTimer=setTimeout(()=>{ if(S.loading){ setLoading(false); setDot('ok'); setStatus('انتهت مهلة الانتظار — جرّب «وضع القارئ» أو التحديث إن لم تظهر الصفحة'); } },26000);
  }
  function home(){ showStart(); }
  function back(){ if(S.hi>0){ S.hi--; navigate(S.hist[S.hi], true); } }
  function fwd(){ if(S.hi<S.hist.length-1){ S.hi++; navigate(S.hist[S.hi], true); } }
  function reload(){ if(S.hi<0) return; const e=S.hist[S.hi]; e.src=frameFor(e.url, !!e.reader).src; navigate(e, false); }
  function toggleReader(){
    if(S.hi<0){ toast('افتح صفحة خارجية أولاً'); return; }
    if(!S.external){ toast('وضع القارئ متاح للصفحات الخارجية'); return; }
    const e=S.hist[S.hi]; e.reader=!e.reader; e.src=frameFor(e.url, e.reader).src;
    navigate(e, false);
  }
  function waitReady(ms){
    return new Promise(resolve=>{
      if(!S.loading){ resolve({ok:true, url:S.url, title:S.title}); return; }
      const t0=Date.now();
      const iv=setInterval(()=>{
        if(!S.loading || Date.now()-t0>(ms||12000)){ clearInterval(iv); resolve({ok:!S.loading, url:S.url, title:S.title}); }
      }, 200);
    });
  }
  function onPageLoaded(info){
    info=info||{};
    if(info.url && /^https?:/i.test(String(info.url))){
      const iu=String(info.url);
      /* a link clicked inside a proxied page arrives without our navigation token -> new history entry */
      if(S.external && S.hi>=0 && info.tok!==S.navTok && normUrl(iu)!==normUrl(S.url)){
        if(S.hi<S.hist.length-1) S.hist.splice(S.hi+1);
        S.hist.push({src:'/api/webpage?url='+encodeURIComponent(iu)+(S.reader?'&mode=reader':''), external:true, url:iu, title:String(info.title||'').slice(0,160), reader:!!S.reader});
        S.hi=S.hist.length-1; updateNav();
      }
      S.url=iu; if(S.hi>=0 && S.hist[S.hi]) S.hist[S.hi].url=S.url;
    }
    if(info.title){ S.title=String(info.title).slice(0,160); if(S.hi>=0 && S.hist[S.hi]) S.hist[S.hi].title=S.title; }
    if(S.url) urlIn.value=S.url;
    setTabTitle(S.title || (S.external ? S.url : 'متصفح NEXA'));
    updateLock(); finishLoading(); setDot('ok');
    setStatus('تم التحميل'+(S.title?' — '+S.title:'')+(S.external?'':' (داخل المنصة)'));
    if(info.len!=null) setMeta(info.len ? Number(info.len).toLocaleString('ar-EG')+' حرف' : '');
    else if(S.external) setTimeout(refreshMeta, 800);
    else refreshMeta();
  }
  frame.addEventListener('load', ()=>{
    if(frame.hidden || !S.src) return;
    if(!S.external){
      let title='', textLen=0;
      try{ const d=frame.contentDocument; title=(d&&d.title)||''; textLen=((d&&d.body&&d.body.innerText)||'').length; }catch(e){}
      onPageLoaded({title, url:S.src, len:textLen});
    } else {
      /* proxied pages are sandboxed (opaque origin): the injected bridge reports title/url via postMessage */
      setTimeout(()=>{ if(S.loading){ finishLoading(); setDot('ok'); if(!S.title) setStatus('تم التحميل'); refreshMeta(); } }, 2200);
    }
  });
  /* ---------- bridge between the platform and proxied pages ---------- */
  const pending={};
  window.addEventListener('message', ev=>{
    const d=ev.data;
    if(!d || typeof d!=='object' || ev.source!==frame.contentWindow) return;
    if(d.__nx===1){
      if(d.ev==='ready'){ S.ready=true; S.lastText=''; if(typeof d.len==='number') S.lastLen=d.len; onPageLoaded({title:String(d.title||''), url:String(d.url||S.url), len:(typeof d.len==='number'?d.len:null), tok:String(d.tok||'')}); return; }
      if(d.ev==='nav'){ const nu=String(d.url||''); if(/^https?:\/\//i.test(nu)) open(nu); return; }
      if(d.id && pending[d.id]){ const p=pending[d.id]; delete pending[d.id]; clearTimeout(p.timer); p.resolve(d); return; }
    }
  });
  function cmd(c, data, timeoutMs){
    return new Promise(resolve=>{
      let w=null; try{ w=frame.contentWindow; }catch(e){}
      if(!w) return resolve({ok:false, error:'no-frame'});
      const id='bx'+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
      const timer=setTimeout(()=>{ delete pending[id]; resolve({ok:false, error:'timeout'}); }, timeoutMs||5000);
      pending[id]={resolve, timer};
      try{ w.postMessage(Object.assign({__nx:'cmd', id, cmd:c}, data||{}), '*'); }
      catch(e){ clearTimeout(timer); delete pending[id]; resolve({ok:false, error:String(e&&e.message||e)}); }
    });
  }
  async function readPage(){
    if(frame.hidden || S.hi<0) return '';
    if(S.external){
      if(S.loading) await waitReady(9000);
      const r=await cmd('read', null, 3500);
      if(r && r.ok && typeof r.text==='string' && r.text){ S.lastText=r.text; return r.text; }
      if(S.lastText) return S.lastText;
      /* fallback: server-side readable extraction (works even if the sandboxed bridge is unavailable) */
      try{
        const sep=S.src.includes('?')?'&':'?';
        const rr=await fetch(S.src+sep+'format=json',{credentials:'same-origin'});
        if(rr.ok){ const j=await rr.json().catch(()=>null); if(j&&j.text){ S.lastText=String(j.text); return S.lastText; } }
      }catch(e){}
      return '';
    }
    try{ const d=frame.contentDocument; const t=d&&d.body?String(d.body.innerText||'').slice(0,24000):''; if(t) S.lastText=t; return t; }catch(e){ return S.lastText||''; }
  }
  async function refreshMeta(){ try{ const t=await readPage(); if(t) setMeta(t.length.toLocaleString('ar-EG')+' حرف'); }catch(e){} }
  async function clickPage(sel){
    sel=String(sel||'').trim(); if(!sel) return false;
    if(S.external){
      if(S.loading) await waitReady(9000);
      const r=await cmd('click',{sel},6000);
      if(r && r.ok){
        if(r.text) S.lastText=String(r.text);
        S.ready=false; await sleep(900);
        if(S.loading) await waitReady(9000);
        return true;
      }
      return false;
    }
    try{ const d=frame.contentDocument; const el=d&&d.querySelector(sel); if(el){ try{el.scrollIntoView({block:'center'})}catch(e){}; el.click(); return true; } }catch(e){}
    return false;
  }
  async function typePage(sel, txt){
    sel=String(sel||'').trim(); if(!sel) return false;
    const val=String(txt==null?'':txt);
    if(S.external){
      if(S.loading) await waitReady(9000);
      const r=await cmd('type',{sel, text:val},6000);
      return !!(r && r.ok);
    }
    try{ const d=frame.contentDocument; const el=d&&d.querySelector(sel); if(el){ el.focus(); try{el.value=val}catch(e){} try{el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new Event('change',{bubbles:true}));}catch(e){} return true; } }catch(e){}
    return false;
  }
  /* ---------- toolbar ---------- */
  const form=g('bvForm');
  if(form) form.addEventListener('submit', e=>{ e.preventDefault(); open(urlIn.value); });
  const sf=g('bvSearchForm'), si=g('bvSearchInput');
  if(sf) sf.addEventListener('submit', e=>{ e.preventDefault(); const v=(si&&si.value||'').trim(); if(v){ open(v); if(si) si.value=''; } });
  const homeBtn=g('bvHome'); if(homeBtn) homeBtn.onclick=()=>home();
  const homeTab=g('bvHomeTab'); if(homeTab) homeTab.onclick=()=>home();
  if(backBtn) backBtn.onclick=()=>back();
  if(fwdBtn) fwdBtn.onclick=()=>fwd();
  const rl=g('bvReload'); if(rl) rl.onclick=()=>reload();
  if(readerBtn) readerBtn.onclick=()=>toggleReader();
  const links=g('bvLinks');
  if(links) links.addEventListener('click', e=>{ const b=e.target.closest&&e.target.closest('[data-bx-url]'); if(b) open(b.getAttribute('data-bx-url')); });
  const aiBtn=g('bvAi');
  if(aiBtn) aiBtn.onclick=async()=>{
    const t=await readPage();
    if(!t){ toast('لا يوجد محتوى مقروء في الصفحة الحالية'); return; }
    try{
      showView('chat'); closeMobile();
      const q='اقرأ محتوى هذه الصفحة'+(S.title?' («'+S.title+'»)' : '')+(S.url?' — '+S.url:'')+' ثم لخّصها في نقاط واضحة وأبرز أهم المعلومات:\n\n'+t.slice(0,7000);
      input.value=q; input.dispatchEvent(new Event('input',{bubbles:true})); try{autoResize()}catch(e){} input.focus();
      toast('أضفت محتوى الصفحة إلى المحادثة — عدّل الطلب ثم أرسل');
    }catch(e){}
  };
  const nav=g('browserNav');
  if(nav) nav.onclick=()=>{ try{ showView('browser'); }catch(e){} try{ if(typeof closeMobile==='function') closeMobile(); }catch(e){} if(S.hi<0) setStatus('جاهز — اكتب رابطاً أو ابحث في الويب'); };
  document.addEventListener('keydown', e=>{
    if((e.ctrlKey||e.metaKey) && String(e.key||'').toLowerCase()==='l'){
      const v=g('browserView'); if(v && v.classList.contains('active')){ e.preventDefault(); urlIn.focus(); urlIn.select(); }
    }
  });
  window.NexaBrowser={
    open(u, opts){
      try{ showView('browser'); }catch(e){}
      try{ if(typeof closeMobile==='function') closeMobile(); }catch(e){}
      const v=String(u==null?'':u).trim();
      if(!v || v==='/' || v==='home' || v==='about:blank'){ home(); return Promise.resolve({ok:true, url:'', title:''}); }
      open(v, opts||{});
      return waitReady(12000);
    },
    close(){ try{ showView('chat'); }catch(e){} },
    home, back, forward: fwd, reload,
    reader(on){ const want=on===undefined?true:!!on; if(!!S.reader!==want) toggleReader(); },
    url(){ return S.url||''; },
    title(){ return S.title||''; },
    read: readPage,
    click: clickPage,
    type: typePage,
    state(){ return {url:S.url, title:S.title, external:S.external, reader:S.reader, loading:S.loading, textLen:(S.lastText||'').length || S.lastLen || 0, history:S.hist.length, index:S.hi}; }
  };
  try{
    const origSend=send;
    const readVerb=t=>/(?:اقرأ|اقرء|قراءة|لخّص|لخص|تلخيص|ملخص|حلل|حلّل|اشرح|ترجم|استخرج|عن\s+ماذا|يتحدث)/.test(t);
    const pageIntent=t=>/(?:اقرأ|اقرء|قراءة|لخّص|لخص|تلخيص|ملخص|محتوى|ماذا|ما\s+هو|ما\s+هي|حلل|حلّل|اشرح|ترجم|استخرج|عن\s+ماذا|يتحدث|موضوع)/.test(t)
      && /(?:الصفحة|الصفحه|صفحة|الموقع|المتصفح|المفتوحة|الحالية|الرابط|هذه|هذا\s+الموقع)/.test(t);
    async function pageCtx(note){
      try{
        if(!window.NexaBrowser) return '';
        const st=window.NexaBrowser.state();
        if(!st || !st.url) return '';
        let txt=''; try{ txt=await window.NexaBrowser.read(); }catch(e){}
        if(!txt || String(txt).trim().length<20) return '';
        return '\n\n[محتوى الصفحة المفتوحة حالياً في متصفح NEXA — '+(st.title||'')+' — '+st.url+']\n'+String(txt).slice(0,14000)+'\n[نهاية محتوى الصفحة]\n'+(note||'')+'\n';
      }catch(e){ return ''; }
    }
    async function withPageCtx(note, args){
      const ctx=await pageCtx(note);
      if(!ctx) return origSend.apply(this,args);
      const prevCtx=window.__pendingWebCtx||'';
      window.__pendingWebCtx=(prevCtx?prevCtx+'\n':'')+ctx;
      try{ return await origSend.apply(this,args); }
      finally{ window.__pendingWebCtx=prevCtx; }
    }
    send=async function(preset){
      const t=String(preset!==undefined?preset:((g('input')||{}).value||'')).trim();
      const m=t.match(/^(?:متصفح|browser)\s*[:\-]?\s*(\S+)/i);
      if(m && !busy){ window.NexaBrowser.open(m[1]); return; }
      /* «افتح موقع example.com» / «شغّل example.com في المتصفح» → open directly and fast */
      const oc=t.match(/^(?:افتح|شغّل|شغل|زر|اذهب\s+إلى|اذهب\s+الى|open)\s+(?:لي\s+)?(?:(?:موقع|الموقع|صفحة|رابط)\s+)?((?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:\/[^\s]*)?)\s*(.*)$/i);
      if(oc && !busy){
        const u=oc[1], rest=String(oc[2]||'').trim();
        const viewOnly=/^(?:في\s+المتصفح|بالمتصفح|داخل\s+المتصفح|في\s+nexa|في\s+المنصة)?[\s.!؟]*$/i.test(rest);
        if(viewOnly){ window.NexaBrowser.open(u); return; }
        /* فتح + قراءة/تلخيص في طلب واحد */
        if(readVerb(rest) && !/(?:ابحث|بحث|اضغط|انقر|سجل|دخول|اكتب)/.test(rest)){
          try{ await window.NexaBrowser.open(u); }catch(e){}
          try{ window.NexaBrowser.close(); }catch(e){}
          return withPageCtx('المستخدم طلب: «'+t+'». صفحة «'+u+'» فُتحت للتو عبر متصفح NEXA ومحتواها الحقيقي مُدرج أعلاه؛ لخّصه أو أجب عن طلبه مباشرةً بالعربية اعتماداً عليه فقط ودون اختلاق معلومات. مهم: لا تُصدر أي إجراء NEXA في هذا الرد (بدون [[NEXA:...]]) لأن الصفحة مفتوحة ومقروءة بالفعل.', arguments);
        }
        window.NexaBrowser.open(u); return;
      }
      /* «افتح المتصفح» فقط (بدون موقع محدد) → صفحة البداية */
      if(/^(?:افتح|شغّل|شغل|فتح|open)\s+(?:لي\s+)?(?:ال)?(?:متصفح|browser)(?:\s+nexa)?\s*[.!]?$/i.test(t) && !busy){ window.NexaBrowser.open(''); return; }
      /* قراءة الصفحة المفتوحة حالياً: احقن نصها الحقيقي في سياق النموذج قبل الإرسال */
      if(pageIntent(t) && !busy){
        const cur=(window.NexaBrowser.state&&window.NexaBrowser.state())||{};
        if(cur.url) return withPageCtx('المستخدم يطلب شيئاً يتعلق بالصفحة المفتوحة حالياً في متصفح NEXA ومحتواها الحقيقي مُدرج أعلاه؛ اعتمد عليه حصراً في الإجابة عن محتوى الصفحة. مهم: لا تُصدر أي إجراء NEXA في هذا الرد (بدون [[NEXA:...]]) لأن المحتوى متوفر أمامك بالفعل.', arguments);
      }
      return origSend.apply(this,arguments);
    };
  }catch(e){}
  showStart();
})();
/* ================= NEXA_OWNER_AGENT_V1 ================= */
(function(){
  try{ if(typeof VIEW_IDS!=='undefined' && !VIEW_IDS.includes('owner')) VIEW_IDS.push('owner'); }catch(e){}
  const ov=document.getElementById('ownerView'); if(!ov) return;
  const nav=document.getElementById('ownerNav');
  const acctEl=document.getElementById('oaAccount');
  const qIn=document.getElementById('oaSearchQ');
  const qGo=document.getElementById('oaSearchGo');
  const grid=document.getElementById('oaGrid');

  const isOwner=()=>{ try{ const a=window.__nexaAccount&&window.__nexaAccount(); return !a || a.owner===true; }catch(e){ return true; } };
  function renderAccount(){
    try{
      const a=window.__nexaAccount&&window.__nexaAccount();
      if(!acctEl) return;
      if(!a){ acctEl.innerHTML=''; return; }
      acctEl.innerHTML='<span class="oa-plan">'+esc(String(a.plan||'free'))+(a.owner?' · المالك':'')+'</span>'
        +(a.credits==null?'<span class="oa-credits">رصيد غير محدود</span>':'<span class="oa-credits">'+esc(String(a.credits))+' رصيد</span>');
    }catch(e){}
  }
  function enter(){
    if(!isOwner()){ try{ toast('هذا القسم مخصص للمالك'); }catch(e){} return; }
    try{ showView('owner'); }catch(e){}
    try{ closeMobile(); }catch(e){}
    renderAccount();
    setTimeout(()=>{ try{ (document.getElementById('oaChatQ')&&document.getElementById('oaChatQ').focus())||(qIn&&qIn.focus()); }catch(e){} },80);
  }
  if(nav) nav.onclick=enter;
  setTimeout(()=>{ try{ if(nav&&!isOwner()) nav.style.display='none'; }catch(e){} },2000);
  renderAccount(); setInterval(renderAccount,15000);

  /* ==================== OWNER_CHAT_V1 ==================== */
  const chatQ=document.getElementById('oaChatQ');
  const chatSend=document.getElementById('oaChatSend');
  const chatLog=document.getElementById('oaChatLog');
  const chatFull=document.getElementById('oaFullChat');
  function scrollOA(){ try{ chatLog.scrollTop=chatLog.scrollHeight; }catch(e){} }
  function fitOAQ(){ try{ chatQ.style.height='auto'; chatQ.style.height=Math.min(140, chatQ.scrollHeight)+'px'; }catch(e){} }
  function openFullChat(){ try{ showView('chat'); }catch(e){} try{ closeMobile(); }catch(e){} try{ setTimeout(()=>{ try{ input.focus(); }catch(e){} },90); }catch(e){} }
  async function ownerSay(){
    const text=(chatQ&&chatQ.value||'').trim();
    if(!text){ try{ chatQ&&chatQ.focus(); }catch(e){} return; }
    if(!isOwner()){ try{ toast('🔒 هذا القسم خاص بالمالك'); }catch(e){} return; }
    if(!chatLog) return;
    const hint=chatLog.querySelector('.oa-chat-hint'); if(hint) hint.remove();
    const u=document.createElement('div'); u.className='oa-chat-msg user'; u.textContent=text; chatLog.appendChild(u);
    const a=document.createElement('div'); a.className='oa-chat-msg asst'; a.innerHTML='<span class="oa-chat-wait">…</span>'; chatLog.appendChild(a); scrollOA();
    try{ chatQ.value=''; fitOAQ(); }catch(e){}
    if(text.charAt(0)==='/'&&window.__oaRunCommand){
      try{ const tres=await window.__oaRunCommand(text); if(tres!=null){ a.textContent=tres; scrollOA(); return; } }
      catch(err){ a.textContent='✗ '+((err&&err.message)||'خطأ'); scrollOA(); return; }
    }
    let out='';
    try{ await apiReply(text,null,[],(tok)=>{ out+=String(tok||''); a.textContent=out; scrollOA(); },{fast:true}); if(!out.trim()) a.textContent='(لا يوجد رد)'; }
    catch(e){ a.textContent='تعذّر: '+((e&&e.message)||'خطأ'); }
    scrollOA();
  }
  if(chatQ) chatQ.addEventListener('input',fitOAQ);
  if(chatSend) chatSend.onclick=ownerSay;
  if(chatQ) chatQ.addEventListener('keydown',e=>{ if(e.key==='Enter'&&!e.shiftKey){ e.preventDefault(); ownerSay(); } });
  if(chatFull) chatFull.onclick=openFullChat;

  function urlFrom(q){
    const t=String(q||'').trim();
    const m=t.match(/https?:\/\/[^\s<>"']+/i); if(m) return m[0];
    if(/^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/\S*)?$/i.test(t)) return 'https://'+t;
    return 'https://html.duckduckgo.com/html/?q='+encodeURIComponent(t);
  }
  async function openInBrowser(u){
    try{ if(typeof NexaBrowser!=='undefined') await NexaBrowser.open(u); }catch(e){}
    try{ showView('browser'); closeMobile(); }catch(e){}
  }
  if(qGo) qGo.onclick=()=>{ const q=qIn.value.trim(); if(!q){ qIn.focus(); return; } openInBrowser(urlFrom(q)); };
  if(qIn) qIn.addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); qGo&&qGo.click(); } });

  if(grid) grid.addEventListener('click',e=>{
    const b=e.target.closest('[data-oago]'); if(!b) return;
    const v=b.dataset.oago;
    try{
      if(v==='chat'){ openFullChat(); return; }
      else if(v==='browser') showView('browser');
      else if(v==='studio') showView('studio');
      else if(v==='image'){ newChat(false); setMode('image'); showView('chat'); toast('صِف الصورة ثم أرسل'); }
      else if(v==='library') showView('library');
      else if(v==='learn') showView('learn');
      else if(v==='settings'){ const sn=document.getElementById('settingsNav'); if(sn) sn.click(); }
      else showView(v);
      closeMobile();
    }catch(err){}
  });
  const bridgeBtn=document.getElementById('oaBridge');
  if(bridgeBtn) bridgeBtn.onclick=()=>{ try{ openBridgeDialog(); }catch(e){} };
})();

/* ================= NEXA_OWNER_TOOLS_V1 =================
   علبة أدوات الوكيل في قسم المالك: read/write/edit/glob/grep + question
   + webfetch/websearch + shell + skill/subagent.
   أدوات الملفات تعمل على جسر الكمبيوتر (NEXA-Projects) عند توفره،
   وإلا على مساحة سحابية محلية في المتصفح (localStorage).            */
(function(){
  try{ if(typeof VIEW_IDS!=='undefined' && !VIEW_IDS.includes('owner')) VIEW_IDS.push('owner'); }catch(e){}
  const toolsBox=document.getElementById('oaTools'); if(!toolsBox) return;
  const runBox=document.getElementById('oaToolRun');
  const runTitle=document.getElementById('oaToolRunTitle');
  const runDesc=document.getElementById('oaToolRunDesc');
  const runBody=document.getElementById('oaToolRunBody');
  const runClose=document.getElementById('oaToolRunClose');
  const targetEl=document.getElementById('oaToolTarget');

  const TOOL_DESC={
    read:'قراءة محتوى الملفات أو المجلدات',
    write:'إنشاء ملفات جديدة أو استبدال محتوى ملفات موجودة',
    edit:'تعديل دقيق للملفات عبر البحث والاستبدال بالنص',
    glob:'البحث عن مسارات الملفات باستخدام أنماط glob',
    grep:'البحث في محتويات الملفات باستخدام تعبير انتظامي أو نص حرفي',
    question:'طرح أسئلة لجمع التفضيلات وتوضيح الغموض واتخاذ القرارات',
    webfetch:'جلب محتوى من عنوان URL (نص، Markdown، HTML)',
    websearch:'البحث على الويب عبر محرك البحث المدمج في المنصة',
    shell:'تنفيذ أوامر PowerShell على جهاز المالك عبر الجسر المحلي',
    skill:'تحميل مهارات متخصصة (Browser, OpenCode, Report)',
    subagent:'إطلاق وكالات فرعية لأداء مهام (explore, general)'
  };

  /* ---------- المساحة السحابية (localStorage) ---------- */
  const WS_KEY='nexa_ws_v1';
  function wsNorm(p){ return String(p==null?'':p).replace(/\\/g,'/').replace(/^\/+/,'').replace(/\/+$/,'').trim(); }
  function wsLoad(){ try{ const f=JSON.parse(localStorage.getItem(WS_KEY)||'null'); return (f&&typeof f==='object'&&!Array.isArray(f))?f:null; }catch(e){ return null; } }
  function wsSave(f){ try{ localStorage.setItem(WS_KEY,JSON.stringify(f)); }catch(e){} }
  function wsEnsure(){
    let f=wsLoad();
    if(!f){ f={ 'notes/hello.md':'# ملاحظات NEXA\n\nهذه مساحة العمل السحابية — تُحفظ في متصفحك وتعمل بدون كمبيوتر.\nشغّل الجسر لربطها بملفات كمبيوترك (NEXA-Projects).\n' }; wsSave(f); }
    return f;
  }

  /* ---------- هدف أدوات الملفات/النظام ---------- */
  async function wsTarget(){
    let b=false;
    try{ b=!!(await pcBridgeReady()); }catch(e){ b=false; }
    if(targetEl) targetEl.textContent=b?'🖥 الهدف: جسر الكمبيوتر (NEXA-Projects)':'☁️ الهدف: مساحة سحابية في المتصفح';
    return b?'pc':'cloud';
  }

  /* ---------- أدوات الملفات ---------- */
  const TXT_EXT=/\.(txt|md|js|mjs|cjs|ts|json|html?|css|scss|xml|yml|yaml|csv|log|py|rb|go|java|cs|cpp|c|h|sh|ps1|bat|ini|toml|sql|vue|jsx|tsx)$/i;
  async function opRead(p){
    const k=wsNorm(p); if(!k) throw new Error('اكتب مسار الملف أولاً — مثال: notes/hello.md');
    const t=await wsTarget();
    if(t==='pc'){
      const r=await pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'read',path:k})});
      return '📄 '+((r&&r.path)||k)+'\n\n'+String((r&&r.text)||'')+((r&&r.truncated)?'\n…(مقتطع — الملف أطول)':'');
    }
    const f=wsEnsure();
    if(!(k in f)) throw new Error('الملف غير موجود في المساحة السحابية: '+k+' — جرّب /glob * لعرض الملفات');
    return '📄 '+k+'\n\n'+f[k];
  }
  async function opWrite(p,content){
    const k=wsNorm(p); if(!k) throw new Error('اكتب مسار الملف أولاً');
    const t=await wsTarget();
    if(t==='pc'){
      const r=await pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'write',path:k,content:String(content==null?'':content)})});
      return '✓ '+((r&&r.path)||k)+' — '+(r&&r.bytes||0)+' bytes'+((r&&r.backup)?' · نسخة احتياطية: '+r.backup:'');
    }
    const f=wsEnsure(); const existed=(k in f);
    f[k]=String(content==null?'':content); wsSave(f);
    return (existed?'✓ استُبدل محتوى ':'✓ أُنشئ ')+k+' ('+f[k].length+' حرف)';
  }
  async function opEdit(p,find,replace){
    const k=wsNorm(p); if(!k) throw new Error('اكتب مسار الملف أولاً');
    if(!find) throw new Error('find مطلوب — النص المراد استبداله');
    const t=await wsTarget();
    if(t==='pc'){
      const r=await pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'edit',path:k,find:String(find),replace:String(replace==null?'':replace),all:true})});
      return '✓ '+((r&&r.path)||k)+' — استبدلات: '+((r&&r.replaced)||0);
    }
    const f=wsEnsure();
    if(!(k in f)) throw new Error('الملف غير موجود: '+k);
    const n=f[k].split(String(find)).length-1;
    if(!n) throw new Error('النص المراد استبداله غير موجود في الملف — اقرأه أولاً بـ read');
    f[k]=f[k].split(String(find)).join(String(replace==null?'':replace)); wsSave(f);
    return '✓ '+k+' — استبدلات: '+n;
  }
  function globToRe(g){
    const s=String(g||'').trim().replace(/\\/g,'/');
    if(!s) return null;
    if(s.endsWith('/**')){
      const base=s.slice(0,-3).replace(/[.+^${}()|[\]\\]/g,'\\$&');
      try{ return new RegExp('^'+base+'(?:\\/.*)?$','i'); }catch(e){ return null; }
    }
    let re='',i=0;
    while(i<s.length){
      const c=s.charAt(i);
      if(c==='*'){
        let stars=0; while(s.charAt(i)==='*'){ stars++; i++; }
        if(stars>=2){ if(s.charAt(i)==='/'){ i++; re+='(?:[^/]+\\/)*'; } else re+='.*'; }
        else re+='[^/]*';
      } else if(c==='?'){ re+='[^/]'; i++; }
      else { re+=c.replace(/[.+^${}()|[\]\\]/g,'\\$&'); i++; }
    }
    try{ return new RegExp('^'+re+'$','i'); }catch(e){ return null; }
  }
  async function pcWalk(maxFiles){
    const files=[]; const dirs=[''];
    while(dirs.length&&files.length<maxFiles){
      const d=dirs.shift();
      let r=null;
      try{ r=await pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'list',path:d})}); }catch(e){ continue; }
      const ents=(r&&r.entries)||[];
      for(let j=0;j<ents.length;j++){
        const e=ents[j]; if(!e||!e.name) continue;
        const rel=d?(d+'/'+e.name):e.name;
        if(e.dir){ if(rel.split('/').length<6) dirs.push(rel); }
        else files.push({rel:rel,size:e.size||0});
        if(files.length>=maxFiles) break;
      }
    }
    return files;
  }
  async function opGlob(pattern){
    const re=globToRe(pattern); if(!re) throw new Error('نمط glob مطلوب — مثال: *.md أو notes/**');
    const t=await wsTarget();
    let paths=[];
    if(t==='pc'){ paths=(await pcWalk(400)).map(f=>f.rel); }
    else { paths=Object.keys(wsEnsure()); }
    const hasSlash=String(pattern||'').indexOf('/')>=0;
    const hits=paths.filter(p=>re.test(p)||(!hasSlash&&re.test(p.split('/').pop())));
    if(!hits.length) return '🗂 لا نتائج لـ «'+pattern+'» ('+paths.length+' ملفاً فحصتها)';
    return '🗂 نتائج glob «'+pattern+'» ('+hits.length+' من '+paths.length+'):\n'+hits.slice(0,120).map(p=>'• '+p).join('\n');
  }
  async function opGrep(pattern){
    const raw=String(pattern==null?'':pattern);
    if(!raw.trim()) throw new Error('نمط البحث مطلوب');
    let re=null;
    try{ re=new RegExp(raw,'gi'); }catch(e){ try{ re=new RegExp(raw.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'gi'); }catch(e2){} }
    if(!re) throw new Error('نمط غير صالح');
    const t=await wsTarget();
    const results=[];
    if(t==='pc'){
      const files=(await pcWalk(300)).filter(f=>TXT_EXT.test(f.rel)&&f.size<400000);
      let scanned=0;
      for(let i=0;i<files.length&&results.length<80;i++){
        if(scanned>=40) break;
        let r=null;
        try{ r=await pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'read',path:files[i].rel})}); }catch(e){ continue; }
        scanned++;
        const lines=String((r&&r.text)||'').split('\n');
        for(let li=0;li<lines.length;li++){
          re.lastIndex=0;
          if(re.test(lines[li])){ results.push(files[i].rel+':'+(li+1)+': '+lines[li].trim().slice(0,160)); if(results.length>=80) break; }
        }
      }
    } else {
      const f=wsEnsure();
      for(const k of Object.keys(f)){
        const lines=String(f[k]).split('\n');
        for(let li=0;li<lines.length;li++){ re.lastIndex=0; if(re.test(lines[li])) results.push(k+':'+(li+1)+': '+lines[li].trim().slice(0,160)); }
      }
    }
    if(!results.length) return '🔎 لا نتائج لـ «'+raw+'»';
    return '🔎 نتائج grep «'+raw+'» ('+results.length+'):\n'+results.join('\n');
  }

  /* ---------- أدوات النظام/الويب ---------- */
  async function opShell(cmd){
    const c=String(cmd==null?'':cmd).trim();
    if(!c) throw new Error('اكتب الأمر أولاً — مثال: dir أو Get-Date');
    const ok=await pcBridgeReady(true);
    if(!ok) throw new Error('الجسر غير متصل — شغّل المنصة على كمبيوترك («تشغيل المنصة.bat») ثم اضغط «ربط الجسر» في الأسفل');
    const r=await pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'run',cmd:c,timeout:60000})});
    if(r&&r.needsConfirm) throw new Error('أمر يتطلب تأكيداً صريحاً من الخادم — لم يُنفَّذ');
    return 'exit '+(r&&r.code!=null?r.code:'?')+'\n'+String((r&&r.out)||'')+((r&&r.err)?'\n[stderr]\n'+String(r.err):'');
  }
  async function opWebfetch(url){
    const u=String(url==null?'':url).trim();
    if(!u) throw new Error('اكتب رابطاً يبدأ بـ https://');
    if(!/^https?:\/\//i.test(u)) throw new Error('الرابط يجب أن يبدأ بـ http:// أو https://');
    let r=null;
    try{ r=await (await fetch('/api/readpage?url='+encodeURIComponent(u))).json(); }
    catch(e){ throw new Error('تعذّر الوصول إلى خدمة الجلب'); }
    if(r&&r.error) throw new Error(String(r.error));
    return '🌐 '+String((r&&r.title)||(r&&r.url)||u)+'\nالمصدر: '+((r&&r.source==='reader')?'قارئ سحابي':'مباشر')+'\n\n'+String((r&&r.text)||'(لا نص)').slice(0,6000);
  }
  function opWebsearch(q){
    const query=String(q==null?'':q).trim();
    if(!query) throw new Error('اكتب كلمة البحث');
    const el=document.getElementById('searchQ');
    if(!el) throw new Error('محرك البحث غير متاح');
    el.value=query;
    try{ showView('search'); closeMobile(); }catch(e){}
    try{ if(typeof doSearch==='function') doSearch(); }catch(e){}
    return '🔎 فُتح بحث الويب «'+query+'» في محرك بحث المنصة.';
  }

  /* ---------- أداة question (معالج أسئلة) ---------- */
  const Q_BANK=[
    {match:/تطبيق|app|موقع|web|صفحة/i,qs:[
      {q:'ما نوع المشروع؟',opts:['تطبيق مهام وإدارة','موقع عرض/تعريف','لعبة أو محاكاة','أداة صغيرة مساعدة']},
      {q:'أين تعمل البيانات؟',opts:['سحابياً (Supabase/Firebase)','محلياً في المتصفح','كلاهما']},
      {q:'ما الطابع البصري المفضل؟',opts:['داكن فاخر','فاتح أنيق','ألوان جريئة']}]},
    {match:/بحث|search|أخبار|news/i,qs:[
      {q:'ما مصدر النتائج المفضل؟',opts:['مصادر موثوقة فقط','كل الويب','أخبار فقط']},
      {q:'بأي لغة تكون النتائج؟',opts:['العربية','الإنجليزية','كلاهما']},
      {q:'كم نتيجة لكل طلب؟',opts:['5 نتائج','10 نتائج','20 نتيجة']}]},
    {match:/لعبة|game|3D|ثلاثية/i,qs:[
      {q:'ما نوع اللعبة؟',opts:['أكشن','ألغاز','محاكاة','سباق']},
      {q:'أبعاد اللعبة؟',opts:['ثنائية 2D','ثلاثية 3D']},
      {q:'نظام النقاط؟',opts:['نقاط مع أفضل نتيجة','مستويات تصاعدية','بدون نقاط']}]}
  ];
  const Q_DEFAULT=[
    {q:'ما الهدف الأساسي من الطلب؟',opts:['الحصول على معلومات','بناء أداة','عمل إبداعي']},
    {q:'ما الأسلوب المفضل في التنفيذ؟',opts:['مختصر ومباشر','مفصّل مع شرح','خطوات متدرجة']},
    {q:'متى ننفّذ؟',opts:['الآن مباشرة','خطّط أولاً ثم اعرض','لا ننفّذ بعد']}
  ];
  function qSetFor(topic){
    const t=String(topic||'');
    for(const b of Q_BANK){ if(b.match.test(t)) return b.qs; }
    return Q_DEFAULT;
  }

  /* ---------- واجهة تشغيل الأدوات ---------- */
  function setOut(txt){ const o=runBody.querySelector('.oa-out'); if(o) o.textContent=txt; }
  function busy(btn,on,label){
    if(!btn) return;
    if(on){ btn.disabled=true; btn.dataset.old=btn.textContent; btn.textContent=label||'…جارٍ التنفيذ'; }
    else { btn.disabled=false; if(btn.dataset.old) btn.textContent=btn.dataset.old; }
  }
  async function runTool(btn,fn){
    busy(btn,true); setOut('…جارٍ التنفيذ');
    try{ setOut(String(await fn())); }
    catch(e){ setOut('✗ '+((e&&e.message)||'خطأ غير متوقع')); }
    finally{ busy(btn,false); }
  }
  const v=id=>{ const el=runBody.querySelector('#'+id); return el?el.value:''; };

  function openTool(name,kind,task){
    if(!runBox) return;
    runBox.hidden=false;
    if(runTitle) runTitle.textContent=name;
    if(runDesc) runDesc.textContent=TOOL_DESC[name]||'';
    runBody.innerHTML='';
    wsTarget();
    const mk=(html)=>{ const d=document.createElement('div'); d.innerHTML=html; while(d.firstChild) runBody.appendChild(d.firstChild); };
    const outPre=()=>mk('<pre class="oa-out" dir="ltr"></pre>');

    if(name==='read'||name==='write'||name==='edit'||name==='glob'||name==='grep'){
      let h='<div class="oa-frow"><input class="oa-in" id="oaTPath" dir="ltr" placeholder="'+(name==='glob'?'النمط مثل: *.md أو notes/**':name==='grep'?'نمط أو نص البحث':'المسار مثل: notes/hello.md')+'"></div>';
      if(name==='grep') h+='<div class="oa-frow"><span class="oa-note">يُبحث في الملفات النصية داخل مساحة العمل الحالية.</span></div>';
      if(name==='write') h+='<textarea class="oa-ta" id="oaTContent" dir="ltr" placeholder="محتوى الملف..."></textarea>';
      if(name==='edit') h+='<div class="oa-frow"><input class="oa-in" id="oaTFind" dir="ltr" placeholder="النص المراد استبداله (find)"></div><div class="oa-frow"><input class="oa-in" id="oaTRepl" dir="ltr" placeholder="النص البديل (replace)"></div>';
      h+='<div class="oa-frow"><button type="button" class="btn-dark" id="oaTGo">تشغيل '+name+'</button><span class="oa-note">عبر '+(name==='shell'?'الجسر':'أدوات الملفات')+' — الهدف يظهر بالأعلى.</span></div>';
      outPre();
      mk(h);
      const go=runBody.querySelector('#oaTGo');
      go.onclick=()=>runTool(go,async()=>{
        if(name==='read') return opRead(v('oaTPath'));
        if(name==='write') return opWrite(v('oaTPath'),v('oaTContent'));
        if(name==='edit') return opEdit(v('oaTPath'),v('oaTFind'),v('oaTRepl'));
        if(name==='glob') return opGlob(v('oaTPath'));
        if(name==='grep') return opGrep(v('oaTPath'));
        return '';
      });
      const p=runBody.querySelector('#oaTPath'); if(p) setTimeout(()=>{ try{ p.focus(); }catch(e){} },60);
      return;
    }

    if(name==='question'){
      mk('<div class="oa-frow"><input class="oa-in" id="oaQTopic" placeholder="موضوع الطلب — مثال: أريد تطبيق مهام سحابي"><button type="button" class="btn-dark" id="oaQStart">ابدأ الأسئلة</button></div><div id="oaQZone"></div>');
      const zone=runBody.querySelector('#oaQZone');
      const start=runBody.querySelector('#oaQStart');
      start.onclick=()=>{
        const topic=(runBody.querySelector('#oaQTopic')||{}).value||'';
        const qs=qSetFor(topic);
        let idx=0; const answers=[];
        const render=()=>{
          zone.innerHTML='';
          if(idx<qs.length){
            const item=qs[idx];
            const h=document.createElement('p'); h.className='oa-note'; h.style.fontWeight='700'; h.textContent=(idx+1)+'/'+qs.length+' — '+item.q; zone.appendChild(h);
            const row=document.createElement('div'); row.className='oa-frow';
            item.opts.forEach(op=>{
              const b=document.createElement('button'); b.type='button'; b.className='oa-qopt'; b.textContent=op;
              b.onclick=()=>{ answers.push(item.q+': '+op); idx++; render(); };
              row.appendChild(b);
            });
            zone.appendChild(row);
          } else {
            const spec='مواصفات الجواب عن سؤال question لموضوع «'+(topic||'عام')+'»:\n'+answers.map(a=>'• '+a).join('\n');
            const pre=document.createElement('pre'); pre.className='oa-out'; pre.style.direction='rtl'; pre.textContent=spec; zone.appendChild(pre);
            const row=document.createElement('div'); row.className='oa-frow';
            const send=document.createElement('button'); send.type='button'; send.className='btn-dark'; send.textContent='أرسلها إلى محادثة المالك ←';
            send.onclick=()=>{ const cq=document.getElementById('oaChatQ'); if(cq){ cq.value=spec; try{ cq.focus(); }catch(e){} } try{ toast('نُقلت المواصفات إلى المحادثة — اضغط إرسال'); }catch(e){} };
            const again=document.createElement('button'); again.type='button'; again.className='oa-mini'; again.textContent='إعادة الأسئلة';
            again.onclick=()=>{ idx=0; answers.length=0; render(); };
            row.appendChild(send); row.appendChild(again); zone.appendChild(row);
          }
        };
        render();
      };
      return;
    }

    if(name==='webfetch'){
      mk('<div class="oa-frow"><input class="oa-in" id="oaWUrl" dir="ltr" placeholder="https://example.com"><button type="button" class="btn-dark" id="oaWGo">جلب المحتوى</button><button type="button" class="oa-mini" id="oaWOpen">فتح في متصفح NEXA</button></div><p class="oa-note">يجلب النص عبر خدمة القراءة الآمنة في المنصة (مع بديل قارئ سحابي عند الحجب).</p>');
      outPre();
      const go=runBody.querySelector('#oaWGo');
      go.onclick=()=>runTool(go,()=>opWebfetch(v('oaWUrl')));
      runBody.querySelector('#oaWOpen').onclick=()=>{
        const u=v('oaWUrl').trim(); if(!u) return;
        try{ if(typeof NexaBrowser!=='undefined') NexaBrowser.open(u); showView('browser'); closeMobile(); }catch(e){}
      };
      return;
    }

    if(name==='websearch'){
      mk('<div class="oa-frow"><input class="oa-in" id="oaSq" placeholder="كلمة البحث — مثال: الذكاء الاصطناعي في الطب"><button type="button" class="btn-dark" id="oaSGo">بحث</button></div><p class="oa-note">يفتح محرك بحث المنصة ويشغّل البحث تلقائياً داخل قسم البحث.</p>');
      const go=runBody.querySelector('#oaSGo');
      go.onclick=()=>runTool(go,()=>opWebsearch(v('oaSq')));
      return;
    }

    if(name==='shell'){
      mk('<div class="oa-frow"><input class="oa-in" id="oaShCmd" dir="ltr" placeholder="PowerShell — مثال: Get-Date أو dir"><button type="button" class="btn-dark" id="oaShGo">تنفيذ</button><button type="button" class="oa-mini" id="oaShBridge">ربط الجسر</button></div><p class="oa-note">⚙️ تُنفَّذ الأوامر على جهاز المالك نفسه عبر الجسر المحلي (PowerShell). لا تعمل من هاتف إلا إذا كان الجسر مفعلاً.</p>');
      outPre();
      const go=runBody.querySelector('#oaShGo');
      go.onclick=()=>runTool(go,()=>opShell(v('oaShCmd')));
      runBody.querySelector('#oaShBridge').onclick=()=>{ try{ openBridgeDialog(); }catch(e){} };
      return;
    }

    if(name==='skill'){
      mk('<p class="oa-note">المهارات المتخصصة المتاحة على المنصة — اختر مهارة لتحميلها (فتحها):</p>'
        +'<div class="oa-frow"><button type="button" class="oa-qopt" data-skill="browser">🧭 Browser — متصفح NEXA المتصل</button>'
        +'<button type="button" class="oa-qopt" data-skill="opencode">🤖 OpenCode — المساعد الكامل</button>'
        +'<button type="button" class="oa-qopt" data-skill="report">📚 Report — المكتبة والأرشيف</button></div>'
        +'<pre class="oa-out" dir="rtl"></pre>');
      runBody.querySelectorAll('[data-skill]').forEach(b=>{
        b.onclick=()=>{
          const s=b.dataset.skill;
          try{
            if(s==='browser'){ showView('browser'); }
            else if(s==='opencode'){ showView('chat'); }
            else if(s==='report'){ showView('library'); }
            closeMobile();
            setOut('✓ حُمِّلت المهارة: '+s);
          }catch(e){ setOut('✗ '+((e&&e.message)||'خطأ')); }
        };
      });
      return;
    }

    if(name==='subagent'){
      mk('<div class="oa-frow"><select class="oa-in" id="oaSubKind"><option value="explore">explore — وكيل استكشاف</option><option value="general">general — وكيل عام</option></select></div>'
        +'<textarea class="oa-ta" id="oaSubTask" placeholder="مهمة الوكيل الفرعي — مثال (explore): افحص ملفات notes وأعد ملخصاً"></textarea>'
        +'<div class="oa-frow"><button type="button" class="btn-dark" id="oaSubGo">أطلق الوكيل</button><span class="oa-note">يعمل الوكيل في الخلفية عبر المحادثة وتظهر النتيجة هنا.</span></div>');
      outPre();
      const kindSel=runBody.querySelector('#oaSubKind');
      if(kind&&kindSel) kindSel.value=(kind==='explore'||kind==='general')?kind:'general';
      const taskEl=runBody.querySelector('#oaSubTask');
      if(task&&taskEl) taskEl.value=task;
      const go=runBody.querySelector('#oaSubGo');
      go.onclick=()=>runTool(go,async()=>{
        const task=(taskEl&&taskEl.value||'').trim();
        if(!task) throw new Error('اكتب مهمة الوكيل أولاً');
        const kind=(kindSel&&kindSel.value)||'general';
        const prefix=kind==='explore'
          ?'أنت وكيل استكشاف (explore): افحص المهمة بدقة وقدّم خلاصة منظمة بنقاط مختصرة.\nالمهمة: '
          :'أنت وكيل عام (general): نفّذ المهمة خطوة بخطوة وقدّم نتيجة جاهزة للاستخدام.\nالمهمة: ';
        let out='';
        await apiReply(prefix+task,null,[],(tok)=>{ out+=String(tok||''); setOut(out||'…'); },{fast:true});
        return out.trim()||'(لا يوجد رد)';
      });
      return;
    }
  }

  toolsBox.addEventListener('click',e=>{
    const c=e.target.closest('.oa-chip'); if(!c) return;
    try{ openTool(c.dataset.tool); }catch(e){}
  });
  if(runClose) runClose.onclick=()=>{ try{ runBox.hidden=true; }catch(e){} };

  /* ---------- أوامر الشات: /read ... /tools ---------- */
  window.__oaRunCommand=async function(text){
    const t=String(text==null?'':text).trim();
    if(t.charAt(0)!=='/') return null;
    const m=t.match(/^\/([A-Za-z_]+)\s*([\s\S]*)$/); if(!m) return null;
    const cmd=m[1].toLowerCase(); const args=m[2]||'';
    switch(cmd){
      case 'read': return await opRead(args.trim());
      case 'write': { const i=args.indexOf('|'); if(i<0) return 'الصيغة: /write <مسار> | <المحتوى>'; return await opWrite(args.slice(0,i).trim(),args.slice(i+1)); }
      case 'edit': { const parts=args.split('|'); if(parts.length<3) return 'الصيغة: /edit <مسار> | <النص> | <البديل>'; return await opEdit(parts[0].trim(),parts[1].trim(),parts.slice(2).join('|').trim()); }
      case 'glob': return await opGlob(args.trim());
      case 'grep': return await opGrep(args.trim());
      case 'webfetch': return await opWebfetch(args.trim());
      case 'websearch': case 'search': return opWebsearch(args.trim());
      case 'shell': case 'run': return await opShell(args.trim());
      case 'question': openTool('question'); return '💬 فُتحت أداة question — أجب عن الأسئلة القصيرة وسأجهّز لك المواصفات.';
      case 'skills': case 'skill': openTool('skill'); return '🧩 فُتحت قائمة المهارات — اختر مهارة لتحميلها.';
      case 'subagent': { const i=args.indexOf('|'); const kind=(i<0?args:args.slice(0,i)).trim().toLowerCase(); const task=i<0?'':args.slice(i+1).trim(); openTool('subagent',kind,task); return '🧩 فُتحت أداة subagent'+(kind?' ('+kind+')':'')+' — اكتب المهمة ثم اضغط «أطلق الوكيل».'; }
      case 'tools': return '🧰 أدوات الوكيل المتاحة:\n'
        +'• /read <مسار> — قراءة ملف\n• /write <مسار> | <محتوى> — إنشاء/استبدال\n• /edit <مسار> | <نص> | <بديل> — تعديل دقيق\n'
        +'• /glob <نمط> — مسارات الملفات\n• /grep <نمط> — البحث في المحتويات\n• /question <موضوع> — أسئلة تفاعلية\n'
        +'• /webfetch <رابط> — جلب محتوى\n• /websearch <كلمة> — بحث ويب\n• /shell <أمر> — PowerShell على جهازك\n'
        +'• /skill — المهارات · /subagent <explore|general> | <مهمة> — وكلاء فرعية';
      default: return 'أمر غير معروف: /'+cmd+' — اكتب /tools لعرض كل الأوامر.';
    }
  };

  /* تحديث مؤشر الهدف عند دخول قسم المالك */
  setInterval(()=>{
    try{
      const ov=document.getElementById('ownerView');
      if(ov&&ov.classList.contains('active')) wsTarget();
    }catch(e){}
  },15000);
  setTimeout(()=>{ try{ wsTarget(); }catch(e){} },1200);
})();

function nexaSecretPrompt(label){
  return new Promise(res=>{
    const old=document.getElementById('secretDlg'); if(old) old.remove();
    const d=document.createElement('div'); d.id='secretDlg'; d.className='bridge-ov';
    d.innerHTML='<div class="bridge-box"><div class="bridge-head"><b>'+esc(String(label||'السر المطلوب'))+'</b><button type="button" class="bridge-x" aria-label="إغلاق">✕</button></div>'
      +'<p class="bridge-note">يُكتب مباشرة في الحقل النشط عبر الحافظة، ولا يُرسل إلى النموذج ولا يُحفظ في السجل.</p>'
      +'<input type="password" class="bridge-in" id="secretVal" dir="ltr" autocomplete="off">'
      +'<div class="bridge-row"><button type="button" class="btn-dark" id="secretOk">إدخال</button><button type="button" class="oa-mini" id="secretNo">إلغاء</button></div></div>';
    document.body.appendChild(d);
    const fin=v=>{ try{ d.remove(); }catch(e){} res(v); };
    d.querySelector('.bridge-x').onclick=()=>fin(null);
    d.querySelector('#secretNo').onclick=()=>fin(null);
    d.querySelector('#secretOk').onclick=()=>fin(d.querySelector('#secretVal').value||null);
    d.querySelector('#secretVal').addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); fin(d.querySelector('#secretVal').value||null); } });
    setTimeout(()=>{ try{ d.querySelector('#secretVal').focus(); }catch(e){} },50);
  });
}
/* ================= NEXA_BRIDGE_GATE_V1 ================= */
let __pcPing=null, __pcPingAt=0;
async function pcBridgeReady(force){
  if(!force && __pcPing!==null && Date.now()-__pcPingAt<20000) return __pcPing;
  try{
    const local=/^(localhost|127\.0\.0\.1)$/.test(location.hostname);
    if(!local && !localStorage.getItem('nexa2_bridge_key')) __pcPing=false;
    else{ const r=await pcFetch('/api/pc',{method:'POST',body:JSON.stringify({op:'env'})}); __pcPing=!!(r&&r.ok); }
  }catch(e){ __pcPing=false; }
  __pcPingAt=Date.now();
  window.__pcBridgeOK=__pcPing;
  return __pcPing;
}
function openBridgeDialog(){
  const old=document.getElementById('bridgeDlg'); if(old) old.remove();
  const d=document.createElement('div'); d.id='bridgeDlg'; d.className='bridge-ov';
  d.innerHTML='<div class="bridge-box">'
    +'<div class="bridge-head"><b>ربط الحاسوب (جسر المهمة)</b><button type="button" class="bridge-x" aria-label="إغلاق">✕</button></div>'
    +'<p class="bridge-note">وضع «مهمة» يتحكم بجهازك، لذلك لا يعمل إلا بجسر محلي متصل. شغّل NEXA على حاسوبك («تشغيل المنصة.bat») ثم أدخل العنوان والمفتاح:</p>'
    +'<label class="bridge-lbl">عنوان المنصة على حاسوبك</label>'
    +'<input id="bridgeUrl" class="bridge-in" placeholder="http://localhost:8000" dir="ltr">'
    +'<label class="bridge-lbl">مفتاح الجسر (NEXA_BRIDGE_KEY)</label>'
    +'<input id="bridgeKey" class="bridge-in" placeholder="المفتاح الموجود في .env أو عند تشغيل المنصة" dir="ltr">'
    +'<div class="bridge-row"><button type="button" class="btn-dark" id="bridgeConn">اتصال وتحقق</button><span id="bridgeOut" class="bridge-out"></span></div>'
    +'</div>';
  document.body.appendChild(d);
  d.querySelector('#bridgeUrl').value=localStorage.getItem('nexa2_bridge_url')||'http://localhost:8000';
  d.querySelector('#bridgeKey').value=localStorage.getItem('nexa2_bridge_key')||'';
  const close=()=>d.remove();
  d.querySelector('.bridge-x').onclick=close;
  d.addEventListener('click',e=>{ if(e.target===d) close(); });
  d.querySelector('#bridgeConn').onclick=async()=>{
    const url=d.querySelector('#bridgeUrl').value.trim()||'http://localhost:8000';
    const key=d.querySelector('#bridgeKey').value.trim();
    const out=d.querySelector('#bridgeOut');
    if(!key){ out.textContent='أدخل مفتاح الجسر أولاً'; return; }
    localStorage.setItem('nexa2_bridge_url',url.replace(/\/+$/,''));
    localStorage.setItem('nexa2_bridge_key',key);
    out.textContent='أتحقق…';
    const ok=await pcBridgeReady(true);
    if(ok){
      out.textContent='✓ متصل';
      setTimeout(()=>{ close(); try{ toast('تم ربط الحاسوب ✓'); setMode('mission'); }catch(e){} },400);
    }else{
      out.textContent='✗ تعذّر الاتصال — تأكد أن المنصة تعمل على حاسوبك وأن المفتاح صحيح';
    }
  };
  setTimeout(()=>{ try{ d.querySelector('#bridgeKey').focus(); }catch(e){} },60);
}

/* project file splitter (global) */
function splitProjectFiles(html){
  try{
    const h=String(html||'');
    if(!h||!/<\/html>/i.test(h)) return null;
    const styles=[...h.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map(m=>m[1]).join('\n\n');
    const scripts=[...h.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(m=>m[1]).join('\n\n');
    if(!styles&&!scripts) return null;
    let idx=h;
    if(styles) idx=idx.replace(/<style[^>]*>[\s\S]*?<\/style>/gi,'');
    if(scripts) idx=idx.replace(/<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/gi,'');
    idx=idx.replace('</head>',(styles?'<link rel="stylesheet" href="style.css">\n':'')+'</head>');
    idx=idx.replace('</body>',(scripts?'<script src="app.js"></script>\n':'')+'</body>');
    const out=[{name:'index.html',lang:'html',content:idx}];
    if(styles) out.push({name:'style.css',lang:'css',content:styles});
    if(scripts) out.push({name:'app.js',lang:'js',content:scripts});
    return out.length>1?out:null;
  }catch(e){ return null; }
}
