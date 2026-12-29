// Server-clock facts, independent of model, machine timezone and chat history.
export const businessTimezone='Africa/Nairobi';
const days=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'] as const;
const swDays=['jumapili','jumatatu','jumanne','jumatano','alhamisi','ijumaa','jumamosi'];
const formatter=new Intl.DateTimeFormat('en-GB',{timeZone:businessTimezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const dateAt=(iso:string,delta=0)=>{const d=new Date(iso+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+delta);return {date:d.toISOString().slice(0,10),weekday:days[d.getUTCDay()]};};
export function businessClock(now=new Date()){
 const parts=Object.fromEntries(formatter.formatToParts(now).map(p=>[p.type,p.value]));
 const date=parts.year+'-'+parts.month+'-'+parts.day;
 return {timezone:businessTimezone,...dateAt(date),localTime:parts.hour+':'+parts.minute,tomorrow:dateAt(date,1),yesterday:dateAt(date,-1)};
}
const key=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[’‘]/g,"'").replace(/[^\p{L}\p{N}' ]/gu,' ').replace(/\s+/g,' ').trim();
const dayPattern='(?:'+[...days.map(d=>d.toLowerCase()),...swDays].join('|')+')';
const correction=new RegExp("^(?:(?:no|actually|but|sorry) )?(?:today is|today s|it is|it's|leo ni|leo ni siku ya) "+dayPattern+"(?: today| leo)?$");
export type BusinessInfoIntent='hours'|'location'|'date'|'general';
export function businessInfoIntent(raw:string):BusinessInfoIntent|null{
 const t=key(raw).replace(/^(?:hi|hello|hey|good morning|good afternoon|good evening|habari|mambo|sasa)\s+/,'');
 if(correction.test(t)||/^(?:what (?:day|date) is (?:it|today)|what(?:'s| is) today(?:'s)? date|which day is today|leo ni siku gani|tarehe ngapi leo)$/.test(t))return 'date';
 // A shop/location question is not a destination, stock, or checkout instruction.
 if(/^(?:location|shop location|store location|physical location|your location|address|shop address|store address|branches|wapi|mko wapi|uko wapi|shop iko wapi|duka liko wapi)$/.test(t))return 'location';
 if(/\b(?:where|wapi|directions|address|location|located|based)\b/.test(t)&&(/\b(?:shop|store|branch|branches|duka|mko|kasiwa|premises)\b/.test(t)||/\b(?:where (?:are|r) you|where (?:is|s) your (?:location|address)|you (?:located|based)|your (?:location|address))\b/.test(t))&&!/\b(?:delivery|deliver|shipping|parcel|order|payment|cart|product|edit|change|update|send to|pickup location)\b/.test(t))return 'location';
 // "Open" can refer to a product or payment link; require a business subject,
 // conventional hours phrase, or a standalone time/status question.
 if(/\b(?:opening|closing|business|working|operating|shop|store) hours\b|\b(?:hours of operation|opening time|closing time|reopening date)\b/.test(t))return 'hours';
 if(/\b(?:open|opened|opening|closed|close|closing|reopen|reopening|wazi|mmefungua|mnafungua|mnafunga|mko wazi|mko open|mmefunga|mmefungwa|mko closed|mtafungua|mtafunga|mkifungua|kufungua|kufunga|fungua|fungwa)\b/.test(t)&&
    !/\b(?:open to (?:negotiation|offers|discounts|suggestions)|open (?:a|an|the|my|this|that) (?:link|account|cart|order|image|photo|file|box)|open order|open cart|open payment|open shelf|open shelves|open frame|open frames|open (?:a|an) shop|open (?:a|an) store|in stock|price|prices|wholesale|add|remove|cancel|checkout|refund)\b/.test(t)&&
    (/^(?:open|opened|closed|close|closing|opening|reopen|reopening|mmefungua|mko wazi|mko open|mko closed|mmefunga|mmefungwa|mtafungua|mtafunga)(?:$| (?:today|tomorrow|now|leo|kesho|sasa|on|at|until|lini|saa|ngapi|this|next)\b)/.test(t)||
    /\b(?:are you|r u|you open|you closed|will you|do you (?:open|close)|when (?:do|will|are)|what time|which days|is (?:the |your )?(?:shop|store|branch)|shop|store|branch|duka|mko|mnafunga|mnafungua|mtafungua|mtafunga|mmefungua|mmefunga|mmefungwa)\b/.test(t)))return 'hours';
 return null;
}
export function requestedBusinessDate(question:string,now=new Date()){
 const c=businessClock(now),t=key(question);
 const relative=[/\b(?:today|leo|now|right now|sasa)\b/,/\b(?:tomorrow|kesho)\b/,/\b(?:yesterday|jana)\b/].filter(r=>r.test(t));
 if(relative.length>1)return null;
 if(/\b(?:tomorrow|kesho)\b/.test(t))return c.tomorrow;
 if(/\b(?:yesterday|jana)\b/.test(t))return c.yesterday;
 if(/\b(?:today|leo|now|sasa)\b/.test(t))return dateAt(c.date);
 const dates=[...question.matchAll(new RegExp('\\b('+datePattern+')\\b','gi'))];
 if(dates.length===1){const d=policyDate(dates[0][1],c.date);if(d)return dateAt(d);}
 // Explicit weekday is the next occurrence, unless the customer specifies a
 // different week. The full calendar is provided for complex date enquiries.
 const names=[...days.map(d=>d.toLowerCase()),...swDays];
 const found=names.filter(n=>new RegExp('\\b'+n+'\\b').test(t));
 if(found.length===1&&!/\b(?:next|last|this week|every|usually|kila)\b/.test(t)){
  const offset=(names.indexOf(found[0])%7-days.indexOf(c.weekday)+7)%7;
  return dateAt(c.date,offset);
 }
 if(businessInfoIntent(question)==='hours'&&/^(?:good morning |good afternoon |hello |hi )?(?:are you|r u|is (?:the |your )?(?:shop|store)|mko) (?:currently |still )?(?:open|opened|closed|wazi)(?: please)?$/.test(t))return dateAt(c.date);
 return null;
}
export function businessCalendar(now=new Date(),publishedAt?:unknown,question=''){
 const current=businessClock(now);
 const parsed=typeof publishedAt==='string'||publishedAt instanceof Date?new Date(publishedAt):null;
 const publication=parsed&&Number.isFinite(parsed.getTime())?businessClock(parsed):null;
 return {current,requestedDate:requestedBusinessDate(question,now),publication,calendar:Array.from({length:22},(_,i)=>dateAt(current.date,i-7))};
}
export function dateCorrectionReply(question:string,now=new Date()){
 const c=businessClock(now);
 const date=new Intl.DateTimeFormat('en-GB',{timeZone:businessTimezone,weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(now);
 const isCorrection=correction.test(key(question));
 if(/\b(?:leo|tarehe)\b/i.test(question))return isCorrection&&key(question).includes(swDays[days.indexOf(c.weekday)])?'Uko sahihi, leo ni '+swDays[days.indexOf(c.weekday)]+'. Samahani kwa mkanganyiko.':'Leo ni '+swDays[days.indexOf(c.weekday)]+', '+c.date+'.';
 return isCorrection?(key(question).includes(c.weekday.toLowerCase())?'You’re right — today is '+date+'. Sorry for the mix-up.':'Today is '+date+' here in Kenya.'):'Today is '+date+' in Kenya.';
}
// Reject a generated answer that explicitly assigns the wrong weekday to a
// resolved date. Other weekdays (e.g. reopening Monday) may be mentioned.
export function contradictsBusinessClock(answer:string,question:string,now=new Date()){
 const c=businessClock(now),t=answer.toLowerCase();
 for(const [label,expected] of [['today',c.weekday],['tomorrow',c.tomorrow.weekday],['yesterday',c.yesterday.weekday],['leo',c.weekday],['kesho',c.tomorrow.weekday]] as const){
  const m=t.match(new RegExp('\\b'+label+'(?:\\s+is|\\s+ni|\\s+will be)?[ ,:–—-]+('+dayPattern+')(?:\\b)','i'));
  if(m&&m[1]!==expected.toLowerCase()&&m[1]!==swDays[days.indexOf(expected)])return true;
 }
 const target=requestedBusinessDate(question,now);
 if(target){
  const mentioned=days.filter(day=>new RegExp('\\b'+day+'\\b','i').test(answer));
  if(mentioned.length===1&&mentioned[0]!==target.weekday&&!/\b(?:until|reopen|from|through|onward|starting|next|instead|except|kufungua|tutafungua|hadi)\b/i.test(answer))return true;
 }
 return false;
}
export const businessClockInstructions='The server-provided business calendar is authoritative, in Africa/Nairobi. Never infer today from model training, conversation history, examples or the UTC host day. Resolve today, tomorrow, weekdays and relative times using this calendar. If publication is available, relative dates in approved business knowledge are anchored to its publication date, not to the customer message. Explicit date-specific holiday closures, temporary hours and reopening dates override the normal weekly hours, all examples and all older conversation claims. If a date-specific rule is ambiguous or missing, do not guess an opening status or reopening date. For questions about open now, compare local time against approved hours. Distinguish open today from open right now. Answer the latest information question directly even if a sale is in progress.';

// Resolve unambiguous store-wide closure intervals from approved business
// prose. Nothing is hardcoded to a holiday/year. Ambiguous or branch-specific
// notes are left to the grounded knowledge model rather than guessed.
const months=['january','february','march','april','may','june','july','august','september','october','november','december'];
const monthPattern=months.map(m=>m=== 'may'?m:m.slice(0,3)+'(?:'+m.slice(3)+')?').join('|');
const datePattern='(?:\\d{4}-\\d{2}-\\d{2}|(?:today|tomorrow|yesterday)|(?:\\d{1,2}(?:st|nd|rd|th)?\\s+(?:'+monthPattern+')(?:[ ,]+\\d{4})?|(?:'+monthPattern+')\\s+\\d{1,2}(?:st|nd|rd|th)?(?:[ ,]+\\d{4})?))';
function policyDate(raw:string,anchor:string,minimum=anchor):string|null{
 const t=raw.toLowerCase().trim();
 if(t==='today'||t==='tomorrow'||t==='yesterday')return dateAt(anchor,t==='tomorrow'?1:t==='yesterday'?-1:0).date;
 if(/^\d{4}-\d{2}-\d{2}$/.test(t)){
  const d=new Date(t+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===t?t:null;
 }
 const match=t.match(new RegExp('^(\\d{1,2})(?:st|nd|rd|th)?\\s+('+monthPattern+')(?:[ ,]+(\\d{4}))?$','i'))||
  t.match(new RegExp('^('+monthPattern+')\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:[ ,]+(\\d{4}))?$','i'));
 if(!match)return null;
 const day=Number(/^\d/.test(match[1])?match[1]:match[2]),month=months.findIndex(m=>m.startsWith((/^\d/.test(match[1])?match[2]:match[1]).toLowerCase()))+1;
 if(!month||!day||day>31)return null;
 const year=Number(match[3]||minimum.slice(0,4));
 const iso=(y:number)=>[String(y),String(month).padStart(2,'0'),String(day).padStart(2,'0')].join('-');
 let date=iso(year);
 // A year omitted on a range end follows the range start across New Year.
 if(!match[3]&&date<minimum)date=iso(year+1);
 const d=new Date(date+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===date?date:null;
}
export function approvedClosure(knowledge:string,question:string,calendar:ReturnType<typeof businessCalendar>){
 if(businessInfoIntent(question)!=='hours'||!calendar.requestedDate||!calendar.publication)return null;
 if(/\b(?:branch|mall|location)\b/i.test(question))return null;
 const target=calendar.requestedDate.date,anchor=calendar.publication.date;
 // Only explicit store-wide closure declarations; do not treat example
 // dialogue, a particular branch, or a conditional closure as a global fact.
 const pattern=new RegExp('^(?:(?:our (?:shop|stores?)|we|the shop) (?:are |is |will be )?closed |(?:holiday |temporary )?closure:? ?|closed )(?:from )?('+datePattern+')\\s+(through|to|until|till)\\s+('+datePattern+')(?:[.!;]|$)','i');
 for(const line of knowledge.split(/[\n;]+|(?<=[.!?])\s+/)){
  const trimmed=line.trim().replace(/^[-•*]\s*/,'').replace(/^(?:please note(?: that)?|note:)\s+/i,'');
  if(!/\b(?:closed|closure)\b/i.test(trimmed)||/\b(?:if|maybe|unless|branch)\b/i.test(trimmed))continue;
  const match=trimmed.match(pattern);if(!match)continue;
  const start=policyDate(match[1],anchor),end=start&&policyDate(match[3],anchor,start);
  if(!start||!end||end<start)continue;
  // "Until" / "to" is ambiguous on the final day; only "through" explicitly
  // includes it. Let the model inspect a published reopening note for that day.
  if(target>=start&&(target<end||match[2].toLowerCase()==='through'&&target===end)){
   const c=calendar.current;
   const sw=/\b(?:leo|kesho|mko|mmefungua|mmefunga|mtafungua|wazi|duka)\b/i.test(question);
   const display=target===c.date?'today':target===c.tomorrow.date?'tomorrow':'on '+calendar.requestedDate.weekday+', '+target;
   return sw?(target===c.date?'Samahani, tumefunga leo.':target===c.tomorrow.date?'Samahani, tutakuwa tumefunga kesho.':'Samahani, tutakuwa tumefunga tarehe '+target+'.'):'Sorry, we’re closed '+display+'.';
  }
 }
 return null;
}
