#!/usr/bin/env python3
"""Read-only browser layout smoke checks against an isolated running application.
Install Playwright in a separate Python virtualenv; no app dependency changes.
Never supply production admin cookies. Use a disposable staging database.
"""
import argparse, json, sys
from urllib.parse import urlsplit
from pathlib import Path
from playwright.sync_api import sync_playwright

PUBLIC = ['/', '/shop', '/cart', '/wishlist', '/account/login', '/account/register', '/track-order', '/delivery', '/returns']
ADMIN = ['/admin', '/admin/pos', '/admin/pos/operations', '/admin/inventory', '/admin/products', '/admin/products/new', '/admin/orders', '/admin/workflow', '/admin/stores', '/admin/categories', '/admin/customers', '/admin/staff', '/admin/settings', '/admin/analytics', '/admin/whatsapp/inbox', '/admin/whatsapp/knowledge', '/admin/whatsapp/fulfillment']
STORE = ['/store','/store/pos','/store/pos/operations','/store/inventory','/store/products','/store/orders','/store/workflow','/store/whatsapp/inbox','/store/whatsapp/fulfillment']
# Ignore explicitly scrollable table/carousel regions, but detect controls clipped by non-scrollable ancestors.
MEASURE = '''() => {
 const width = document.documentElement.clientWidth;
 const outside = [];
 for (const el of document.querySelectorAll('button,a[href],input:not([type=hidden]),select,textarea,[role=button]')) {
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height || !el.checkVisibility?.({checkOpacity:true,checkVisibilityCSS:true})) {
    if (typeof el.checkVisibility === 'function' || !r.width || !r.height) continue;
  }
  let scroller = false, hidden = false;
  for (let parent=el; parent && parent!==document.body; parent=parent.parentElement) {
    const style=getComputedStyle(parent);
    if(parent.getAttribute('aria-hidden')==='true'||parent.inert||style.visibility==='hidden'||style.display==='none'||style.opacity==='0') {hidden=true;break;}
    if(parent!==el && ['auto','scroll'].includes(style.overflowX) && parent.scrollWidth>parent.clientWidth+2) {scroller=true;break;}
  }
  if(!hidden&&!scroller&&(r.left < -2 || r.right > width+2)) outside.push({tag:el.tagName, left:Math.round(r.left), right:Math.round(r.right)});
 }
 return {width, documentWidth:document.documentElement.scrollWidth, bodyWidth:document.body.scrollWidth, outside:outside.slice(0,12)};
}'''

def main():
 p=argparse.ArgumentParser();p.add_argument('--base-url',required=True);p.add_argument('--browser',choices=['chromium','chrome','edge','webkit','firefox'],action='append');p.add_argument('--scope',choices=['public','admin','store'],default='public');p.add_argument('--state');p.add_argument('--path',action='append',help='Additional same-origin route');p.add_argument('--output',default='dbk180-browser-results.json');p.add_argument('--chromium-executable');p.add_argument('--width',type=int,action='append');a=p.parse_args()
 base=a.base_url.rstrip('/'); u=urlsplit(base)
 if u.scheme not in ('http','https') or not u.hostname or u.username or u.password or u.query or u.fragment or u.path not in ('','/'):
  p.error('Use an origin only, e.g. http://localhost:3000')
 if a.scope!='public' and (not a.state or u.hostname in ('decorbykasiwa.co.ke','www.decorbykasiwa.co.ke')):
  p.error('Authenticated checks require isolated staging and a local browser state file, never production.')
 if a.state and u.hostname in ('decorbykasiwa.co.ke','www.decorbykasiwa.co.ke'): p.error('Do not use authenticated production state.')
 paths=(PUBLIC if a.scope=='public' else ADMIN if a.scope=='admin' else STORE)+(a.path or [])
 if any(not x.startswith('/') or x.startswith('//') or '\\' in x or '?' in x or '#' in x for x in paths): p.error('Use relative route paths without query or fragment.')
 results=[]
 with sync_playwright() as pw:
  for name in a.browser or ['chromium','edge','webkit','firefox']:
   try:
    kind=pw.chromium if name in ('chromium','chrome','edge') else getattr(pw,name)
    options={'channel':'msedge' if name=='edge' else 'chrome'} if name in ('edge','chrome') else {}
    if name=='chromium' and a.chromium_executable: options['executable_path']=a.chromium_executable
    browser=kind.launch(**options)
   except Exception as exc:
    results.append({'browser':name,'status':'NOT_RUN','reason':type(exc).__name__});continue
   for width in a.width or [320,390,768,1024,1280,1920]:
    height=844 if width<768 else 900
    context=browser.new_context(viewport={'width':width,'height':height},storage_state=a.state,service_workers='block',has_touch=width<768, is_mobile=(width<768 and name!='firefox'))
    # No POST/PUT/PATCH/DELETE, including analytics. Do not use this runner for real checkout or login submissions.
    context.route('**/*',lambda route:route.continue_() if route.request.method in ('GET','HEAD','OPTIONS') else route.abort())
    page=context.new_page();errors=[];server_errors=[]
    page.on('pageerror',lambda e:errors.append(type(e).__name__))
    page.on('response',lambda r:server_errors.append({'status':r.status,'path':urlsplit(r.url).path}) if r.status>=500 and urlsplit(r.url).netloc==u.netloc else None)
    for path in paths:
     errors.clear();server_errors.clear()
     row={'browser':name,'version':browser.version,'width':width,'path':path}
     try:
      response=page.goto(base+path,wait_until='domcontentloaded',timeout=30000)
      page.locator('body').wait_for();page.wait_for_timeout(800)
      actual=urlsplit(page.url).path.rstrip('/') or '/';expected=path.rstrip('/') or '/'
      layout=page.evaluate(MEASURE);status=response.status if response else 0
      row.update(http=status,actual=actual,layout=layout,pageErrors=len(errors),serverErrors=list(server_errors))
      row['status']='PASS' if 200<=status<400 and actual==expected and not errors and not server_errors and max(layout['documentWidth'],layout['bodyWidth'])<=layout['width']+2 and not layout['outside'] else 'REVIEW'
     except Exception as exc:row.update(status='REVIEW',reason=type(exc).__name__)
     results.append(row);print(name,width,path,row['status'],flush=True)
    context.close()
   browser.close()
 Path(a.output).write_text(json.dumps(results,indent=2))
 counts={s:sum(r['status']==s for r in results) for s in ('PASS','REVIEW','NOT_RUN')};print(counts)
 return 0 if counts['REVIEW']==counts['NOT_RUN']==0 and counts['PASS'] else 1
if __name__=='__main__':sys.exit(main())
