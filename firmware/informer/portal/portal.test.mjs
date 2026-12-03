import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {createSimulator,parseConnection} from "./simulator.mjs";
import {build} from "./build.mjs";
import {connectionError} from "./connection.mjs";
const require=createRequire(new URL("../../../renderer/package.json",import.meta.url));const {chromium}=require("playwright");
async function browserFixture(t,options={}){
 const server=createSimulator({port:0,...options});await new Promise(r=>server.listen(0,"127.0.0.1",r));
 const browser=await chromium.launch();t.after(async()=>{await browser.close();await new Promise(r=>server.close(r))});
 const page=await browser.newPage({viewport:{width:390,height:844}});
 return {page,browser,url:`http://127.0.0.1:${server.address().port}`};
}
async function openManual(page){
 if(await page.locator("#wifi-screen").isVisible()){
  if(await page.locator("#ssid-row").isVisible())return;
  await page.locator("#wifi-back").click();
 }
 await page.locator("#add-network").click();await page.locator("#wifi-screen").waitFor();
}
async function closeEditor(page){
 if(await page.locator("#wifi-screen").isVisible())await page.locator("#wifi-back").click();
}
async function fillWifi(page,ssid,password=""){
 await openManual(page);await page.locator("#ssid").fill(ssid);await page.locator("#password").fill(password);
}
async function runWifiTest(page){
 await page.locator("#wifi-test").click();await page.locator("#test-dialog").waitFor();
 await page.locator("#test-dialog-start").click();await page.locator("#test-dialog").waitFor({state:"hidden"});
}
async function waitResult(url){
 for(let i=0;i<200;i++){const result=await(await fetch(url+"/status")).json();if(!["testing","finalizing"].includes(result.phase))return result;await new Promise(r=>setTimeout(r,10))}
 throw Error("Test did not complete");
}
test("Cancel setup discards edits and returns using saved settings",async t=>{
 for(const saved of [true,false])await t.test(saved?"timetable":"setup required",async t=>{
  const {page,url}=await browserFixture(t,{scanDelayMs:1});
  if(saved)await fetch(url+"/__control",{method:"POST",body:"saved_settings"});
  const {csrf}=await(await fetch(url+"/session")).json();
  const draft=await fetch(url+"/draft",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({csrf,revision:"0",ssid:"Unsaved Wi-Fi",password:"unsaved password",connection:"http://10.0.0.9:8088/?token=unsaved"})});
  assert.equal(draft.status,200);
  await page.goto(url);await page.locator("#finish:not([disabled])").waitFor();
  let prompted=false;page.once("dialog",async dialog=>{prompted=true;await dialog.accept()});
  await page.locator("#finish").click();
  await page.getByText("Setup cancelled. Check the device screen.",{exact:true}).waitFor();
  assert.equal(prompted,true);
  const device=await(await fetch(url+"/__device")).json();
  assert.equal(device.title,saved?"TIMETABLE":"SETUP REQUIRED");
  if(!saved)assert.match(device.instructions,/4 seconds/);
  assert.equal((await fetch(url+"/session")).status,410);
 });
});
test("AP countdown warns at thirty seconds, extends once, and OK does not extend",async t=>{
 const {page,url}=await browserFixture(t);await page.goto(url);await page.locator("#fields:not([disabled])").waitFor();
 await fetch(url+"/__control",{method:"POST",body:"near_timeout"});await page.locator("#timeout-dialog").waitFor();
 await page.locator("#session-extend").click();await page.locator("#timeout-dialog").waitFor({state:"hidden"});
 assert.ok((await(await fetch(url+"/status")).json()).remaining_seconds>300);
 await fetch(url+"/__control",{method:"POST",body:"near_timeout"});await page.locator("#timeout-dialog").waitFor();
 await page.locator("#session-ok").click();assert.ok((await(await fetch(url+"/status")).json()).remaining_seconds<=29);
 await page.waitForTimeout(1100);assert.equal(await page.locator("#timeout-dialog").isVisible(),false);
 await fetch(url+"/__control",{method:"POST",body:"expire"});await page.getByRole("heading",{name:"WiFi setup timed out"}).waitFor();
 assert.equal(await page.locator("#setup-form").isVisible(),false);
 assert.equal(await page.getByText("After 5 minutes of inactivity WiFi access point was turned off.",{exact:true}).isVisible(),true);
 assert.equal(await page.getByText("Hold the round (boot) button for 4 seconds to start setup again",{exact:true}).isVisible(),true);
 await page.reload();await page.getByRole("heading",{name:"WiFi setup timed out"}).waitFor();assert.equal(await page.locator("#setup-form").isVisible(),false);
});
test("header menu shows battery and confirms reset before clearing settings and sleeping",async t=>{
 const {page,url}=await browserFixture(t,{testDelayMs:100});await fetch(url+"/__control",{method:"POST",body:"saved_settings"});
 await page.goto(url);await page.locator("#fields:not([disabled])").waitFor();
 assert.deepEqual(await page.locator("#device-menu summary").evaluate(el=>[getComputedStyle(el).borderTopWidth,getComputedStyle(el).backgroundColor]),["0px","rgba(0, 0, 0, 0)"]);await page.locator("#device-menu summary").click();assert.equal(await page.locator("#device-battery").innerText(),"Battery level: 72%");
 await page.locator("#reset-settings").click();await page.locator("#reset-dialog").waitFor();
 assert.match(await page.locator("#reset-dialog").innerText(),/remove the saved WiFi connection and connection string/);
 await page.locator("#reset-cancel").click();assert.deepEqual((await(await fetch(url+"/session")).json()).saved,{wifi:true,server:true});
 await page.locator("#device-menu summary").click();await page.locator("#reset-settings").click();await page.locator("#reset-confirm").click();
 await page.locator("#notice").getByText(/SETTINGS RESET/).waitFor();assert.equal(await page.locator("#reset-dialog").isVisible(),false);
 const state=await(await fetch(url+"/status")).json();assert.equal(state.phase,"sleeping");assert.deepEqual(state.saved,{wifi:false,server:false});
 assert.equal(await page.locator("#connection").inputValue(),"");assert.equal(await page.locator("#password").inputValue(),"");
});
test("reset failure reports partial clearing and allows retry; battery can be unknown",async t=>{
 const {page,url}=await browserFixture(t,{testDelayMs:50,battery:{percent:null,millivolts:3900}});await fetch(url+"/__control",{method:"POST",body:"saved_settings"});await fetch(url+"/__control",{method:"POST",body:"server_reset_failed"});
 await page.goto(url);await page.locator("#fields:not([disabled])").waitFor();await page.locator("#device-menu summary").click();
 assert.equal(await page.locator("#device-battery").innerText(),"Battery level unavailable (3.90 V)");await page.locator("#reset-settings").click();await page.locator("#reset-confirm").click();
 await page.locator("#reset-error").getByText(/Could not reset all settings/).waitFor();assert.deepEqual((await(await fetch(url+"/session")).json()).saved,{wifi:false,server:true});
 await fetch(url+"/__control",{method:"POST",body:"success"});await page.locator("#reset-confirm").click();await page.locator("#notice").getByText(/SETTINGS RESET/).waitFor();
 assert.deepEqual((await(await fetch(url+"/session")).json()).saved,{wifi:false,server:false});
});
test("Save changes requires complete first setup and effective changes to saved values",async t=>{
 const {page,url}=await browserFixture(t);
 await page.goto(url);await page.locator("#scan:not(.is-scanning)").waitFor();
 const disabled=async expected=>{await page.evaluate(()=>window.setupBeforeReload());assert.equal(await page.locator("#test").isDisabled(),expected)};
 await disabled(true);await page.locator("#connection").fill("http://10.0.0.2:8088/?token=synthetic");await disabled(true);
 await page.getByRole("button",{name:/^Home Wi-Fi, secured/}).click();await disabled(true);
 await page.locator("#password").fill("password");await disabled(false);
 await page.locator("#password").fill("");await disabled(true);await closeEditor(page);
 await page.getByRole("button",{name:/^<img/}).click();await disabled(false);await closeEditor(page);
 await fetch(url+"/__control",{method:"POST",body:"reset"});await fetch(url+"/__control",{method:"POST",body:"saved_settings"});
 await page.reload();await page.locator("#fields:not([disabled])").waitFor();await page.locator("#scan:not(.is-scanning)").waitFor();await disabled(true);
 await page.locator("#connection").fill(" http://10.0.0.2:8088/?token=%73ynthetic ");await disabled(true);
 await page.locator("#connection").fill("http://10.0.0.2:8089/?token=synthetic");await disabled(false);
 await page.locator("#test").click();assert.equal(await page.locator("#test-dialog-message").textContent(),"Settings will be saved, then Wi-Fi and the connection string will be tested. The device will disconnect, display the results on the screen, and go to sleep mode.");await page.locator("#test-dialog-cancel").click();
 await page.locator("#connection").fill("");await disabled(true);
 await page.locator("#use-saved").click();await page.locator("#password").fill("synthetic saved password");await disabled(true);
 await page.locator("#password").fill("changed password");await disabled(false);
 await page.reload();await page.locator("#fields:not([disabled])").waitFor();await page.locator("#scan:not(.is-scanning)").waitFor();await disabled(false);
 await page.locator(".network.selected").click();await page.locator("#wifi-apply").click();await page.locator("#overview").waitFor();await disabled(false);
 await page.locator("#connection").fill("http://10.0.0.2:8088/?token=synthetic");await disabled(false);
 await page.locator("#test").click();await page.locator("#test-dialog-start").click();await page.locator("#notice").getByText(/Settings saved. Check the device display/).waitFor();
});
test("final save accepts a manually entered open network and closes after acknowledgement",async t=>{
 const {page,url}=await browserFixture(t);
 await page.goto(url);
 await fillWifi(page,"Unlisted open network");
 await page.locator("#wifi-apply").click();
 await page.locator("#connection").fill("http://10.0.0.2:8088/?token=synthetic");
 let disconnected=false;
 await page.route("**/status",route=>disconnected?route.abort():route.continue());
 await page.route("**/complete",async route=>{
  const response=await route.fetch();
  assert.equal(response.status(),200);
  disconnected=true;
  await route.fulfill({response});
 });
 await page.locator("#test").click();
 await page.locator("#test-dialog-start").click();
 await page.locator("#notice").getByText(/Settings saved. Check the device display/).waitFor();
 assert.equal(await page.locator("#test-dialog").isVisible(),false);
 assert.equal(await page.locator("#connection").inputValue(),"");
});
test("Save changes stays enabled for an open network that shares a name with a stronger secured network",async t=>{
 const {page,url}=await browserFixture(t);
 await page.route("**/scan",async route=>{
  if(route.request().method()!=="GET")return route.continue();
  const response=await route.fetch(),scan=await response.json();
  if(scan.state==="done")scan.networks.push({ssid:"Home Wi-Fi",rssi:-65,security:"open",supported:true});
  await route.fulfill({response,json:scan});
 });
 await page.goto(url);
 await page.getByRole("button",{name:/^Home Wi-Fi, open/}).click();
 await page.locator("#wifi-apply").click();
 await page.locator("#connection").fill("http://10.0.0.2:8088/?token=synthetic");
 await page.evaluate(()=>window.setupBeforeReload());
 assert.equal(await page.locator("#test").isEnabled(),true);
});
test("a partial save keeps the draft and allows retry in the same setup window",async t=>{
 const {page,url}=await browserFixture(t);
 await page.goto(url);
 await fillWifi(page,"New network","new password");
 await page.locator("#wifi-apply").click();
 const connection="http://10.0.0.2:8088/?token=synthetic";
 await page.locator("#connection").fill(connection);
 const original=await(await fetch(url+"/session")).json();
 await fetch(url+"/__control",{method:"POST",body:"server_save_failed"});
 await page.locator("#test").click();
 await page.locator("#test-dialog-start").click();
 await page.locator("#notice").getByText(/Could not save all settings/).waitFor();
 const current=await(await fetch(url+"/session")).json();
 assert.equal(current.id,original.id);
 assert.equal(current.ap_generation,original.ap_generation);
 assert.deepEqual(current.saved,{wifi:true,server:false});
 assert.equal(current.saved_ssid,"New network");
 assert.equal(await page.locator("#connection").inputValue(),connection);
 assert.equal(await page.locator("#password").inputValue(),"new password");
 await fetch(url+"/__control",{method:"POST",body:"success"});
 await page.locator("#test").click();
 await page.locator("#test-dialog-start").click();
 await page.locator("#notice").getByText(/Settings saved. Check the device display/).waitFor();
 assert.deepEqual((await(await fetch(url+"/session")).json()).saved,{wifi:true,server:true});
});
test("a filled but invalid connection string enables Save and explains validation without losing edits",async t=>{
 const {page,url}=await browserFixture(t);await page.goto(url);await fillWifi(page,"Home","password");await page.locator("#wifi-apply").click();await page.locator("#overview").waitFor();
 await page.locator("#connection").fill("http://192.168.100.22");await page.locator("#connection").press("Tab");
 await page.locator("#connection-error").getByText(/port and token/).waitFor();assert.equal(await page.locator("#connection").getAttribute("aria-invalid"),"true");
 await page.locator("#connection").fill("http://192.168.100.22:8088/");await page.locator("#connection-error").getByText(/token is missing/).waitFor();
 await page.locator("#connection").fill("http://192.168.100.22/?token=example");await page.evaluate(()=>window.setupBeforeReload());
 assert.equal(await page.locator("#test").isEnabled(),true);await page.locator("#test").click();
 await page.locator("#connection-error").getByText(/port is missing/).waitFor();assert.equal(await page.locator("#test-dialog").isVisible(),false);
 await page.reload();await page.locator("#fields:not([disabled])").waitFor();await page.locator("#connection-error").getByText(/port is missing/).waitFor();
 assert.equal(await page.locator("#password").inputValue(),"password");assert.equal(await page.locator("#connection").inputValue(),"http://192.168.100.22/?token=example");
 assert.deepEqual((await(await fetch(url+"/session")).json()).saved,{wifi:false,server:false});assert.equal((await(await fetch(url+"/status")).json()).test_id,0);
 await page.locator("#connection").fill("http://192.168.100.22:8088/?token=example");await page.evaluate(()=>window.setupBeforeReload());await page.locator("#scan:not(.is-scanning)").waitFor();assert.equal(await page.locator("#test").isEnabled(),true);assert.equal(await page.locator("#connection-error").isVisible(),false);assert.equal(await page.locator("#connection").getAttribute("aria-invalid"),"false");
 await page.locator("#test").click();await page.locator("#test-dialog-start").click();await page.locator("#notice").getByText(/Settings saved. Check the device display/).waitFor();
});
test("saved-network block stays visible and top alerts can be dismissed",async t=>{
 const {page,url}=await browserFixture(t);await fetch(url+"/__control",{method:"POST",body:"saved_settings"});await page.goto(url);await fillWifi(page,"Home Wi-Fi","secret password");
 assert.equal(await page.getByText("Save this network, or test it first.",{exact:true}).count(),0);
 assert.equal(await page.getByText(/Setup closes five minutes/).count(),0);
 assert.equal(await page.getByText("Saving setup also tests Wi-Fi and the server. Check the device for the result; it will then sleep.",{exact:true}).count(),0);
 assert.equal(await page.locator("#test").textContent(),"Save changes");assert.equal(await page.locator("#finish").textContent(),"Cancel setup");
 assert.equal(await page.locator("#overview-actions").evaluate(el=>getComputedStyle(el).borderTopStyle),"solid");
 await page.locator("#wifi-saved-alert").waitFor();
 assert.equal(await page.locator("#wifi-saved-alert p").textContent(),"Network saved. The device will try to connect automatically to it.");
 assert.equal(await page.locator("#wifi-saved-alert .alert-dismiss").count(),0);
 assert.equal(await page.locator("#wifi-forget").isVisible(),true);
 for(const hover of [false,true]){
  if(hover)await page.locator("#wifi-forget").hover();
  assert.deepEqual(await page.locator("#wifi-forget").evaluate(el=>[getComputedStyle(el).textDecorationLine,getComputedStyle(el).color]),["none","rgb(180, 35, 24)"]);
 }
 const geometry=await page.evaluate(()=>[document.querySelector(".wifi-actions").getBoundingClientRect().bottom,document.querySelector("#wifi-saved-alert").getBoundingClientRect().top]);assert.ok(geometry[1]>geometry[0]);
 await page.route("**/status",route=>route.abort());await page.locator("#notice").getByText(/Waiting for the setup network/).waitFor();
 await page.locator("#notice-alert").getByRole("button",{name:"Dismiss alert"}).click();await page.waitForTimeout(1700);
 assert.equal(await page.locator("#notice-alert").isVisible(),false);assert.equal(await page.locator("#wifi-saved-alert").isVisible(),true);
 assert.equal(await page.locator("#password").inputValue(),"secret password");
 await page.unroute("**/status");await page.locator("#wifi-forget").click();await page.locator("#overview").waitFor();
 await page.locator("#notice-alert").getByText("Network forgotten.",{exact:true}).waitFor();
 await page.locator("#notice-alert").getByRole("button",{name:"Dismiss alert"}).click();assert.equal(await page.locator("#notice-alert").isVisible(),false);
 assert.equal((await(await fetch(url+"/session")).json()).saved.wifi,false);
});
test("edits do not reset the AP clock and a test restarts its five-minute window",async t=>{
 const server=createSimulator({port:0,testDelayMs:40});await new Promise(r=>server.listen(0,"127.0.0.1",r));t.after(()=>server.close());
 const url=`http://127.0.0.1:${server.address().port}`,session=await(await fetch(url+"/session")).json();
 const post=(route,fields)=>fetch(url+route,{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({csrf:session.csrf,...fields})});
 await fetch(url+"/__control",{method:"POST",body:"near_timeout"});
 await post("/draft",{revision:"0",ssid:"Home",password:"password",connection:""});assert.ok((await(await fetch(url+"/status")).json()).remaining_seconds<=29);
 await post("/wifi/test",{revision:"1"});const result=await waitResult(url);assert.ok(result.remaining_seconds>=299);assert.equal(result.ap_generation,session.ap_generation+1);
});
test("a test may outlast the old AP window and still restore the same setup session",async t=>{
 const server=createSimulator({port:0,sessionDurationMs:500,testDelayMs:800});await new Promise(r=>server.listen(0,"127.0.0.1",r));t.after(()=>server.close());
 const url=`http://127.0.0.1:${server.address().port}`,session=await(await fetch(url+"/session")).json();
 const post=(route,fields)=>fetch(url+route,{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({csrf:session.csrf,...fields})});
 await post("/draft",{revision:"0",ssid:"Home",password:"password",connection:""});assert.equal((await post("/wifi/test",{revision:"1"})).status,200);
 await new Promise(r=>setTimeout(r,600));assert.equal((await(await fetch(url+"/status")).json()).phase,"testing");
 const result=await waitResult(url);assert.equal(result.phase,"complete");assert.equal(result.session_id,session.id);assert.equal(result.ap_generation,session.ap_generation+1);assert.ok(result.remaining_seconds>0);
});
test("final save succeeds or reports the failing stage on the simulated display",async t=>{
 for(const outcome of ["success","wifi_failed","server_failed"]){
  const server=createSimulator({port:0,testDelayMs:30});await new Promise(r=>server.listen(0,"127.0.0.1",r));
  try{
   const url=`http://127.0.0.1:${server.address().port}`,session=await(await fetch(url+"/session")).json();
   const post=(route,fields)=>fetch(url+route,{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({csrf:session.csrf,...fields})});
   await post("/draft",{revision:"0",ssid:"Home",password:"password",connection:"http://10.0.0.2:80/?token=example"});
   await fetch(url+"/__control",{method:"POST",body:outcome});assert.equal((await post("/complete",{revision:"1"})).status,200);
   const initial=await(await fetch(url+"/session")).json();assert.deepEqual(initial.saved,{wifi:true,server:true});
   const result=await waitResult(url);assert.equal(result.phase,"sleeping");
   assert.equal(result.device.title,outcome==="success"?"SETUP COMPLETE":"SETUP FAILED");assert.match(result.device.instructions,/1 short press: update/);assert.match(result.device.instructions,/4 seconds/);
   if(outcome!=="success")assert.ok(result.device.detail.includes(outcome==="wifi_failed"?"Wi-Fi":"Server"));
  }finally{await new Promise(r=>server.close(r))}
 }
});
test("simplified copy and current-year footer link open in a new page",async t=>{
 const {page,url}=await browserFixture(t);
 await page.addInitScript(()=>{Date.prototype.getFullYear=()=>2035});
 await page.context().route("https://bettertomorrow.dev/**",route=>route.fulfill({contentType:"text/html",body:"<title>Footer link test</title>"}));
 await page.goto(url);await page.locator("#fields:not([disabled])").waitFor();
 assert.equal(await page.locator("header").innerText(),"");
 assert.equal(await page.getByText("Use /connect in your bot and paste the connection string here.",{exact:true}).count(),1);
 assert.equal(await page.getByText("Paste the connection string from your bot.",{exact:true}).count(),0);
 assert.equal(await page.locator("#wifi-saved").isVisible(),false);
 const link=page.getByRole("link",{name:"Better Tomorrow, 2035"});
 assert.equal(await link.getAttribute("href"),"https://bettertomorrow.dev/");
 assert.equal(await link.getAttribute("target"),"_blank");
 const style=await link.evaluate(el=>[getComputedStyle(el).color,getComputedStyle(el.parentElement).color,getComputedStyle(el).fontSize,getComputedStyle(el.parentElement).fontSize]);
 assert.equal(style[0],style[1]);assert.equal(style[2],style[3]);
 const popupEvent=page.waitForEvent("popup");await link.click();const popup=await popupEvent;
 await popup.waitForLoadState();assert.equal(popup.url(),"https://bettertomorrow.dev/");await popup.close();
});
test("Apply stages Wi-Fi without persisting, and testing restores the editor",async t=>{
 const {page,url}=await browserFixture(t,{testDelayMs:100});await page.goto(url);
 await page.getByRole("button",{name:/^Home Wi-Fi, secured/}).click();await page.locator("#password").fill("network password");
 assert.equal(await page.locator("#wifi-apply").textContent(),"Apply");await page.locator("#wifi-apply").click();await page.locator("#overview").waitFor();
 assert.equal((await(await fetch(url+"/session")).json()).saved.wifi,false);assert.equal((await(await fetch(url+"/status")).json()).test_id,0);
 await page.locator(".network.selected").click();const before=await(await fetch(url+"/status")).json();await runWifiTest(page);await page.locator("#wifi-result").getByText("WiFi connection successful",{exact:true}).waitFor();
 const result=await(await fetch(url+"/status")).json();assert.equal(result.ap_generation,before.ap_generation+1);assert.ok(result.remaining_seconds>=299);assert.equal(result.server.tested,false);assert.equal(result.wifi.saved,false);
 assert.equal(await page.locator("#notice").textContent(),"");await closeEditor(page);await page.waitForTimeout(1600);assert.equal(await page.locator("#notice").textContent(),"");
 await page.locator(".network.selected").click();await page.reload();await page.locator("#wifi-editor").waitFor();
 assert.equal(await page.locator("#ssid-row").isVisible(),false);assert.equal(await page.locator("#password").inputValue(),"network password");assert.equal(await page.locator("#password").getAttribute("type"),"password");
 assert.equal(await page.locator("#wifi-saved-alert").isVisible(),false);
});
test("test confirmation can cancel; manual editor survives failed test and reload",async t=>{
 const {page,url}=await browserFixture(t,{testDelayMs:100});await page.goto(url);await fillWifi(page,"Hidden network","wrong password");
 await page.locator("#wifi-test").click();await page.locator("#test-dialog").waitFor();
 assert.match(await page.locator("#test-dialog-message").textContent(),/disconnect temporarily/);
 assert.equal((await(await fetch(url+"/status")).json()).test_id,0);
 await page.locator("#test-dialog-cancel").click();assert.equal(await page.locator("#password").inputValue(),"wrong password");
 await fetch(url+"/__control",{method:"POST",body:"wifi_failed"});await runWifiTest(page);
 await page.locator("#wifi-result").getByText(/Connection failed/).waitFor();
 assert.equal(await page.locator("#password").inputValue(),"wrong password");
 assert.equal((await(await fetch(url+"/session")).json()).saved.wifi,false);
 await page.reload();await page.locator("#wifi-editor").waitFor();assert.equal(await page.locator("#ssid-row").isVisible(),true);
 assert.equal(await page.locator("#password").inputValue(),"wrong password");await page.locator("#wifi-back").click();await page.locator("#overview").waitFor();
});
test("applying Wi-Fi never persists and is independent of tests and server validity",async t=>{
 const server=createSimulator({port:0,testDelayMs:30});await new Promise(r=>server.listen(0,"127.0.0.1",r));t.after(()=>server.close());
 const url=`http://127.0.0.1:${server.address().port}`,session=await(await fetch(url+"/session")).json();
 const post=(route,fields)=>fetch(url+route,{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({csrf:session.csrf,...fields})});
 assert.equal((await post("/draft",{revision:"0",ssid:"Home",password:"password",connection:"unfinished server string"})).status,200);
 assert.equal((await post("/wifi/apply",{revision:"1"})).status,200);
 assert.deepEqual((await(await fetch(url+"/session")).json()).saved,{wifi:false,server:false});
 await fetch(url+"/__control",{method:"POST",body:"wifi_failed"});assert.equal((await post("/wifi/test",{revision:"1"})).status,200);await waitResult(url);
 assert.equal((await(await fetch(url+"/session")).json()).saved.wifi,false);
 await fetch(url+"/__control",{method:"POST",body:"wifi_save_failed"});assert.equal((await post("/wifi/apply",{revision:"1"})).status,200);assert.equal((await post("/wifi/apply",{revision:"0"})).status,409);
 assert.equal((await post("/wifi/forget",{})).status,200);
 const draft=await(await post("/draft/read",{})).json();assert.equal(draft.ssid,"");assert.equal(draft.password,"");assert.equal(draft.connection,"unfinished server string");
});
test("saved network can test without exposing or re-entering its password",async t=>{
 const {page,url}=await browserFixture(t,{testDelayMs:50});await fetch(url+"/__control",{method:"POST",body:"saved_settings"});
 await page.goto(url);await page.locator("#use-saved").click();
 assert.equal(await page.locator("#password").inputValue(),"");assert.equal(await page.locator("#password").getAttribute("required"),null);
 assert.ok(!(await page.locator("body").textContent()).includes("synthetic saved password"));
 assert.ok(!JSON.stringify(await(await fetch(url+"/session")).json()).includes("synthetic saved password"));
 await runWifiTest(page);await page.locator("#wifi-result").getByText("WiFi connection successful",{exact:true}).waitFor();
 await page.locator("#wifi-forget").click();await page.locator("#overview").waitFor();
 assert.deepEqual((await(await fetch(url+"/session")).json()).saved,{wifi:false,server:true});
});
test("page automatically scans forty networks, sorts signals, and uses icon controls",async t=>{
 const server=createSimulator({port:0,networkCount:40,scanDelayMs:1000,scanCooldownMs:0});
 await new Promise(r=>server.listen(0,"127.0.0.1",r));
 const url=`http://127.0.0.1:${server.address().port}`,browser=await chromium.launch();
 t.after(async()=>{await browser.close();await new Promise(r=>server.close(r))});
 const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];
 page.on("pageerror",e=>errors.push(e.message));
 let scans=0;page.on("request",r=>{if(r.url()===url+"/scan"&&r.method()==="POST")scans++});
 await page.goto(url);
 await page.locator("#scan.is-scanning").waitFor();
 assert.equal(await page.locator("#scan").textContent(),"");
 assert.equal(await page.locator(".refresh-icon").evaluate(el=>getComputedStyle(el).animationName),"scan-spin");
 assert.equal(await page.locator("#scan").getAttribute("aria-busy"),"true");
 assert.doesNotMatch(await page.locator("#notice").textContent(),/Scanning for networks/);
 await page.locator(".network:nth-child(40)").waitFor();
 assert.equal(scans,1);
 assert.equal(await page.locator(".network").count(),40);
 assert.equal(await page.locator(".network-signal").count(),40);
 assert.equal(await page.locator(".network").first().locator(".bar.on").count(),4);
 assert.equal(await page.locator(".network").last().locator(".bar.on").count(),0);
 assert.equal(await page.locator(".network-lock .lock-icon").count(),32);
 const rssis=await page.locator(".network").evaluateAll(rows=>rows.map(row=>Number(row.dataset.rssi)));
 assert.deepEqual(rssis,[...rssis].sort((a,b)=>b-a));
 assert.equal(await page.locator("#networks").evaluate(el=>el.scrollHeight>el.clientHeight),true);
 assert.equal(await page.locator("#scan").getAttribute("aria-busy"),"false");
 const html=await build(),logo=await readFile(new URL("./logo.svg",import.meta.url),"utf8");
 assert.ok(html.includes(logo));
 assert.equal(await page.locator(".brand svg").getAttribute("viewBox"),"0 0 164 31");
 await fillWifi(page,"First network","keep this password");await closeEditor(page);
 assert.equal(await page.locator("#selected-network").isVisible(),true);assert.equal(await page.locator("#selected-network .saved-badge").textContent(),"Selected");
 const last=page.locator(".network").last(),ssid=await last.locator(".network-name").textContent();
 await last.click();assert.equal(await page.locator("#ssid").inputValue(),ssid);
 assert.equal(await page.locator("#password").inputValue(),"keep this password");
 for(const width of [320,390,1024]){
  await page.setViewportSize({width,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 }
 await closeEditor(page);await page.locator("#scan").click();await page.locator("#scan.is-scanning").waitFor();
 await page.locator("#scan:not(.is-scanning)").waitFor();
 assert.equal(scans,2);assert.equal(await page.locator("#ssid").inputValue(),ssid);
 assert.equal(await page.locator(".network").first().getAttribute("data-ssid"),ssid);
 assert.equal(await page.locator(".network .selected-badge:visible").count(),1);
 assert.equal(await page.locator(".network").first().locator(".selected-badge").textContent(),"Selected");
 assert.equal(await page.locator("#selected-network").isVisible(),false);
 const remainingRssis=await page.locator(".network:not(.selected)").evaluateAll(rows=>rows.map(row=>Number(row.dataset.rssi)));
 assert.deepEqual(remainingRssis,[...remainingRssis].sort((a,b)=>b-a));
 await page.reload();await page.locator(".network.selected").waitFor();assert.equal(await page.locator(".network").first().getAttribute("data-ssid"),ssid);
 assert.equal(await page.locator("#password").inputValue(),"keep this password");
 assert.deepEqual(errors,[]);
});
test("an automatic empty scan shows an empty state and keeps manual entry usable",async t=>{
 const server=createSimulator({port:0});await new Promise(r=>server.listen(0,"127.0.0.1",r));
 const url=`http://127.0.0.1:${server.address().port}`,browser=await chromium.launch();
 t.after(async()=>{await browser.close();await new Promise(r=>server.close(r))});
 await fetch(url+"/__control",{method:"POST",body:"empty_scan"});
 const page=await browser.newPage();await page.goto(url);
 await page.getByRole("heading",{name:"No Wi-Fi networks found"}).waitFor();
 assert.equal(await page.locator(".network").count(),0);
 assert.equal(await page.locator("#wifi-empty").isVisible(),true);
 assert.equal(await page.locator("#scan").getAttribute("aria-busy"),"false");
 await openManual(page);await page.locator("#ssid").fill("Hidden network");
 assert.equal(await page.locator("#ssid").inputValue(),"Hidden network");
});
test("connection fixtures and standalone build",async()=>{for(const f of JSON.parse(await readFile(new URL("../connection-fixtures.json",import.meta.url)))){const result=parseConnection(f.input);assert.equal(!!result,f.valid,f.input);if(f.valid)assert.equal(connectionError(f.input),"");else if(f.input.trim())assert.ok(connectionError(f.input));if(f.valid)assert.deepEqual(result,{endpoint:f.endpoint,token:f.token})}const html=await build();assert.ok(Buffer.byteLength(html)<65536);assert.ok(!/<(?:script|link)[^>]+(?:src|href)=/.test(html))});
test("simulator portal preserves drafts and handles results",async t=>{
 const {page,url}=await browserFixture(t),remote=[];page.on("request",r=>{if(!r.url().startsWith(url))remote.push(r.url())});
 await page.goto(url);await fillWifi(page,"My network","secret");
 assert.equal(await page.locator("#password").getAttribute("type"),"password");
 await page.locator("#eye").click();assert.equal(await page.locator("#password").getAttribute("type"),"text");
 assert.equal(await page.locator("#eye-slash").isVisible(),true);
 await closeEditor(page);await page.locator("#connection").fill("http://10.0.0.2:8088/?token=abc");
 await page.evaluate(()=>window.setupBeforeReload());await page.reload();await page.locator("#fields:not([disabled])").waitFor();
 assert.equal(await page.locator("#password").inputValue(),"secret");assert.equal(await page.locator("#password").getAttribute("type"),"password");
 await page.getByRole("button",{name:/<img/}).waitFor();
 assert.equal(await page.locator("#networks img").count(),0);
 await page.getByRole("button",{name:/^Home Wi-Fi, secured/}).click();
 assert.equal(await page.locator("#ssid").inputValue(),"Home Wi-Fi");assert.equal(await page.locator("#password").inputValue(),"secret");
 await runWifiTest(page);await page.locator("#wifi-result").getByText("WiFi connection successful",{exact:true}).waitFor();
 assert.equal(await page.locator("#password").inputValue(),"secret");
 for(const width of [320,390,1024]){await page.setViewportSize({width,height:700});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)}
 assert.deepEqual(remote,[]);assert.ok(!(await (await fetch(url+"/status")).text()).includes("secret"));
 assert.equal((await fetch(url+"/draft/read",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:"csrf=wrong"})).status,403);
});
test("final save persists then tests, reports failure and sleeps",async t=>{
 const {page,url}=await browserFixture(t,{testDelayMs:100});await page.goto(url);await fillWifi(page,"Home","password");await closeEditor(page);
 await page.locator("#connection").fill("http://10.0.0.2:80/?token=x");await fetch(url+"/__control",{method:"POST",body:"server_failed"});
 await page.locator("#test").click();await page.locator("#test-dialog-start").click();
 await page.locator("#notice").getByText(/Settings saved. Check the device display/).waitFor();
 assert.equal((await waitResult(url)).phase,"sleeping");
 const display=await(await fetch(url+"/__device")).json();assert.match(display.detail,/Server connection failed/);assert.match(display.instructions,/4 seconds/);
 assert.deepEqual((await(await fetch(url+"/session")).json()).saved,{wifi:true,server:true});
 assert.equal(await page.locator("#password").inputValue(),"");
});
test("controls and development reload",async t=>{
 const {utimes}=await import("node:fs/promises"),{page,browser,url}=await browserFixture(t),errors=[];
 page.on("pageerror",e=>errors.push(e.message));await page.goto(url);await fillWifi(page,"Draft before reload");await closeEditor(page);
 await page.evaluate(()=>window.setupBeforeReload());const navigation=page.waitForEvent("load",{timeout:5000});
 await utimes(new URL("./style.css",import.meta.url),new Date(),new Date());await navigation;await page.locator("#fields:not([disabled])").waitFor();
 assert.equal(await page.locator("#ssid").inputValue(),"Draft before reload");
 const controls=await browser.newPage();controls.on("pageerror",e=>errors.push(e.message));await controls.goto(url+"/__controls");
 await controls.getByRole("button",{name:"Expire"}).click();await page.getByRole("heading",{name:"WiFi setup timed out"}).waitFor({timeout:5000});
 await controls.getByRole("button",{name:"New session"}).click();await page.reload();await page.locator("#fields:not([disabled])").waitFor();
 assert.equal(await page.locator("#ssid").inputValue(),"");assert.deepEqual(errors,[]);
});
test("protocol rejects unauthorized, stale and oversized writes",async t=>{const server=createSimulator({port:0});await new Promise(r=>server.listen(0,"127.0.0.1",r));t.after(()=>server.close());const url=`http://127.0.0.1:${server.address().port}`;const session=await (await fetch(url+"/session")).json();const post=(route,body,headers={})=>fetch(url+route,{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded",...headers},body});assert.equal((await post("/draft/read","csrf=wrong")).status,403);assert.equal((await post("/draft/read",`csrf=${session.csrf}`,{origin:"http://evil.example"})).status,403);assert.equal((await post("/draft",`csrf=${session.csrf}&revision=0&ssid=A&password=&connection=`)).status,200);assert.equal((await post("/draft",`csrf=${session.csrf}&revision=0&ssid=B&password=&connection=`)).status,409);assert.equal((await post("/draft",`csrf=${session.csrf}&revision=1&ssid=${"A".repeat(2100)}&password=&connection=`)).status,413);const response=await post("/draft/read",`csrf=${session.csrf}`);assert.equal(response.headers.get("cache-control"),"no-store");assert.equal((await response.json()).ssid,"A")});
test("lost acknowledgement is reconciled before a later edit",async t=>{const server=createSimulator({port:0});await new Promise(r=>server.listen(0,"127.0.0.1",r));t.after(()=>server.close());const url=`http://127.0.0.1:${server.address().port}`;const browser=await chromium.launch();t.after(()=>browser.close());const page=await browser.newPage();await page.goto(url);await openManual(page);let lost=false,readLost=false;await page.route("**/draft",async route=>{if(!lost){lost=true;await route.fetch();await route.abort()}else await route.continue()});await page.route("**/draft/read",async route=>{if(lost&&!readLost){readLost=true;await route.abort()}else await route.continue()});await page.locator("#ssid").fill("first");await page.locator("#wifi-result").getByText(/Could not complete/).waitFor();const saved=page.waitForResponse(r=>r.url().endsWith("/draft")&&r.request().postData()?.includes("ssid=later")&&r.status()===200);await page.locator("#ssid").fill("later");await saved;const restored=page.waitForResponse(r=>r.url().endsWith("/draft/read")&&r.request().method()==="POST");await page.reload();assert.equal((await (await restored).json()).ssid,"later");await page.locator("#fields:not([disabled])").waitFor();assert.equal(await page.locator("#ssid").inputValue(),"later")});
test("slow request body receives 408",async t=>{const net=await import("node:net");const server=createSimulator({port:0,bodyDeadlineMs:100});await new Promise(r=>server.listen(0,"127.0.0.1",r));t.after(()=>server.close());const port=server.address().port;const response=await new Promise((resolve,reject)=>{const socket=net.connect(port,"127.0.0.1",()=>socket.write(`POST /draft HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nContent-Type: application/x-www-form-urlencoded\r\nContent-Length: 100\r\nConnection: close\r\n\r\ncsrf=`));let text="";socket.on("data",chunk=>{text+=chunk;if(text.includes("body_timeout")){socket.destroy();resolve(text)}});socket.on("error",reject);socket.setTimeout(2000,()=>{socket.destroy();reject(Error("no response"))})});assert.match(response,/HTTP\/1\.1 408/)});
test("old scan and test callbacks cannot complete a new session",async t=>{const server=createSimulator({port:0,scanDelayMs:300,testDelayMs:300});await new Promise(r=>server.listen(0,"127.0.0.1",r));t.after(()=>server.close());const url=`http://127.0.0.1:${server.address().port}`,pause=ms=>new Promise(r=>setTimeout(r,ms));const control=value=>fetch(url+"/__control",{method:"POST",body:value});const csrf=async()=>(await (await fetch(url+"/session")).json()).csrf;const post=(route,body)=>fetch(url+route,{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams(body)});let token=await csrf();await post("/scan",{csrf:token});await pause(150);await control("reset");token=await csrf();await post("/scan",{csrf:token});const draft=await post("/draft",{csrf:token,revision:"0",ssid:"during scan",password:"",connection:""});assert.equal(draft.status,200);assert.equal((await (await post("/draft/read",{csrf:token})).json()).ssid,"during scan");assert.equal((await post("/finish",{csrf:token,discard:"1"})).status,409);await pause(200);assert.equal((await (await fetch(url+"/scan")).json()).state,"scanning");await pause(150);assert.equal((await (await fetch(url+"/scan")).json()).state,"done");await control("saved_settings");await control("wifi_failed");assert.equal((await post("/test",{csrf:token,revision:"1"})).status,200);await pause(150);await control("reset");token=await csrf();await control("saved_settings");assert.equal((await post("/test",{csrf:token,revision:"0"})).status,200);await pause(200);assert.equal((await (await fetch(url+"/status")).json()).phase,"testing");await pause(150);const status=await (await fetch(url+"/status")).json();assert.equal(status.phase,"complete");assert.equal(status.wifi.ok,true)});
test("body crossing session expiry or reset cannot mutate draft",async t=>{const net=await import("node:net");const server=createSimulator({port:0,bodyDeadlineMs:3000});await new Promise(r=>server.listen(0,"127.0.0.1",r));t.after(()=>server.close());const port=server.address().port,url=`http://127.0.0.1:${port}`;const control=value=>fetch(url+"/__control",{method:"POST",body:value});async function partial(change){const session=await (await fetch(url+"/session")).json(),body=new URLSearchParams({csrf:session.csrf,revision:"0",ssid:"must not save",password:"",connection:""}).toString();let started;const seen=new Promise(r=>started=r);server.once("request",req=>{if(req.url==="/draft")started()});const socket=net.connect(port,"127.0.0.1");let response="";socket.on("data",c=>response+=c);await new Promise(r=>socket.once("connect",r));socket.write(`POST /draft HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nContent-Type: application/x-www-form-urlencoded\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body.slice(0,5)}`);await seen;await control(change);socket.end(body.slice(5));await new Promise(r=>socket.once("close",r));assert.match(response,/HTTP\/1\.1 410/)}await partial("expire");assert.equal((await fetch(url+"/session")).status,410);await control("reset");await partial("reset");const current=await (await fetch(url+"/session")).json();const read=await fetch(url+"/draft/read",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({csrf:current.csrf})});assert.deepEqual(await read.json(),{revision:0,has_changes:false,ssid:"",password:"",connection:""})});
