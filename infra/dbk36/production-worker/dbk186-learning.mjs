// Strict vocabulary only: never persist or forward free-form customer/staff text.
// These signals are observations, not approved facts or customer instructions.
const topics=[
 ['mirror',/\b(?:mirrors?|kioo|vioo)\b/i],['vase',/\b(?:vases?|vaces?|vazi)\b/i],
 ['flowers',/\b(?:flowers?|pampas|maua)\b/i],['wrapping',/\b(?:wrappers?|wrapping|flower paper|gift paper)\b/i],
 ['portrait',/\b(?:portraits?|photo frames?|picha)\b/i],['mat',/\b(?:mats?|rugs?|carpets?)\b/i],
 ['glue',/\b(?:glue\s*sticks?|glue)\b/i],['delivery',/\b(?:delivery|deliver|shipping|rider|peleka|kutuma)\b/i],
 ['collection',/\b(?:collect(?:ion)?|pickup|pick up|chukua|kuja shop)\b/i],['wholesale',/\b(?:wholesale|bulk|jumla)\b/i],
 ['availability',/\b(?:available|availability|in stock|mnazo|mko nazo|ziko|ipo|mnapata)\b/i],
 ['size',/\b(?:size|sizes|dimensions|a[0-5]|cm|mm)\b/i],['price',/\b(?:price|prices|cost|bei|how much)\b/i]
];
const cues=[
 ['check',/\b(?:let me check|let us check|ngojea niangalie|acha niangalie)\b/i],
 ['options',/\b(?:here are (?:a few|some) options|these are (?:some|a few) options|hizi ndio options)\b/i],
 ['clarify',/\b(?:which (?:colour|color|size)|what size|which one|unataka gani|rangi gani)\b/i],
 ['welcome',/\b(?:how can i help|how may i help|karibu sana|nikusaidie aje)\b/i],
 ['photo',/\b(?:send (?:a|me a|us a) (?:photo|picture|screenshot)|tuma picha|nitumie picha)\b/i],
 ['other',/\b(?:anything else|something else|kitu kingine)\b/i]
];
export function learningSignal(text,direction){
 if(typeof text!=='string'||!['customer','staff'].includes(direction))return null;
 const s=text.slice(0,3500).normalize('NFKC');
 // No payment/financial conversations, contacts, addresses, links, photos or credentials.
 if(!s.trim()||/\b(?:mpesa|m-pesa|stk|otp|pin|password|payment|paid|pay|refund|transaction|account|receipt|balance|till|paybill|verification code|phone number|email|address|location pin|namba|lipa|nimelipa|malipo)\b|https?:\/\/|www\.|@|\d[\d\s+()-]{6,}\d/i.test(s))return null;
 const topic=topics.find(([,re])=>re.test(s))?.[0]||'other';
 const cue=direction==='staff'?(cues.find(([,re])=>re.test(s))?.[0]||'none'):'none';
 return {topic,cue,direction};
}
