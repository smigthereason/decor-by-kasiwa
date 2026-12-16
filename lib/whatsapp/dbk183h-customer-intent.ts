/** Explicit navigation aliases. Never translate a message into STK consent. */
const LEGACY_CART_MENU='Would you like to place your order?\n\n1. Place my order — confirm your items and delivery or collection.\n2. Show my cart — review your items and total.\n3. Remove an item — choose the item to remove.\n4. Add more / continue shopping — find another product.\n5. Checkout — proceed to payment setup.\n\nReply with a menu number (1–5) or the option name. To remove a specific item, say “remove item 1”.';
const PREVIOUS_CART_MENU='Would you like to place your order? You can also change anything or keep shopping.\n\nJust tell me what you’d like to do.\n1. Place my order · 2. Show my cart\n3. Remove an item · 4. Add more\n5. Checkout';
export const CART_MENU='Would you like to place your order? You can also change anything or keep shopping.\n\nJust tell me what you’d like to do.\n1. Place my order · 2. Change quantities\n3. Remove an item · 4. Keep shopping';
export const REMOVE_MENU='Which cart item would you like to remove? Reply “remove item 1” (replace 1 with its cart number), or “remove items 1 and 2”.';
export function customerAlias(raw:string):string{
  const t=raw.trim().toLowerCase().replace(/[.!]+$/,'').replace(/\s+/g,' ');
  // Whole-message aliases only. Questions about navigation are harmless; never
  // normalize an ambiguous financial question into checkout, cancellation or PAY.
  const navigation=t.replace(/\?+$/,'').trim();
  const readOnly:Record<string,string>={
    'what is in my basket':'show my cart','what have i added':'show my cart','what is in my cart':'show my cart','can i see my cart':'show my cart','can i see my basket':'show my cart','let me see my cart':'show my cart','view basket':'show my cart','niko na nini kwa cart':'show my cart','niangalizie cart':'show my cart','nionyeshe bidhaa zangu':'show my cart','cart yangu iko na nini':'show my cart',
    'any other options':'show more','anything else like this':'show more','have you got any others':'show more','let me see more':'show more','show me something else':'show more','what else do you have':'show more','more choices':'show more','different options':'show more','zingine':'show more','nyingine':'show more','zengine':'show more','ziko zingine':'show more','mna zingine':'show more','nionyeshe zingine':'show more','naomba nyingine':'show more','onyesha zingine':'show more','nipe options zingine':'show more','other designs':'show more',
    'how much is this':'bei yake','how much is that':'bei yake','what does it cost':'bei yake','how much does it cost':'bei yake','bei yake ni ngapi':'bei yake','inauzwa ngapi':'bei yake','hii ni how much':'bei yake','hii ni bei gani':'bei yake','hii ni ngapi':'bei yake','ni pesa ngapi':'bei yake','how much hii':'bei yake',
    'naweza ona picha':'show me the photo','naomba picha':'show me the photo','nitumie picha':'show me the photo','picha yake':'show me the photo','show me how it looks':'show me the photo',
    'ziko stock':'available','iko stock':'available','iko available':'available','bado iko':'available','bado ziko':'available','mko nazo':'available','is it in stock':'available','are these in stock':'available',
    'what colours are there':'what colours do you have','what colors are there':'what colours do you have','rangi gani':'what colours do you have','mna rangi gani':'what colours do you have','ziko rangi gani':'what colours do you have',
    'where is your shop online':'website link','send me your shop link':'website link','link ya website':'website link','link ya duka':'website link','naomba link ya website':'website link'
  };
  if(Object.hasOwn(readOnly,navigation))return readOnly[navigation];
  if(raw.includes('?'))return raw;
  const aliases:Record<string,string>={
    'let us check out':'checkout','ready to check out':'checkout','i would like to check out':'checkout','nataka kumaliza order':'checkout','nataka kucheckout':'checkout','nataka kufanya order':'place my order','naomba kuagiza':'place my order','weka oda':'place my order','endelea shopping':'continue shopping','bado nataka kushop':'continue shopping','let me keep shopping':'continue shopping','i want to keep shopping':'continue shopping','i want to add something else':'continue shopping','nataka bidhaa nyingine':'continue shopping','ondoa zote kwa cart':'clear cart','futa kikapu':'clear cart','empty my basket':'clear cart','sitisha stk':'cancel payment','futa stk':'cancel payment','cancel my stk':'cancel payment','cancel that payment':'cancel payment','stop my payment':'cancel payment','nipe moja tu':'nataka moja','nipe mbili tu':'nataka mbili','nipe tatu tu':'nataka tatu','nataka kulipa':'checkout','nataka kulipia':'checkout','nataka kulipa order':'checkout','nataka kupay':'checkout','nataka kupatia pesa':'checkout','ni lipie':'checkout','nalipa':'checkout','nitalipa':'checkout','acha nilipie':'checkout','wacha nilipie':'checkout','wacha nilipie hii':'checkout','wacha nipay':'checkout','i wanna pay':'checkout','i want to py':'checkout','i want topay':'checkout','i want 2 pay':'checkout','chekout':'checkout','checkot':'checkout','chek out':'checkout','checkuot':'checkout','place oder':'place my order','place my oder':'place my order','weka order':'place my order','nataka kuorder':'place my order','nataka kuagiza':'place my order','show my crt':'show my cart','show cart':'show my cart','nionyeshe kikapu':'show my cart','onyesha cart':'show my cart','nionyeshe order yangu ya cart':'show my cart','cancel paymnt':'cancel payment','cancel paymet':'cancel payment','cancel my checkout':'cancel checkout','cancel old checkout':'cancel checkout','futa malipo':'cancel payment','sitisha malipo':'cancel payment','cancel malipo':'cancel payment','clear crt':'clear cart','toa zote kwa cart':'clear cart','futa cart':'clear cart','endelea kununua':'continue shopping','nataka kuongeza':'continue shopping','add more':'continue shopping','add to cart and continue shopping':'continue shopping','add more / continue shopping':'continue shopping','remove an item':'remove an item','toa item':'remove an item','ondoa item':'remove an item','ongeza nyingine':'continue shopping','niaje':'hi','mornin':'hi','good morning':'hi','good afternoon':'hi','good evening':'hi','habari yako':'hi','uko aje':'hi','sasa kasiwa':'hi','nipee moja':'nataka moja','nipe moja':'nataka moja','nipee mbili':'nataka mbili','nipe mbili':'nataka mbili','nipee tatu':'nataka tatu','nipe tatu':'nataka tatu','hio':'hiyo','hio ndio':'yes this','hiyo ndio':'yes this','hii ndio':'yes this','yes yes':'yes this','nataka hio':'nataka hiyo','ni bei ngapi':'bei ngapi'
  };
  if(Object.prototype.hasOwnProperty.call(aliases,t))return aliases[t];
  const remove=/^(?:toa|ondoa|futa|remvoe|remov) (?:item |bidhaa |number |namba )?(\d{1,2})$/.exec(t);
  return remove?'remove item '+remove[1]:raw;
}
export function cartMenuSelection(text:string,last:string):string|null{
  // A bare number after a removal prompt is a cart line, not a catalogue
  // selection or checkout menu action. Never apply this to unrelated replies.
  if(last.startsWith(REMOVE_MENU)||last.startsWith('I couldn’t identify one cart item.')||last.startsWith('Please choose valid cart item numbers.')){
    const selection=text.trim().replace(/[.!]+$/,'');
    if(/^\d{1,2}(?:(?:\s*,\s*(?:and\s+)?|\s+(?:and|na)\s+|\s*&\s*)\d{1,2})*$/.test(selection))return 'remove item '+selection;
  }
  const isCurrent=last.endsWith(CART_MENU)||last.includes(CART_MENU+'\n');
  if(!isCurrent&&![PREVIOUS_CART_MENU,LEGACY_CART_MENU].some(menu=>last.endsWith(menu)||last.includes(menu+'\n')))return null;
  if(/^add to cart[.!]?$/i.test(text.trim()))return 'continue shopping';
  const m=/^(?:menu\s+|option\s+)?([1-5])[.!]?$/.exec(text.trim().toLowerCase());
  if(!m)return null;
  return (isCurrent?['place my order','change quantities','remove an item','continue shopping']:['place my order','show my cart','remove an item','continue shopping','checkout'])[Number(m[1])-1]??null;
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
