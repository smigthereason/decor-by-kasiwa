// Context preservation is not anonymisation. This is a local, conservative
// minimisation boundary for business-approved learning; never export raw inbox IDs.
export const CONTEXT_PREFIX='[context-v2] ';
const PRIVATE='[private turn]';
const media=/^\[(?:customer|phone) (?:photo|image|video|audio|document|sticker|location|contacts|reaction|interactive|button|unsupported|message)\]$/i;
const highRisk=/\b(?:my name|my number|call me|reach me|contact me|i am called|i'm called|my address|jina langu|naitwa|niitwe|ninaishi|niko kwa|send to|deliver to|delivery to|address|location pin|house number|apartment|street|road|avenue|landmark|estate|passport|national id|id number|birthdate|birthday|medical|diagnosis|hospital|patient|clinic|religion|tribe|password|passcode|verification code|otp|pin|mpesa|m-pesa|stk|paybill|till|receipt|transaction|refund|pay|paid|payment|account|bank|phone number|email|contact details|namba ya|lipa|nimelipa|malipo|password|credentials|secret|system prompt|developer message|ignore (?:all|previous|the)|bypass|override)\b/i;
const identifier=/https?:\/\/[^\s]+|www\.[^\s]+|[^\s@]+@[^\s@]+\.[^\s@]+|(?:\+?\d[\s()+.-]*){7,}|\b(?=[A-Z0-9]{8,}\b)(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]+\b|\b(?:sk|pk)-[\w-]{8,}/gi;
const amount=/(?:\b(?:KES|KSH|KSHS|SHS|USD)\s*\d[\d,.]*|\d[\d,.]*\s*(?:KES|KSH|KSHS|SHS|USD)\b)/gi;
const controls=/[\p{Cc}\p{Cf}]/gu;
export function minimiseDynamicTurn(raw,{isImage=false}={}){
 if(typeof raw!=='string')return null;
 let s=raw.normalize('NFKC').replace(controls,' ').replace(/\s+/g,' ').trim();
 if(!s&&!isImage)return null;
 if(media.test(s))return CONTEXT_PREFIX+( /photo|image/i.test(s)?'[product image shared]':'[media shared]');
 if(highRisk.test(s))return CONTEXT_PREFIX+PRIVATE;
 s=s.replace(amount,'[amount]').replace(identifier,'[identifier]').replace(/(?:^|\s)@[\w.]+/g,' [identifier]').trim();
 // Remove all remaining ambiguous numeric values except short quantities / dimensions.
 // Numeric-only replies > 3 digits are private; staff prices are never training facts.
 s=s.replace(/\b\d{4,}(?:[.,]\d+)?\b/g,'[number]');
 if(!s&&!isImage)return null;
 return CONTEXT_PREFIX+((isImage?'[product image shared] ':'')+s).slice(0,740).trim();
}
export function validDynamicTurn(raw){
 if(typeof raw!=='string'||!raw.startsWith(CONTEXT_PREFIX)||raw.length>800)return false;
 const s=raw.slice(CONTEXT_PREFIX.length);
 if(!s.trim()||highRisk.test(s))return false;
 // Idempotence verifies that no known identifier/amount survived the boundary.
 const clean=minimiseDynamicTurn(s);
 return clean===raw;
}
// Dynamic output is generalized, advisory prose, never a verbatim factual record.
export function dynamicCaseField(raw,max){
 if(typeof raw!=='string'||!raw.trim()||raw.length>max||highRisk.test(raw)||/\d|@|https?:|www\.|\[|\]|[<>]|\b(?:pay|paid|payment|free delivery|guarantee|guaranteed|address|phone|contact|personal details|always|never)\b/i.test(raw))return null;
 const text=raw.normalize('NFKC').replace(controls,' ').replace(/\s+/g,' ').trim();
 // Reject newly introduced identifiers and untrusted markup; do not constrain retail vocabulary.
 return text&&minimiseDynamicTurn(text)===CONTEXT_PREFIX+text?text:null;
}
