/** Explicit basket edits only. A requested total is not an additional quantity. */
export type QuantityEdit={target:string;quantity:number;operation:'set'|'add'|'subtract'};
const numbers:Record<string,number>={zero:0,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,moja:1,mbili:2,tatu:3,nne:4,tano:5,sita:6,saba:7,nane:8,tisa:9,kumi:10};
const amount='(\\d{1,3}|'+Object.keys(numbers).join('|')+')';
export function quantityEdits(raw:string):QuantityEdit[]|null{
  const text=raw.toLowerCase().replace(/[’‘]/g,"'").replace(/[.!]+$/,'').trim().replace(/^(?:please )?(?:i (?:want|need|would like) to |i'd like to |nataka |naomba )(?=(?:add|remove|subtract|change|set|update|reduce|increase|ongeza|punguza)\b)/,'');
  if(!text||raw.includes('?')||/\b(?:not|don't|dont|if|how|price|cost|pay|payment|delivery|checkout|order|or)\b/.test(text))return null;
  const relative=new RegExp('^(?:(?:make it|change (?:it )?to|set (?:it )?to|reduce (?:it )?to|increase (?:it )?to) '+amount+'|(add|ongeza|remove|subtract|punguza) '+amount+' (?:more|fewer|less|of them))$').exec(text);
  if(relative)return [{target:'@single',quantity:numbers[relative[1]||relative[3]]??Number(relative[1]||relative[3]),operation:relative[2]?/^(add|ongeza)$/.test(relative[2])?'add':'subtract':'set'}];
  const parts=text.split(/\s+(?:and|na)\s+|\s*,\s*/);if(parts.length>12)return null;
  const edits:QuantityEdit[]=[];
  for(let i=0;i<parts.length;i++){
    const p=parts[i].replace(/^please /,'').replace(/ please$/,'').trim();
    const set=new RegExp('^(?:(?:i (?:want|need|would like)|nataka|naomba|nipe|make it|make|change to|set to) )?'+amount+'(?: (?:of (?:the |them )?|pieces? of |units? of ))?\\s+(.+)$').exec(p);
    const named=new RegExp('^(?:change|set|update|make|reduce|increase) (?:the |my )?(.+?) (?:quantity )?to '+amount+'$').exec(p);
    const delta=new RegExp('^(add|remove|subtract|ongeza|punguza) '+amount+'(?: more| fewer)?(?: (?:of (?:the )?|pieces? of ))?\\s+(.+)$').exec(p);
    if(delta)edits.push({target:delta[3],quantity:numbers[delta[2]]??Number(delta[2]),operation:/^(add|ongeza)$/.test(delta[1])?'add':'subtract'});
    else if(named)edits.push({target:named[1],quantity:numbers[named[2]]??Number(named[2]),operation:'set'});
    else if(set&&(!i? /^(?:i (?:want|need|would like)|nataka|naomba|nipe|make|change to|set to)\b/.test(p):true))edits.push({target:set[2].replace(/^(?:pieces?|units?) of /,'').replace(/^of the /,''),quantity:numbers[set[1]]??Number(set[1]),operation:'set'});
    else return null;
  }
  return edits.length?edits:null;
}
