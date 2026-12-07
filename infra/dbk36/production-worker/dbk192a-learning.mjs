// Deliberately lossy: only known retail-language tokens leave the worker.
// Unknown words (including names/addresses), punctuation, amounts, identifiers and media do not.
// This is minimisation, not a guarantee of anonymity. Do not expand with personal names.
const vocabulary = new Set(`hi hello hey habari mambo sasa karibu dear thanks thank you asante sana please kindly yes no okay ok sawa poa ndio hapana niko nataka unataka ningependa napenda tunazo tunayo iko ziko ipo mko mnazo available availability stock in out of we have do you can could would like want need looking for find check let me us wait ngoja ngojea niangalie nitacheck acha send tuma nitumie picha photo picture screenshot show see this that these those hiyo hii ile hizi hizo ya kwa na ama au or and the a an is are it its they them one two three four five six seven eight nine ten moja mbili tatu nne tano pieces piece pcs set sets pack packs pair quantity ngapi vingapi ngapi bei how much price cost retail wholesale bulk jumla discount offer sale cheaper expensive budget color colour rangi black white pink red blue green yellow grey gray gold silver brown cream beige purple orange clear transparent size sizes large small medium big kubwa ndogo ndefu fupi round square rectangular long short mirror mirrors kioo vioo vase vases vazi donut ceramic glass flower flowers maua pampas blossom cherry artificial wrapping paper gift portrait portraits print printing frame frames framed unframed mat mats rug rugs carpet carpets glue stick sticks decor decoration wall sticker stickers art reflective led light lights battery batteries customize customised customized custom personalize personalised personalized material quality design style shape option options different similar alternative another other same exact not sio si zenye yenye yenyewe only tu all zote both add ongeza remove toa change badilisha replace take chukua choose pick pickup collect collection shop store branch delivery deliver shipping rider countrywide country wide lini leo kesho today tomorrow ready order orders ordered checkout basket cart total amount deliveryfee want ni nipe nikuwekee nikuekee niwekelee weka nimekupata nimeelewa got understand understood which what where when why who with without from to at for on by as if but or so then now already again bado tena more less many any some anything else help assist support team staff human agent sorry pole samahani issue problem wrong correct right better prefer preference suitable fit use using need your our my me i am im you're your we will shall should must may might get getting give bring kuja utapick utachukua nikusaidie nikusaidieje karibu kushukuru vizuri nzuri zuri nzuri sana nzuri zaidi`.split(/\s+/));
const sensitive = /\b(?:mpesa|m-pesa|stk|otp|pin|password|payment|paid|pay|refund|transaction|account|receipt|balance|till|paybill|verification code|phone number|email|address|location pin|namba|lipa|nimelipa|malipo|bank|passport|id number|medical|hospital|diagnosis)\b|https?:\/\/|www\.|@|\d[\d\s+()-]{6,}\d/i;
export function minimiseLearningText(value) {
  if (typeof value !== 'string' || value.length > 500 || !value.trim()) return null;
  const text = value.normalize('NFKC').toLowerCase();
  if (sensitive.test(text)) return null;
  const words = text.match(/[\p{L}\p{N}]+/gu) || [];
  if (!words.length || words.length > 60) return null;
  const known = words.filter(word => vocabulary.has(word)).length;
  // Avoid collecting mostly unknown text or one-word identity-like messages.
  if (known < 2 || known / words.length < 0.5) return null;
  return words.map(word => vocabulary.has(word) ? word : '[redacted]').join(' ');
}
export function validMinimisedText(value) {
  if(typeof value!=='string'||value.length>800)return false;
  const words=value.split(' ');
  const known=words.filter(word=>vocabulary.has(word)).length;
  return words.length<=60&&known>=2&&known/words.length>=0.5&&words.every(word=>word==='[redacted]'||vocabulary.has(word));
}
