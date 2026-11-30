'use strict';
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

(async () => {
  const server = http.createServer((req,res) => {
    const pathname = new URL(req.url,'http://localhost').pathname;
    const relative = pathname === '/' ? 'index.html' : pathname.slice(1);
    const file = path.resolve(__dirname,relative);
    if (!file.startsWith(__dirname+path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {res.writeHead(404).end();return;}
    const ext=path.extname(file);
    res.setHeader('Content-Type',({'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.png':'image/png','.svg':'image/svg+xml'})[ext]||'application/octet-stream');
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser=await chromium.launch({headless:true});
    const base='http://127.0.0.1:'+server.address().port;
    for (const width of [390,1440]) {
      const page=await browser.newPage({viewport:{width,height:850}});
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());
      const ids=['targetWeight','charge','targetRm','plateTotal','scoreBw','scoreTotal'];
      const values=['315','315','400','225','100','500'];
      const blank=async ids=>{for(const id of ids)assert.equal(await page.locator('#'+id).inputValue(),'',id+' not cleared');};
      const emptyResults=async()=>{
        assert.equal(await page.locator('#warmupBody tr').count(),0);
        assert.match(await page.locator('#rmResult').innerText(),/--/);
        assert.match(await page.locator('#targetLoadResult').innerText(),/--/);
        assert.match(await page.locator('#plateResult').innerText(),/--/);
        assert.equal(await page.locator('#plateBody tr').count(),0);
        assert.equal(await page.locator('#plateVisual').innerHTML(),'');
        for (const id of ['dotsScore','wilksScore','ipfGlScore'])assert.equal(await page.locator('#'+id).innerText(),'--');
        assert.ok(await page.locator('#afterSetResult').isHidden());
        assert.ok(await page.locator('#useEstimatedRm').isDisabled());
        for (const id of ['warmupMessage','plateMessage','scoreMessage'])assert.ok(await page.locator('#'+id).isHidden());
      };
      await page.goto(base);
      await page.locator('#topReps option').first().waitFor({state:'attached'});
      await blank(ids);
      await emptyResults();
      for(let i=0;i<ids.length;i++)await page.locator('#'+ids[i]).fill(values[i]);
      assert.ok(await page.locator('#warmupBody tr').count()>0);
      assert.match(await page.locator('#rmResult').innerText(),/388 lb/);
      assert.match(await page.locator('#targetLoadResult').innerText(),/345 lb/);
      assert.notEqual(await page.locator('#dotsScore').innerText(),'--');
      await page.locator('[data-reset=warmup]').click();
      await blank(['targetWeight']);
      assert.equal(await page.locator('#warmupBody tr').count(),0);
      assert.equal(await page.locator('#charge').inputValue(),'315');
      await page.locator('[data-reset=rm]').click();
      await blank(['charge']);
      assert.ok(await page.locator('#useEstimatedRm').isDisabled());
      assert.match(await page.locator('#rmResult').innerText(),/--/);
      assert.equal(await page.locator('#targetRm').inputValue(),'400');
      await page.locator('#afterSet summary').click();
      await page.locator('[data-feel=easier]').click();
      assert.ok(await page.locator('#afterSetResult').isVisible());
      await page.locator('[data-reset=target]').click();
      await blank(['targetRm']);
      assert.ok(await page.locator('#afterSetResult').isHidden());
      await page.locator('[data-reset=plates]').click();
      await blank(['plateTotal']);
      await page.locator('[data-reset=scores]').click();
      await blank(['scoreBw','scoreTotal']);
      await emptyResults();
      await page.reload();
      await blank(ids);
      await emptyResults();
      // Scores: clearing an individual field invalidates the result and survives unit conversion.
      await page.locator('#scoreBw').fill('100');
      await page.locator('#scoreTotal').fill('500');
      await page.locator('#scoreBw').fill('');
      assert.equal(await page.locator('#dotsScore').innerText(),'--');
      await page.locator('#scoreUnit').selectOption('lb');
      await blank(['scoreBw']);
      assert.notEqual(await page.locator('#scoreTotal').inputValue(),'');
      await page.locator('#scoreUnit').selectOption('kg');
      await blank(['scoreBw']);
      // Global reset must persist synchronously even when a save is pending.
      for(let i=0;i<ids.length;i++)await page.locator('#'+ids[i]).fill(values[i]);
      await page.locator('#resetAll').click();
      const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('kr-force-tools-v1')));
      for(const key of ['targetWeight','charge','targetRm','plateTotal'])assert.equal(saved[key],'');
      assert.equal(saved.scoreBwKg,null);
      assert.equal(saved.scoreTotalKg,null);
      await page.reload();
      await blank(ids);
      await emptyResults();
      // The tools still work after a reset.
      await page.locator('#charge').fill('315');
      assert.match(await page.locator('#rmResult').innerText(),/388 lb/);
      await page.locator('#useEstimatedRm').click();
      assert.ok(Number(await page.locator('#targetRm').inputValue())>380);
      assert.deepEqual(errors,[]);
      await page.close();
      console.log('PASS: all five reset buttons, global reset, reload and score units at '+width+'px');
    }
  }finally{
    if(browser)await browser.close();
    await new Promise(resolve=>server.close(resolve));
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
