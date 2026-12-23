/** Published business policy is the only source of standard WhatsApp rates. */
import {counties,knownCounty} from './dbk165-checkout-intent';
const countyKey=(s:string)=>s.toLowerCase().replace(/['’]/g,'').replace(/-/g,' ').replace(/\s+/g,' ').trim();
export function countyDeliveryFee(policy:string,county:string):number|null {
  const target=knownCounty(county);
  if(!target||!counties.includes(target))return null;
  const values=new Set<number>();
  for(const row of policy.split(/\r?\n/)){
    const match=/^\s*(?:[-*]\s*)?(?:\d+[.)]\s*)?([\p{L}\s'’\-]+?)\s*(?:=|:|–|—)\s*(?:KES\s*|KSH\s*)?([0-9]+)(?:\s*(?:shillings?|KES|KSH))?\s*(?:\([^\n]*\))?\s*\.?\s*$/iu.exec(row);
    if(!match||!counties.some(c=>countyKey(c)===countyKey(match[1].trim()))||countyKey(match[1].trim())!==countyKey(target))continue;
    const fee=Number(match[2]);
    if(!Number.isSafeInteger(fee)||fee<1||fee>100000)return null;
    values.add(fee);
  }
  return values.size===1?[...values][0]:null;
}
export function payerNumber(text:string):string|null{
  const matches=text.match(/(?<![\d+])(?:\+?254|0)[17](?:[ -]?\d){8}(?![\d-])/g)||[];
  if(matches.length!==1)return null;
  const n=matches[0].replace(/\D/g,'').replace(/^0/,'254');
  return /^254[17]\d{8}$/.test(n)?n:null;
}
export function alternatePayerRequest(text:string):boolean{
  return !/\b(?:don't|dont|not|never|cancel)\b/i.test(text)&&/^(?:(?:(?:i (?:want|would like|need) to |please )?(?:use|pay (?:with|using)|change to)|(?:i am|i['’]m) using) )?(?:a |an )?(?:different|another|other|alternative)(?:\s+(?:m[ -]?pesa|payment|phone|mobile|whatsapp))*\s+number[.!?]?$/i.test(text.trim());
}
export const PAYER_INPUT='Sure! Enter the M-PESA number you want to use, e.g. 0712345678 or 0112345678. Make sure the phone owner is expecting the prompt.';
// Exact digits are shown only to the originating private chat, not diagnostic logs.
export const displayPayer=(n:string)=>'0'+n.slice(3);

/** Match explicitly published timing statements; never promise an unlisted SLA. */
export function deliveryTiming(policy:string):string|null {
  const lines=policy.split(/\r?\n/).map(s=>s.trim());
  const production=lines.find(s=>/^delivery takes \d{1,2}\s*(?:hrs?|hours?|days?) for all production items\s+after payment is confirmed[.!]?$/i.test(s));
  const flowers=lines.find(s=>/^for all flowers delivery takes place within the same day[.!]?$/i.test(s));
  return [production,flowers].filter(Boolean).join('\n')||null;
}

/** A production/collection timing question is not a delivery destination or checkout instruction. */
export function asksProductionTiming(text:string):boolean {
  const t=text.toLowerCase().replace(/[’']/g,'').trim();
  if(/\b(?:track|tracking|order status|my parcel|where is my order|already paid)\b/.test(t))return false;
  const timing=/\b(?:how long|how soon|when|what time|how many (?:hours|days)|turnaround|lead time|saa ngapi|masaa mangapi|siku ngapi|lini|itachukua muda gani|inachukua muda gani)\b/.test(t);
  return timing&&(/\b(?:production|produce|produced|make|made|ready|making|finish|kutengeneza|kutengenezwa|kutengenez[ae]|nachukua|nichukue|nitachukua|kuchukua|collect|collection|pick up|pickup)\b/.test(t)||/\b(?:order now|order leo|order sai|order sasa)\b/.test(t)&&/\b(?:saa ngapi|lini|when|what time)\b/.test(t));
}
export function productionTimingReply(policy:string,text:string):string {
  const lines=policy.split(/\r?\n/).map(s=>s.trim());
  const durations=new Set<string>();
  for(const line of lines){
    const match=/^(?:delivery takes (\d{1,2}\s*(?:hrs?|hours?|days?)) for all production items|(?:portrait production|production) takes (?:up to )?(\d{1,2}\s*(?:hrs?|hours?|days?)))\s+after payment is confirmed[.!]?$/i.exec(line);
    if(match)durations.add((match[1]||match[2]).replace(/\s*(?:hrs?|hours?)$/i,' hours').replace(/\s*days?$/i,' days'));
  }
  const sw=/\b(?:nki|niki|nauliza|saa ngapi|kutengenezwa|nichukue|nachukua|lini)\b/i.test(text);
  if(durations.size!==1)return sw?'Samahani, sina muda uliothibitishwa wa kutengeneza order kwa sasa. Tunaweza kuthibitisha muda wa collection kabla ya malipo.':'I don’t have a confirmed production turnaround right now. Please confirm the collection time before paying.';
  const duration=[...durations][0];
  return sw?`Kwa bidhaa zinazotengenezwa, muda wetu uliowekwa ni hadi ${duration} baada ya malipo kuthibitishwa. Unaweza kucollect ikiwa tayari. Saa kamili ya collection inahitaji kuthibitishwa.`:`Our published turnaround for made-to-order items is up to ${duration} after payment is confirmed. You can collect once it is ready; the exact collection time needs confirmation.`;
}
