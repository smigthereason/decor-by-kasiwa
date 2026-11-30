#!/usr/bin/env python3
"""Test actual shared CSS declarations in isolated HTML, not a Next.js browser test."""
import argparse, re
from pathlib import Path
from playwright.sync_api import sync_playwright

p=argparse.ArgumentParser();p.add_argument('--chromium-executable');a=p.parse_args()
css=(Path(__file__).resolve().parent.parent/'app/globals.css').read_text()
# Strip Tailwind build directives only. All ordinary project CSS is passed to the browser.
css=re.sub(r'@import "tailwindcss";', '', css)
css=re.sub(r'@theme inline\s*\{[^}]*\}', '', css)
fixture='''<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><style>'''+css+'''</style><style>
.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.flex{display:flex;gap:8px}.overflow-x-auto{overflow-x:auto} .fixture-card{padding:8px;border:1px solid #aaa}.fixture-input{width:100%;font-size:12px} .fixture-table{min-width:680px} .fixture-content{padding:12px} @media(min-width:1024px){.fixture-content{padding-left:260px}}
</style></head><body><div class="dbk-workspace fixture-content"><div class="grid"><article class="dbk-metric fixture-card"><p class="dbk-metric-value">Ksh 123,456,789,123.45</p></article><article class="dbk-metric fixture-card"><p class="dbk-metric-value">Ksh 12,345,678</p></article></div><div class="grid"><label>Date<input class="fixture-input" type="date" value="2026-11-30"></label><label>Search<input class="fixture-input" type="text" value="Long search string"></label></div><div class="flex"><p>LongUnbrokenCustomerEmailAddressExample@example.invalid</p><button>Continue</button></div><div class="overflow-x-auto" id="table-scroll"><table class="fixture-table"><tr><td>Product</td><td>Amount</td></tr></table></div></div></body></html>'''
with sync_playwright() as pw:
 browser=pw.chromium.launch(**({'executable_path':a.chromium_executable} if a.chromium_executable else {}))
 for width,height in [(320,568),(390,844),(768,1024),(844,390),(1024,768),(1280,900),(1920,1080)]:
  page=browser.new_page(viewport={'width':width,'height':height});page.set_content(fixture)
  result=page.evaluate('''() => ({ root:document.documentElement.scrollWidth, body:document.body.scrollWidth, width:document.documentElement.clientWidth, metrics:[...document.querySelectorAll('.dbk-metric-value')].map(e=>({client:e.clientWidth,scroll:e.scrollWidth,text:e.textContent,size:getComputedStyle(e).fontSize})), inputs:[...document.querySelectorAll('input')].map(e=>({right:e.getBoundingClientRect().right,size:getComputedStyle(e).fontSize})), table:document.querySelector('#table-scroll').scrollWidth, tableClient:document.querySelector('#table-scroll').clientWidth })''')
  assert max(result['root'],result['body'])<=result['width']+1, result
  assert all(m['scroll']<=m['client']+1 for m in result['metrics']),result
  assert result['metrics'][0]['text']=='Ksh 123,456,789,123.45',result
  assert all(i['right']<=width+1 for i in result['inputs']),result
  if width<768: assert all(i['size']=='16px' for i in result['inputs']),result
  if width<680: assert result['table']>result['tableClient'],result
  print(f'PASS Chromium {browser.version}: {width}x{height}, metric {result["metrics"][0]["size"]}, local table scroll preserved')
  page.close()
 browser.close()
