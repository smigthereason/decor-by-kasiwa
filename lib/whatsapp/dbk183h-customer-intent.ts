/** Explicit navigation aliases. Never translate a message into STK consent. */
export const CART_MENU='Would you like to place your order?\n\n1. Place my order — confirm your items and delivery or collection.\n2. Show my cart — review your items and total.\n3. Remove an item — choose the item to remove.\n4. Add more / continue shopping — find another product.\n5. Checkout — proceed to payment setup.\n\nReply with a menu number (1–5) or the option name. To remove a specific item, say “remove item 1”.';
export const REMOVE_MENU='Which cart item would you like to remove? Reply “remove item 1” (replace 1 with its cart number).';
export function customerAlias(raw:string):string{
  const t=raw.trim().toLowerCase().replace(/[.!]+$/,'').replace(/\s+/g,' ');
  if(raw.includes('?'))return raw;
  const aliases:Record<string,string>={
    'nataka kulipa':'checkout','nataka kulipia':'checkout','nataka kulipa order':'checkout','nataka kupay':'checkout','nataka kupatia pesa':'checkout','ni lipie':'checkout','nalipa':'checkout','nitalipa':'checkout','acha nilipie':'checkout','wacha nilipie':'checkout','wacha nilipie hii':'checkout','wacha nipay':'checkout','i wanna pay':'checkout','i want to py':'checkout','i want topay':'checkout','i want 2 pay':'checkout','chekout':'checkout','checkot':'checkout','chek out':'checkout','checkuot':'checkout','place oder':'place my order','place my oder':'place my order','weka order':'place my order','nataka kuorder':'place my order','nataka kuagiza':'place my order','show my crt':'show my cart','show cart':'show my cart','nionyeshe kikapu':'show my cart','onyesha cart':'show my cart','nionyeshe order yangu ya cart':'show my cart','cancel paymnt':'cancel payment','cancel paymet':'cancel payment','cancel my checkout':'cancel checkout','cancel old checkout':'cancel checkout','futa malipo':'cancel payment','sitisha malipo':'cancel payment','cancel malipo':'cancel payment','clear crt':'clear cart','toa zote kwa cart':'clear cart','futa cart':'clear cart','endelea kununua':'continue shopping','nataka kuongeza':'continue shopping','add more':'continue shopping','add to cart and continue shopping':'continue shopping','add more / continue shopping':'continue shopping','remove an item':'remove an item','toa item':'remove an item','ondoa item':'remove an item','ongeza nyingine':'continue shopping','niaje':'hi','mornin':'hi','good morning':'hi','good afternoon':'hi','good evening':'hi','habari yako':'hi','uko aje':'hi','sasa kasiwa':'hi','nipee moja':'nataka moja','nipe moja':'nataka moja','nipee mbili':'nataka mbili','nipe mbili':'nataka mbili','nipee tatu':'nataka tatu','nipe tatu':'nataka tatu','hio':'hiyo','hio ndio':'yes this','hiyo ndio':'yes this','hii ndio':'yes this','yes yes':'yes this','nataka hio':'nataka hiyo','ni bei ngapi':'bei ngapi'
  };
  if(Object.prototype.hasOwnProperty.call(aliases,t))return aliases[t];
  const remove=/^(?:toa|ondoa|futa|remvoe|remov) (?:item |bidhaa |number |namba )?(\d{1,2})$/.exec(t);
  return remove?'remove item '+remove[1]:raw;
}
export function cartMenuSelection(text:string,last:string):string|null{
  if(!last.endsWith(CART_MENU)&&!last.includes(CART_MENU+'\n'))return null;
  if(/^add to cart[.!]?$/i.test(text.trim()))return 'continue shopping';
  const m=/^(?:menu\s+|option\s+)?([1-5])[.!]?$/.exec(text.trim().toLowerCase());
  if(!m)return null;
  return ['place my order','show my cart','remove an item','continue shopping','checkout'][Number(m[1])-1];
}
export function supportReference(text:string):string|null{
  const matches=[...new Set((text.match(/\b(?:DBK-COM-\d{1,12}-\d{4}|DBK64-\d{10,15}-[a-f0-9]{10})\b/gi)||[]).map(x=>x.toUpperCase()))];
  return matches.length===1?matches[0]:null;
}
export function existingOrderIntent(text:string){
  return /\b(?:existing order|have ordered.{0,25}already|ordered.{0,25}already|already (?:placed|made|done) (?:an? |my |the )?order|already ordered|already paid|(?:made|placed|ordered) (?:an? |my |the )?order (?:via|on|through|from) (?:the |your )?website|(?:where|status|track|update|delivery update|follow up|follow-up).{0,28}\b(?:my|the|existing|website|online) order|(?:my|the) order.{0,25}\b(?:status|arrive|delivery|delivered|ready|dispatch)|order status|track order|help with (?:my|the) order|assistance with (?:my|the) order|nili(?:agiza|nunua|lipa)|nime(?:agiza|nunua|lipa)(?: tayari)?|order yangu (?:iko wapi|imefika|ilifika|iko aje)|oda yangu|order yangu imefika|niliorder|nimeorder|nilishaorder)\b/i.test(text);
}
export function supportFollowup(text:string){return /^(?:yes(?: yes)?|ndio|ndiyo|sawa|okay|ok|waiting|still waiting|any update|good morning|good afternoon|good evening|hi|hello|habari|mambo|sasa|niaje|what next|way forward|what is the way forward|i need help|help me|please assist|assist me|assistance|how far|iko aje|imefika)[.!?]*$/i.test(text.trim())||/\b(?:existing order|order status|delivery update|personalized response|personalised response)\b/i.test(text);}
export function personalHelp(text:string){return !/\b(?:don't|dont|do not|no need)\b/i.test(text)&&/\b(?:personali[sz]ed response|human assistance|real human|ongea na (?:mtu|msee|mhudumu)|ongea na wenye duka|niunganishe na (?:mtu|msee|staff|mhudumu)|nataka msee|naomba mhudumu)\b/i.test(text);}
