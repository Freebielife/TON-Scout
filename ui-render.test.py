from playwright.sync_api import sync_playwright
from pathlib import Path
import json, shutil
root=Path.cwd()
with sync_playwright() as p:
 browser=p.chromium.launch(headless=True,executable_path=shutil.which('google-chrome') or shutil.which('chromium'),args=['--no-sandbox'])
 results=[]
 for lang in ['ru','en']:
  for width in [200,320,480]:
   page=browser.new_page(viewport={'width':width,'height':800})
   page.add_init_script("window.calls=[];window.TelegramWidget={ready(){},request(data){window.calls.push(data);return Promise.resolve({result:JSON.stringify({ok:true})})}};")
   page.goto((root/'.preview'/('selector-'+lang+'.html')).as_uri())
   assert page.locator('.project').count()==18
   assert page.locator('#start').is_disabled()
   page.locator('#all').click();assert page.locator('.project[aria-pressed=true]').count()==18
   page.locator('#none').click();assert page.locator('#start').is_disabled()
   for i in [0,1,4,7]: page.locator('.project').nth(i).click()
   assert page.evaluate('window.calls.length')==0
   assert page.locator('.project[aria-pressed=true]').count()==4
   dims=page.evaluate('({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,height:document.body.scrollHeight})')
   assert dims['scroll']<=width,dims
   assert dims['height']<=600,dims
   page.locator('#start').click()
   assert page.evaluate('window.calls.length')==1
   assert page.evaluate('window.calls[0]')=='run:123:43'
   results.append({'language':lang,'width':width,**dims})
   if lang=='ru' and width==320: page.screenshot(path=str(root/'.preview/selector-mobile.png'),full_page=True)
   page.close()
 for width in [200,320,480]:
  page=browser.new_page(viewport={'width':width,'height':800});page.goto((root/'.preview/report.html').as_uri())
  page.locator('summary').evaluate_all('(items)=>items.forEach(x=>x.click())')
  assert page.evaluate('document.documentElement.scrollWidth')<=width
  assert 'API owner' not in page.locator('body').inner_text()
  assert all('tonviewer' not in a for a in page.locator('a').evaluate_all('(a)=>a.map(x=>x.href)'))
  if width==320: page.screenshot(path=str(root/'.preview/report-mobile.png'),full_page=True)
  page.close()
 browser.close();print(json.dumps(results))
