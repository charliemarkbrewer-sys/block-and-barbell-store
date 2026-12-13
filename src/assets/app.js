(()=>{"use strict";
const CFG=window.STORE||{},KEY="bb_cart_v1",$=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const money=c=>"$"+(c/100).toFixed(2);
// link helper: "/" paths on the live site; relative index.html paths in offline previews
const U=p=>{p=String(p).replace(/^\//,"");return CFG.root?CFG.root+(p===""||p.endsWith("/")?p+"index.html":p.replace(/\/(\?|$)/,"/index.html$1")):"/"+p};
const track=(ev,d={})=>{try{window.fbq&&fbq("track",ev,{currency:"USD",...d});window.ttq&&ttq.track(ev==="Purchase"?"CompletePayment":ev,{currency:"USD",...d})}catch{}};
// delivery estimate in business days (Baymard: show dates, not speeds)
const addBiz=(d,n)=>{d=new Date(d);while(n>0){d.setDate(d.getDate()+1);const w=d.getDay();if(w&&w<6)n--}return d};
const fmt=d=>d.toLocaleDateString("en-US",{month:"short",day:"numeric"});
$$("[data-eta]").forEach(e=>{const[a,b]=e.dataset.eta.split("-").map(Number);e.textContent=`Get it ${fmt(addBiz(Date.now(),a))} \u2013 ${fmt(addBiz(Date.now(),b))}`});
let catalog=null;
const loadCat=()=>catalog?Promise.resolve(catalog):fetch(U("catalog.json")).then(r=>r.json()).then(d=>(catalog=Object.fromEntries(d.map(p=>[p.id,p]))));
const read=()=>{try{const v=JSON.parse(localStorage.getItem(KEY));return Array.isArray(v)?v:[]}catch{return[]}};
const write=c=>{localStorage.setItem(KEY,JSON.stringify(c));render()};
const keyOf=l=>l.id+"|"+(l.option||"");
function add(id,option,qty){const c=read(),k=id+"|"+(option||""),f=c.find(l=>keyOf(l)===k);
  if(f)f.qty=Math.min(10,f.qty+qty);else c.push({id,option:option||"",qty:Math.min(10,qty)});write(c)}
function setQty(k,q){let c=read();c=q<1?c.filter(l=>keyOf(l)!==k):c.map(l=>keyOf(l)===k?{...l,qty:Math.min(10,q)}:l);write(c)}
function totals(c){const sub=c.reduce((s,l)=>s+(catalog[l.id]?catalog[l.id].price*l.qty:0),0);
  const ship=sub===0||sub>=CFG.freeMin?0:CFG.flat;return{sub,ship,tot:sub+ship}}
function lineHTML(l){const p=catalog[l.id];if(!p)return"";const k=keyOf(l);
  return `<div class="line" data-k="${k}"><img src="${U(p.image)}" alt="" width="72" height="72" loading="lazy"><div><div class="nm">${p.name}</div>${l.option?`<div class="op">${l.option}</div>`:""}<div class="qty"><button type="button" data-d="-1" aria-label="Decrease quantity">&minus;</button><input inputmode="numeric" value="${l.qty}" aria-label="Quantity"><button type="button" data-d="1" aria-label="Increase quantity">+</button></div><button type="button" class="rm">Remove</button></div><div><b>${money(p.price*l.qty)}</b></div></div>`}
function bindLines(root){$$(".line",root).forEach(el=>{const k=el.dataset.k,inp=$("input",el);
  $$("[data-d]",el).forEach(b=>b.onclick=()=>setQty(k,(+inp.value||0)+ +b.dataset.d));
  inp.onchange=()=>setQty(k,parseInt(inp.value,10)||0);$(".rm",el).onclick=()=>setQty(k,0)})}
function shipMsg(sub){if(sub>=CFG.freeMin)return"You unlocked free shipping.";return`Add ${money(CFG.freeMin-sub)} more for free shipping.`}
function render(){const c=read(),n=c.reduce((s,l)=>s+l.qty,0);$$(".count").forEach(e=>e.textContent=n);
  if(!catalog)return;const t=totals(c),d=$("#drawer");
  if(d){$(".lines",d).innerHTML=c.length?c.map(lineHTML).join(""):`<div class="empty"><p class="disp" style="font-size:1.6rem">Your cart is empty</p><p>Go get some reps in.</p><a class="btn" href="${U("shop/")}">Shop gear</a></div>`;
    bindLines(d);$("footer",d).hidden=!c.length;$("[data-sub]",d).textContent=money(t.sub);
    $("[data-shipmsg]",d).textContent=shipMsg(t.sub);$(".ship-bar i",d).style.width=Math.min(100,t.sub/CFG.freeMin*100)+"%";
    const have=new Set(c.map(l=>l.id)),up=Object.values(catalog).find(p=>!have.has(p.id)&&p.inStock),u=$("[data-upsell]",d);
    u.hidden=!(up&&c.length);if(up)u.innerHTML=`<img src="${U(up.image)}" alt="" width="52" height="52" loading="lazy"><div><div class="mut" style="font-size:.75rem;text-transform:uppercase;letter-spacing:.08em">Complete the setup</div><b>${up.name}</b> <span class="mut">${money(up.price)}</span></div><button type="button" class="btn" data-add="${up.id}" data-option="${up.options[0]||""}">Add</button>`}
  const co=$("#co-lines");if(co){co.innerHTML=c.length?c.map(lineHTML).join(""):`<div class="empty"><p>Your cart is empty.</p><a class="btn" href="${U("shop/")}">Shop gear</a></div>`;bindLines(co);
    $("[data-co-sub]").textContent=money(t.sub);$("[data-co-ship]").textContent=t.ship?money(t.ship):"Free";$("[data-co-tot]").textContent=money(t.tot);
    $$(".paybtn,#paypal-buttons").forEach(b=>{b.hidden=!c.length})}}
function openCart(){loadCat().then(()=>{render();document.body.classList.add("cart-open");$("#drawer").inert=false;$("#drawer .x").focus()})}
function closeCart(){if(!document.body.classList.contains("cart-open"))return;document.body.classList.remove("cart-open");$("#drawer").inert=true;const cb=$(".cartbtn");cb&&cb.focus({preventScroll:true})}
function toast(m){let t=$(".toast");if(!t){t=document.createElement("div");t.className="toast";t.setAttribute("role","status");document.body.append(t)}t.textContent=m;t.classList.add("on");clearTimeout(t._t);t._t=setTimeout(()=>t.classList.remove("on"),2200)}
document.addEventListener("click",e=>{const a=e.target.closest("[data-add]");
  if(a){e.preventDefault();const form=a.closest("form"),opt=form?(new FormData(form).get("option")||""):(a.dataset.option||""),q=form&&$("[name=qty]",form)?parseInt($("[name=qty]",form).value,10)||1:1;
    add(a.dataset.add,opt,q);const p=catalog&&catalog[a.dataset.add];track("AddToCart",{content_ids:[a.dataset.add],content_type:"product",value:p?p.price*q/100:undefined});openCart();return}
  if(e.target.closest("[data-open-cart]")){e.preventDefault();openCart()}
  if(e.target.closest("[data-close-cart]"))closeCart()});
document.addEventListener("keydown",e=>{if(e.key==="Escape")closeCart()});
// product page qty + sticky bar
$$(".pdp .qty").forEach(q=>{const i=$("input",q);$$("[data-step]",q).forEach(b=>b.onclick=()=>{i.value=Math.max(1,Math.min(10,(+i.value||1)+ +b.dataset.step))})});
const mbar=$(".mbar"),buy=$(".buy");if(mbar&&buy&&"IntersectionObserver"in window){new IntersectionObserver(([en])=>mbar.classList.toggle("on",!en.isIntersecting&&en.boundingClientRect.top<0)).observe(buy);
  $(".btn",mbar).onclick=()=>$(".buy [data-add]").click()}
// checkout
async function post(url,body){const r=await fetch(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});let d={};try{d=await r.json()}catch{}if(!r.ok)throw Object.assign(new Error(d.error||"Checkout failed. Please try again."),{status:r.status});return d}
function showErr(m){const n=$("#co-msg");n.hidden=false;n.className="note err";n.textContent=m}
const ic=()=>{const c=read();track("InitiateCheckout",{num_items:c.reduce((s,l)=>s+l.qty,0),value:catalog?totals(c).tot/100:undefined})};
const sbtn=$("#pay-stripe");if(sbtn)sbtn.onclick=async()=>{ic();sbtn.disabled=true;sbtn.textContent="Connecting...";
  try{if(CFG.preview)throw new Error("Preview only: payment opens on the live store once Stripe is connected.");const d=await post("/api/stripe-checkout",{items:read()});location.href=d.url}catch(err){showErr(err.message);sbtn.disabled=false;sbtn.textContent="Pay with card"}};
if($("#paypal-buttons")&&CFG.paypal){const s=document.createElement("script");s.src="https://www.paypal.com/sdk/js?client-id="+encodeURIComponent(CFG.paypal)+"&currency=USD&intent=capture&disable-funding=card";
  s.onload=()=>paypal.Buttons({style:{shape:"pill",color:"gold",layout:"vertical",label:"paypal"},
    createOrder:()=>post("/api/paypal-order",{items:read()}).then(d=>d.id),
    onApprove:d=>post("/api/paypal-capture",{orderID:d.orderID}).then(()=>{localStorage.removeItem(KEY);location.href=U("thank-you/")+"?via=paypal"}),
    onError:err=>showErr(err&&err.message||"PayPal checkout failed.")}).render("#paypal-buttons");document.head.append(s)}
if(/thank-you/.test(location.pathname)){const q=new URLSearchParams(location.search),k="bb_px_"+(q.get("session_id")||q.get("via"));
  if(!sessionStorage.getItem(k)){sessionStorage.setItem(k,1);track("Purchase",{value:(+q.get("v")||0)/100})}localStorage.removeItem(KEY)}
if(window.PRODUCT)track("ViewContent",{content_ids:[PRODUCT.id],content_type:"product",value:PRODUCT.price/100});
// newsletter
const nl=$("#nl");if(nl)nl.onsubmit=async e=>{e.preventDefault();const m=$("#nl-msg"),b=$("button",nl);b.disabled=true;
  try{await post("/api/subscribe",{email:$("input",nl).value});m.textContent="You're on the list. Watch your inbox.";nl.reset();track("Lead")}catch(err){m.textContent=err.message}b.disabled=false};
if($("#co-lines"))loadCat().then(render);else render();
// warm catalog on idle so the drawer opens instantly
(window.requestIdleCallback||setTimeout)(()=>loadCat().then(render));
})();
