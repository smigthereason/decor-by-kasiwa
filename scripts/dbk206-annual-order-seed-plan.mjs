/** Read-only DBK135 annual seed plan. Uses existing Sanity credentials; no writes. */
import {createClient} from '@sanity/client';
const token=(process.env.SANITY_API_WRITE_TOKEN||'').trim().replace(/^['"]|['"]$/g,'');
const projectId=(process.env.NEXT_PUBLIC_SANITY_PROJECT_ID||'').trim();
const dataset=(process.env.NEXT_PUBLIC_SANITY_DATASET||'production').trim();
const yearArgument=process.argv.find(arg=>arg.startsWith('--year='));
const year=Number(yearArgument?.slice('--year='.length));
if(projectId!=='g34n810u'||dataset!=='production'||!token||
    !Number.isInteger(year)||year<2026||year>2100){
  throw Error('Expected the verified DBK production Sanity configuration and explicit --year=YYYY; no writes performed.');
}
const client=createClient({projectId,dataset,token,apiVersion:'2026-08-27',useCdn:false,perspective:'published'});
const numbers=await client.fetch('*[_type == "commerceOrder" && defined(orderNumber)].orderNumber');
if(!Array.isArray(numbers))throw Error('Could not verify the legacy number list.');
const pattern=new RegExp(`^DBK-COM-([0-9]+)-${year}$`);
let matched=0,highestLegacy=0;
for(const number of numbers){
 const match=String(number).match(pattern);if(!match)continue;
 const value=Number(match[1]);
 if(!Number.isSafeInteger(value)||value<0||value>999999998)throw Error('Unsafe legacy order number.');
 matched++;highestLegacy=Math.max(highestLegacy,value);
}
if(year===2026&&!matched)throw Error('Expected legacy 2026 COM orders; verify the project before reseeding.');
const counter=await client.fetch('*[_id == $id][0]{value}',{id:`systemCounter.order.com.${year}`});
const counterValue=Number(counter?.value??0);
if(!Number.isSafeInteger(counterValue)||counterValue<0||counterValue>999999998)throw Error('Unsafe legacy counter.');
const floor=Math.max(highestLegacy,counterValue);
console.log(JSON.stringify({year,matchedLegacyOrders:matched,highestLegacy,counterValue,seedFloor:floor,readOnly:true},null,2));
console.log('Run the following only on the verified production Neon branch to initialize/advance the annual counter:');
console.log(`SELECT public.dbk135_seed_online_order_number(${year}, ${floor});`);
