/** Deterministic customer intent; never infer payment consent from a model. */
const norm=(text:string)=>text.toLowerCase().replace(/[’‘]/g,"'").replace(/\bm[\s-]?pesa\b/g,'mpesa').replace(/[.,!?]+/g,' ').replace(/\s+/g,' ').trim();
export const paymentAssent=(text:string)=>/^(?:yes(?: please| go ahead| send it| sure)?|yeah|yep|sure|go ahead|ndio|ndiyo|sawa)$/.test(norm(text));
export function checkoutIntent(text:string,waId:string):'CHECKOUT'|'PICKUP'|'PAY'|'PAY_OTHER_PHONE'|'PAY_PHONE'|null{
  const t=norm(text).replace(/^(?:hi|hello|hey)(?: kasiwa)? (?=i |please |send |pay )/,'');
  const numbers=t.match(/(?:\+?254|0)[17](?:[ -]?\d){8}\b/g)||[];
  const normalized=numbers.map(n=>n.replace(/\D/g,'').replace(/^0/,'254'));
  const stripped=t.replace(/(?:\+?254|0)[17](?:[ -]?\d){8}\b/g,'').replace(/\s+/g,' ').trim();
  if(numbers.length&&/^(?:\+?254|0)[17](?:[ -]?\d){8}$/.test(t))return normalized.every(n=>n===waId)?'PAY_PHONE':'PAY_OTHER_PHONE';
  if(/^(?:please )?(?:place|confirm|complete|submit|finali[sz]e) (?:my |the |this )?order(?: please| now)?$/.test(t)||/^(?:i (?:want|would like|need) to|i'd like to|let's) (?:place (?:my |the |this )?order|checkout|check out)(?: please| now)?$/.test(t)||/^(?:checkout|check out|proceed to payment)(?: please| now)$/.test(t))return 'CHECKOUT';
  // An explicit collection request is an operational change, not payment consent.
  // Match complete instructions; questions, conditions and negation remain read-only.
  if(!text.includes('?')&&/^(?:please )?(?:(?:i (?:will|want to|would like to|prefer to|would prefer to|choose to|plan to)|will|i'll|i'd like to|i'd prefer to) )?(?:collect|pick up|pick(?= (?:it |my order |the order |my items )?(?:from|at) )|pickup|collection|store collection|self collection)(?: (?:it|my order|the order|my items))?(?: (?:from|at) (?:the |your |our )?(?:store|shop))?(?: myself)?(?: please)?$/.test(t))return 'PICKUP';
  if(!text.includes('?')&&/^(?:please )?(?:edit|change|switch|update) (?:my |the )?(?:delivery(?: method)?|fulfil(?:l)?ment|order|pickup(?: location)?|collection(?: method)?) to (?:store collection|self collection|pickup|pick up|(?:collect|pick(?: up)?)(?: (?:it|my order|the order))? from (?:the |your |our )?(?:store|shop))(?: please)?$/.test(t))return 'PICKUP';
  if(!text.includes('?')&&/^(?:from (?:the |your |our )?(?:store|shop)|nitachukua dukani|nitapick(?: order)? (?:from (?:the )?store|dukani))(?: please)?$/.test(t))return 'PICKUP';
  // Questions, negation and arbitrary text must never count as an instruction to charge.
  if(/[?]/.test(text)||/\b(?:not|don't|dont|never|cancel|stop|if|how|why|can you|could you|what)\b/.test(t))return null;
  const request=/^(?:(?:yes|okay|ok|please) )*(?:send(?: me)? (?:the |an? )?|request (?:the |an? )?|tuma )?(?:mpesa(?: payment)? (?:prompt(?:\s*\/\s*stk push)?|push|request)|stk (?:push|prompt|request))(?: (?:now|please))*(?: (?:to|on) my (?:whatsapp |phone |mpesa )?number)?(?: (?:now|please))*$/.test(stripped)||/^(?:i (?:want|would like) to pay|i'd like to pay|pay now|pay via mpesa|pay with mpesa)(?: for (?:my|the|this) order)?(?: please)?$/.test(stripped);
  if(request)return normalized.some(n=>n!==waId)?'PAY_OTHER_PHONE':'PAY';
  return null;
}
// Generic shopping intent is never permission to send an STK request.
export function wantsCheckout(text:string):boolean{
  if(text.includes('?'))return false;
  const t=norm(text).replace(/^(?:hi|hello|hey)(?: kasiwa)? /,'').replace(/^(?:please|sawa|okay|ok) /,'').replace(/ (?:please|now|tafadhali)$/,'');
  return /^(?:i (?:want|need) (?:pay|pya|apy)|i (?:want|need) to (?:pya|apy)|checkout|check out|continue to payment|proceed to payment|confirm my total|buy|lipa(?: (?:hii|hizi|hiyo|hizo))?|lipia(?: (?:hii|hizi|hiyo|hizo))?|nataka (?:kulipa|kulipia)(?: (?:hii|hizi|hiyo|hizo|order|bidhaa|order yangu))?|(?:i (?:want|need|would like) to|i'd like to|let me) pay(?: for (?:it|this|that|these|them|this item|these items|my order|the order|this order|my cart|all (?:the )?items (?:in|on) my cart))?|pay(?: for (?:it|this|that|these|them|my order|the order|my cart))?)$/.test(t);
}
export function wantsSelectedPurchase(text:string):boolean{
  return !text.includes('?')&&/^(?:(?:i (?:want|need|would like) to|i'd like to|let me) (?:buy|get|purchase|take)(?: (?:it|this|that|this one|that one|these|them))?|nataka (?:kununua|kuchukua)(?: (?:hii|hizi|hiyo))?|nataka hii|nataka hizi)$/.test(norm(text).replace(/ (?:please|now)$/,''));
}
export const DELIVERY_QUESTION='Where should we deliver? Please tell me your town or area and county, e.g. Kikuyu, Kiambu.';
export const counties='Baringo|Bomet|Bungoma|Busia|Elgeyo Marakwet|Embu|Garissa|Homa Bay|Isiolo|Kajiado|Kakamega|Kericho|Kiambu|Kilifi|Kirinyaga|Kisii|Kisumu|Kitui|Kwale|Laikipia|Lamu|Machakos|Makueni|Mandera|Marsabit|Meru|Migori|Mombasa|Muranga|Nairobi|Nakuru|Nandi|Narok|Nyamira|Nyandarua|Nyeri|Samburu|Siaya|Taita Taveta|Tana River|Tharaka Nithi|Trans Nzoia|Turkana|Uasin Gishu|Vihiga|Wajir|West Pokot'.split('|');
const key=(v:string)=>norm(v).replace(/'/g,'').replace(/-/g,' ').replace(/\s+/g,' ').trim();
/** A county-name match alone does not tell us whether the user means an
 * administrative region or a locality with that name. The customer, not the
 * model, confirms which meaning applies. */
export function namedCountyLocation(text:string):{county:string;kind:'bare'|'county'|'locality'}|null{
  const t=key(text);
  const countyName=t.replace(/^county of /,'').replace(/ county$/,'');
  const localityName=t.replace(/^(?:city|town|municipality) of /,'').replace(/ (?:city|town|municipality|cbd|town cent(?:re|er)|city cent(?:re|er))$/,'');
  const exact=counties.find(c=>key(c)===t);
  if(exact)return {county:exact,kind:'bare'};
  const county=counties.find(c=>key(c)===countyName);
  if(county&&countyName!==t)return {county,kind:'county'};
  const locality=counties.find(c=>key(c)===localityName);
  if(locality&&localityName!==t)return {county:locality,kind:'locality'};
  return null;
}
export function specificDeliveryLocation(context:{location:string;county:string;locationKind?:'county'|'locality'|'ambiguous'}):boolean{
  if(!context.county||context.locationKind==='county'||context.locationKind==='ambiguous')return false;
  if(context.locationKind==='locality')return true;
  // Legacy quotes continue to support Nairobi and explicit locality labels,
  // but a bare county elsewhere still needs the customer's clarification.
  const named=namedCountyLocation(context.location);
  return !named||named.kind==='locality'||named.kind==='bare'&&context.county==='Nairobi';
}

// County headquarters cross-checked against county lists; no guess for Thika.
const townMap:Record<string,string>={kabarnet:'Baringo',iten:'Elgeyo Marakwet',kerugoya:'Kirinyaga',hola:'Tana River',wundanyi:'Taita Taveta',kathwana:'Tharaka Nithi',lodwar:'Turkana',kapenguria:'West Pokot',maralal:'Samburu',kapsabet:'Nandi',rumuruti:'Laikipia','ol kalou':'Nyandarua',olkalou:'Nyandarua',mbale:'Vihiga',matuu:'Machakos',kithimani:'Machakos',kathiani:'Machakos','nairobi cbd':'Nairobi',chuka:'Tharaka Nithi',chogoria:'Tharaka Nithi',tala:'Machakos',kangundo:'Machakos',ruiru:'Kiambu',kikuyu:'Kiambu',juja:'Kiambu',limuru:'Kiambu',kitengela:'Kajiado',ngong:'Kajiado','ongata rongai':'Kajiado',eldoret:'Uasin Gishu',kitale:'Trans Nzoia',naivasha:'Nakuru',nanyuki:'Laikipia',malindi:'Kilifi',watamu:'Kilifi',voi:'Taita Taveta',diani:'Kwale',mwatate:'Taita Taveta',karatina:'Nyeri',wote:'Makueni',ithanga:'Muranga',migori:'Migori',bondo:'Siaya',maua:'Meru',mwingi:'Kitui'};
export function knownCounty(location:string):string|undefined{
  const parts=location.split(',').map(x=>x.trim());
  if(parts.length===2){const explicit=counties.find(c=>key(c)===key(parts[1]).replace(/ county$/,'').replace(/^nairobi city$/,'nairobi'));if(!explicit)return undefined;const inferred=knownCounty(parts[0]);return inferred&&inferred!==explicit?undefined:explicit;}
  const named=namedCountyLocation(location);if(named)return named.county;
  const k=key(location);
  const direct=counties.find(c=>key(c)===k)||Object.prototype.hasOwnProperty.call(townMap,k)&&townMap[k]||undefined;
  if(direct)return direct;
  // Recognise a verified town/county pair in either order without guessing a conflicting county.
  for(const c of counties){const ck=key(c);const town=k.startsWith(ck+' ')?k.slice(ck.length+1):k.endsWith(' '+ck)?k.slice(0,-ck.length-1):'';
    if(town&&Object.prototype.hasOwnProperty.call(townMap,town)&&townMap[town]===c)return c;}
  return undefined;
}
export function deliveryLocation(text:string,awaiting:boolean):string|null{
  const t=text.trim().replace(/\bdelivary\b/gi,'delivery').replace(/[.!?]+$/,'').replace(/,?\s+please$/i,'').trim();
  const m=/^(?:(?:do|can|could|will) you |how much is |what is the cost of |please |i (?:want|would like|need|prefer|choose) |i'd like )?(?:deliver(?:y)?|ship(?:ping)?)(?: (?:it|my order))? (?:to|in|at) (.+)$/i.exec(t);
  const referenced=/^(?:i (?:want|need|would like)|nataka) (?:these|those|this|them|hizi|hizo)(?: kindly| please)? (?:delivered|delivery) (?:to|in|at) (.+)$/i.exec(t);
  const requested=/^(?:i (?:would like|want|need|prefer) to|i'd like to|please) (?:have (?:it|my order|the order) delivered|deliver (?:it|my order|the order)|arrange delivery) (?:to|in|at) (.+)$/i.exec(t);
  // Short explicit destination requests (e.g. "Delivery Kabete") must enter
  // deterministic checkout rather than the generic model's product navigation.
  const short=/^(?:delivery|delivary)\s+([\p{L}][\p{L}\s.'’,-]*)$/iu.exec(t);
  const located=m?.[1]||referenced?.[1]||requested?.[1]||short?.[1]|| (awaiting?t.replace(/^(?:i(?:'m| am) (?:in|at)|to|in|at|my location is)\s+/i,''):'');
  if(!located||located.length>70||!/^[\p{L}][\p{L}\s.'’,-]*$/u.test(located)||/\b(?:pay|payment|mpesa|cart|order|yes|no|cancel|staff|hello|thanks|pickup|collect|please|delivery|want|buy|price|search|show|find|products|items|add|remove|clear|checkout|return|refund|open|hours)\b/i.test(located))return null;
  return located.trim();
}

/** Recover a misspelt explicit prompt request by asking for confirmation again.
 * This is deliberately NOT checkoutIntent/paymentAssent and never returns PAY. */
export function paymentPromptRepair(text:string):boolean{
  if(/[?]/.test(text)||/\b(?:not|don't|dont|never|cancel|stop|if|how|why|can|could|what)\b/i.test(text))return false;
  const match=/^(?:please )?(?:send(?: me)?|request|tuma) (?:the |an? )?(?:mpesa|stk)(?: payment)? ([a-z]{3,9})(?: please| now)?$/.exec(norm(text));
  if(!match)return false;
  const word=match[1];
  // Bounded edit distance for payment vocabulary, no fuzzy permission.
  const distance=(a:string,b:string)=>{let prev=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){const next=[i];for(let j=1;j<=b.length;j++)next[j]=Math.min(next[j-1]+1,prev[j]+1,prev[j-1]+Number(a[i-1]!==b[j-1]));prev=next;}return prev[b.length];};
  return ['prompt','push','request'].some(w=>word!==w&&distance(word,w)===1)&&!['prompt','push','request'].includes(word);
}

/** Location assent is deliberately separate from (and broader than) payment assent. */
export function deliveryAssent(text:string):boolean{
  return !text.includes('?')&&/^(?:yes(?: please| correct| it is| that is correct| that's right| that's correct| i already said that| i said that already| as i said)?|yeah|yep|correct|that is correct|that's correct|that's right|exactly|sure|ndio|ndiyo|sawa|ni hapo|hapo sawa|ni kweli|hiyo ndio|hiyo ndiyo|kabisa)$/.test(norm(text));
}
export function deliveryRejection(text:string):boolean{
  return /^(?:no(?: thanks| it is not| that's not right)?|hapana|sio hapo|si hapo|siyo hapo)$/.test(norm(text));
}
/** Compatibility for questions sent before persisted confirmation state existed.
 * Accept only one actual Kenyan county in a question about the saved destination.
 * No financial permission can be derived from this function. */
export function countyFromDeliveryQuestion(last:string,town:string):string|null{
  if(!last||!town||last.length>350||/\b(?:payment|mpesa|m-pesa|stk|prompt|pay|not|never|instead)\b/i.test(last)||!(/\?/.test(last)||/please confirm/i.test(last)))return null;
  const normalized=key(last),target=key(town);
  if(!/\b(?:delivery|deliver|county)\b/.test(normalized)||!(/\b(?:confirm|correct|right|is this|is that|is your|is it|ndio|ndiyo)\b/.test(normalized)))return null;
  const matches=counties.filter(c=>(' '+normalized+' ').includes(' '+key(c)+' county '));
  if(matches.length!==1)return null;
  // Legacy server question did not include the town; natural questions must.
  if(!(' '+normalized+' ').includes(' '+target+' ')&&!/^is your delivery county /.test(normalized))return null;
  return matches[0];
}

/** Read-only delivery availability question; no payment or order intent. */
export function deliveryEnquiry(text:string):boolean{
 const t=norm(text);return !/\b(?:not|dont|don't|cancel|stop|pay|payment|order status|track|tracking|refund|how long|when)\b/.test(t)&&/^(?:do you (?:offer |provide |do )?deliver(?:y)?|can you deliver|is delivery available|delivery available|mnafanya delivery|mnadeliver|mna deliver|mnatoa delivery|mnaleta bidhaa|do you ship)(?: please)?$/.test(t);
}
