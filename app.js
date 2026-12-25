import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const root = document.getElementById("app");
const cfg = window.COFFEE_CONFIG || {};
const configured = cfg.supabaseUrl && cfg.supabaseAnonKey &&
  cfg.supabaseUrl.startsWith("https://") && !cfg.supabaseUrl.includes("YOUR-");
let supabase = null, currentUser = null, currentProfile = null, page = "dashboard";
let customersCache = [], offersCache = [], profilesCache = [];

const esc = (s="") => String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmtDate = s => s ? new Date(s).toLocaleDateString("he-IL") : "—";
const isAdmin = () => currentProfile?.role === "admin";
const toast = msg => { const el=document.createElement("div"); el.className="toast"; el.textContent=msg; document.body.appendChild(el); setTimeout(()=>el.remove(),3000); };

if ("serviceWorker" in navigator) window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(()=>{}));

function showSetup() {
  root.innerHTML = `<div class="login-wrap"><div class="login-card">
    <div class="brand"><div class="brand-mark">CO</div><div><h1>COFFEE CO</h1><p>ADMINISTRATION</p></div></div>
    <h2>הגדרת מערכת הניהול</h2>
    <p class="sub">כדי להפעיל התחברות מאובטחת ושמירת נתונים, יש לחבר את המערכת לפרויקט Supabase.</p>
    <div class="notice">קובץ ההגדרות <b>config.js</b> עדיין מכיל ערכי דוגמה. יש ליצור פרויקט Supabase, להריץ את קובץ ה-SQL המצורף ולהכניס את Project URL ואת ה-anon public key.</div>
    <p class="small-note" style="margin-top:16px">למען אבטחת המידע, אין להכניס למערכת מפתח service_role או סיסמת מנהל בתוך קובץ האתר.</p>
  </div></div>`;
}

function loginView(error="") {
  root.innerHTML = `<div class="login-wrap"><form class="login-card" id="loginForm">
    <div class="brand"><div class="brand-mark">CO</div><div><h1>COFFEE CO</h1><p>ADMINISTRATION</p></div></div>
    <h2>כניסה למערכת</h2><p class="sub">מערכת ניהול מועדון הלקוחות</p>
    ${error?`<div class="error">${esc(error)}</div>`:""}
    <div class="field"><label for="email">כתובת דוא״ל</label><input id="email" type="email" autocomplete="username" required placeholder="name@example.com" dir="ltr"></div>
    <div class="field"><label for="password">סיסמה</label><input id="password" type="password" autocomplete="current-password" required placeholder="הסיסמה שלך" dir="ltr"></div>
    <button class="btn full" type="submit">כניסה מאובטחת</button>
    <p class="small-note" style="margin-top:14px;text-align:center">הגישה מיועדת למנהל ולעובדים שהוזמנו למערכת בלבד.</p>
  </form></div>`;
  document.getElementById("loginForm").addEventListener("submit", async e=>{
    e.preventDefault(); const btn=e.submitter; btn.disabled=true; btn.textContent="מתחבר…";
    const {error}=await supabase.auth.signInWithPassword({email:document.getElementById("email").value.trim(),password:document.getElementById("password").value});
    if(error){loginView("פרטי ההתחברות שגויים או שלא ניתן להתחבר כרגע.");return;}
    await loadSession();
  });
}

async function loadSession() {
  const {data:{user}}=await supabase.auth.getUser();
  currentUser=user;
  if(!user){currentProfile=null;loginView();return;}
  const {data,error}=await supabase.from("profiles").select("id,full_name,role").eq("id",user.id).single();
  if(error || !data){await supabase.auth.signOut();loginView("לא הוגדרו הרשאות למשתמש הזה. יש לפנות למנהל המערכת.");return;}
  currentProfile=data;
  if(!["admin","staff"].includes(data.role)){await supabase.auth.signOut();loginView("אין הרשאה להיכנס למערכת.");return;}
  await renderShell();
}

const navItems = [
  ["dashboard","⌂","ראשי"],
  ["customers","♙","לקוחות"],
  ["offers","✦","מבצעים"],
  ...(isAdmin()?[["team","♧","עובדים"],["settings","⚙","הגדרות"]]:[])
];
function navMarkup(mobile=false){
  return navItems.map(([id,icon,label])=>`<button class="nav-btn ${page===id?"active":""}" data-page="${id}"><span class="ico">${icon}</span><span>${label}</span></button>`).join("");
}
async function renderShell(){
  root.innerHTML=`<div class="app-shell">
    <header class="topbar"><div class="topbrand"><div class="brand-mark">CO</div><div><strong>COFFEE CO</strong><small>MEMBERS CLUB ADMIN</small></div></div>
    <div class="user-area"><span class="role-pill">${isAdmin()?"מנהל ראשי":"עובד"}</span><span class="user-email">${esc(currentUser.email||"")}</span><button class="btn secondary small" id="logoutBtn">יציאה</button></div></header>
    <div class="layout"><aside class="sidebar">${navMarkup()}</aside><main class="content" id="pageContent"></main></div>
    <nav class="mobile-nav">${navMarkup(true)}</nav></div>`;
  root.querySelectorAll("[data-page]").forEach(b=>b.addEventListener("click",()=>{page=b.dataset.page;renderShell();}));
  document.getElementById("logoutBtn").addEventListener("click",async()=>{await supabase.auth.signOut();currentUser=null;currentProfile=null;loginView();});
  await renderPage();
}
async function renderPage(){
  const el=document.getElementById("pageContent");
  el.innerHTML=`<div class="empty">טוען נתונים…</div>`;
  try{
    if(page==="dashboard") await dashboardPage(el);
    else if(page==="customers") await customersPage(el);
    else if(page==="offers") await offersPage(el);
    else if(page==="team" && isAdmin()) await teamPage(el);
    else if(page==="settings" && isAdmin()) settingsPage(el);
    else {page="dashboard";await dashboardPage(el);}
  }catch(err){el.innerHTML=`<div class="error">לא ניתן לטעון את הנתונים. בדוק את החיבור והרשאות המשתמש.</div>`;}
}
async function dashboardPage(el){
  const [c,o]=await Promise.all([
    supabase.from("customers").select("id",{count:"exact",head:true}),
    supabase.from("offers").select("id",{count:"exact",head:true}).eq("active",true)
  ]);
  const [recent]=await Promise.all([supabase.from("customers").select("first_name,last_name,phone,created_at").order("created_at",{ascending:false}).limit(5)]);
  el.innerHTML=`<div class="page-head"><div><h2>שלום${currentProfile.full_name?" "+esc(currentProfile.full_name):""} 👋</h2><p>תמונת מצב של מועדון הלקוחות</p></div><span class="tag green">מערכת מחוברת</span></div>
    <div class="cards">
      <div class="stat"><div class="label">חברי מועדון</div><div class="value">${c.count??"—"}</div><div class="symbol">♙</div></div>
      <div class="stat"><div class="label">מבצעים פעילים</div><div class="value">${o.count??"—"}</div><div class="symbol">✦</div></div>
      <div class="stat"><div class="label">תפקיד</div><div class="value" style="font-size:20px">${isAdmin()?"מנהל":"עובד"}</div><div class="symbol">♧</div></div>
      <div class="stat"><div class="label">אבטחת גישה</div><div class="value" style="font-size:20px">פעילה</div><div class="symbol">⌑</div></div>
    </div>
    <section class="panel"><h3>לקוחות שהצטרפו לאחרונה</h3>
    ${recent.data?.length?`<div class="table-wrap"><table><thead><tr><th>שם</th><th>טלפון</th><th>תאריך הצטרפות</th></tr></thead><tbody>${recent.data.map(x=>`<tr><td><strong>${esc(x.first_name)} ${esc(x.last_name)}</strong></td><td dir="ltr">${esc(x.phone)}</td><td>${fmtDate(x.created_at)}</td></tr>`).join("")}</tbody></table></div>`:`<div class="empty">עדיין אין חברי מועדון במאגר.</div>`}</section>
    <div class="notice">הנתונים מוצגים ממאגר Supabase המחובר. הרשאות העובדים נאכפות גם ברמת מסד הנתונים.</div>`;
}
async function customersPage(el){
  const {data,error}=await supabase.from("customers").select("id,first_name,last_name,phone,email,birthday,marketing_consent,created_at").order("created_at",{ascending:false}).limit(500);
  if(error) throw error; customersCache=data||[];
  el.innerHTML=`<div class="page-head"><div><h2>לקוחות</h2><p>חברי מועדון COFFEE CO</p></div><button class="btn" id="addCustomer">＋ לקוח חדש</button></div>
    <section class="panel"><div class="toolbar"><input class="search" id="customerSearch" placeholder="חיפוש לפי שם, טלפון או דוא״ל"><span class="tag">${customersCache.length} לקוחות</span></div><div id="customerTable"></div></section>`;
  const draw=()=>{
    const q=document.getElementById("customerSearch").value.toLowerCase().trim();
    const rows=customersCache.filter(x=>`${x.first_name} ${x.last_name} ${x.phone} ${x.email||""}`.toLowerCase().includes(q));
    document.getElementById("customerTable").innerHTML=rows.length?`<div class="table-wrap"><table><thead><tr><th>שם מלא</th><th>טלפון</th><th>דוא״ל</th><th>יום הולדת</th><th>דיוור</th>${isAdmin()?"<th>פעולות</th>":""}</tr></thead><tbody>${rows.map(x=>`<tr><td><strong>${esc(x.first_name)} ${esc(x.last_name)}</strong></td><td dir="ltr">${esc(x.phone)}</td><td>${esc(x.email||"—")}</td><td>${fmtDate(x.birthday)}</td><td>${x.marketing_consent?'<span class="tag green">מאושר</span>':'<span class="tag">לא מאושר</span>'}</td>${isAdmin()?`<td><button class="btn ghost small" data-edit="${x.id}">עריכה</button></td>`:""}</tr>`).join("")}</tbody></table></div>`:`<div class="empty">לא נמצאו לקוחות.</div>`;
    if(isAdmin()) document.querySelectorAll("[data-edit]").forEach(b=>b.addEventListener("click",()=>customerModal(customersCache.find(x=>x.id===b.dataset.edit))));
  };
  draw();document.getElementById("customerSearch").addEventListener("input",draw);
  document.getElementById("addCustomer").addEventListener("click",()=>customerModal());
}
function customerModal(customer=null){
  const edit=!!customer;
  const wrap=document.createElement("div");wrap.className="modal-backdrop";
  wrap.innerHTML=`<div class="modal"><div class="modal-head"><h3>${edit?"עריכת לקוח":"הוספת לקוח"}</h3><button class="btn ghost small" id="closeModal">✕</button></div>
  <form id="customerForm"><div class="form-grid">
    <div class="field"><label>שם פרטי *</label><input name="first_name" required value="${esc(customer?.first_name||"")}"></div>
    <div class="field"><label>שם משפחה *</label><input name="last_name" required value="${esc(customer?.last_name||"")}"></div>
    <div class="field"><label>טלפון *</label><input name="phone" required inputmode="tel" dir="ltr" value="${esc(customer?.phone||"")}"></div>
    <div class="field"><label>דוא״ל</label><input name="email" type="email" dir="ltr" value="${esc(customer?.email||"")}"></div>
    <div class="field"><label>תאריך יום הולדת</label><input name="birthday" type="date" value="${customer?.birthday||""}"></div>
    <div class="field"><label>הסכמה לדיוור שיווקי</label><select name="marketing_consent"><option value="false" ${!customer?.marketing_consent?"selected":""}>לא מאושר</option><option value="true" ${customer?.marketing_consent?"selected":""}>מאושר</option></select></div>
  </div><div class="form-actions"><button class="btn" type="submit">שמירה</button><button class="btn ghost" type="button" id="cancelModal">ביטול</button></div></form></div>`;
  document.body.appendChild(wrap);
  const close=()=>wrap.remove();wrap.querySelector("#closeModal").onclick=close;wrap.querySelector("#cancelModal").onclick=close;
  wrap.querySelector("form").onsubmit=async e=>{
    e.preventDefault();const f=new FormData(e.target);
    const payload={first_name:f.get("first_name").trim(),last_name:f.get("last_name").trim(),phone:f.get("phone").trim(),email:f.get("email").trim()||null,birthday:f.get("birthday")||null,marketing_consent:f.get("marketing_consent")==="true"};
    const result=edit?await supabase.from("customers").update(payload).eq("id",customer.id):await supabase.from("customers").insert(payload);
    if(result.error){toast("לא ניתן לשמור. בדוק אם מספר הטלפון כבר קיים.");return;}
    close();toast("פרטי הלקוח נשמרו");renderPage();
  };
}
async function offersPage(el){
  const query=supabase.from("offers").select("id,title,description,discount_type,discount_value,starts_at,ends_at,active,created_at").order("created_at",{ascending:false});
  const {data,error}=await query;if(error)throw error;offersCache=data||[];
  el.innerHTML=`<div class="page-head"><div><h2>מבצעים והטבות</h2><p>ניהול ההטבות לחברי המועדון</p></div>${isAdmin()?'<button class="btn" id="addOffer">＋ מבצע חדש</button>':""}</div>
  <section class="panel"><div id="offerList"></div></section>`;
  document.getElementById("offerList").innerHTML=offersCache.length?offersCache.map(x=>`<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:13px 0;border-bottom:1px solid var(--line)"><div><strong>${esc(x.title)}</strong><div class="small-note">${esc(x.description||"")}</div><div class="small-note">${x.discount_value?esc(x.discount_value)+" "+esc(x.discount_type||""):""} · ${fmtDate(x.starts_at)} – ${fmtDate(x.ends_at)}</div></div><div style="display:flex;align-items:center;gap:7px"><span class="tag ${x.active?"green":"red"}">${x.active?"פעיל":"לא פעיל"}</span>${isAdmin()?`<button class="btn ghost small" data-toggle="${x.id}" data-active="${x.active}">${x.active?"השבתה":"הפעלה"}</button><button class="btn ghost small" data-edit-offer="${x.id}">עריכה</button>`:""}</div></div>`).join(""):`<div class="empty">אין מבצעים להצגה כרגע.</div>`;
  if(isAdmin()){
    document.getElementById("addOffer").onclick=()=>offerModal();
    document.querySelectorAll("[data-toggle]").forEach(b=>b.onclick=async()=>{const {error}=await supabase.from("offers").update({active:b.dataset.active!=="true"}).eq("id",b.dataset.toggle);if(error){toast("לא ניתן לעדכן את המבצע");return;}toast("סטטוס המבצע עודכן");renderPage();});
    document.querySelectorAll("[data-edit-offer]").forEach(b=>b.onclick=()=>offerModal(offersCache.find(x=>x.id===b.dataset.editOffer)));
  }
}
function offerModal(offer=null){
  const wrap=document.createElement("div");wrap.className="modal-backdrop";
  wrap.innerHTML=`<div class="modal"><div class="modal-head"><h3>${offer?"עריכת מבצע":"מבצע חדש"}</h3><button class="btn ghost small" id="closeModal">✕</button></div>
  <form id="offerForm"><div class="field"><label>שם המבצע *</label><input name="title" required value="${esc(offer?.title||"")}"></div>
  <div class="field"><label>תיאור</label><textarea name="description" rows="2">${esc(offer?.description||"")}</textarea></div>
  <div class="form-grid"><div class="field"><label>סוג הטבה</label><select name="discount_type"><option value="₪">סכום בש״ח</option><option value="%">אחוזים</option><option value="מתנה">מתנה</option><option value="אחר">אחר</option></select></div>
  <div class="field"><label>ערך ההטבה</label><input name="discount_value" value="${esc(offer?.discount_value||"")}"></div>
  <div class="field"><label>תאריך התחלה</label><input name="starts_at" type="date" value="${offer?.starts_at?.slice(0,10)||""}"></div>
  <div class="field"><label>תאריך סיום</label><input name="ends_at" type="date" value="${offer?.ends_at?.slice(0,10)||""}"></div></div>
  <div class="field"><label><input name="active" type="checkbox" style="width:auto;min-height:0" ${offer?.active!==false?"checked":""}> מבצע פעיל</label></div>
  <div class="form-actions"><button class="btn" type="submit">שמירה</button><button class="btn ghost" type="button" id="cancelModal">ביטול</button></div></form></div>`;
  document.body.appendChild(wrap);const close=()=>wrap.remove();wrap.querySelector("#closeModal").onclick=close;wrap.querySelector("#cancelModal").onclick=close;
  wrap.querySelector("form").onsubmit=async e=>{
    e.preventDefault();const f=new FormData(e.target);
    const payload={title:f.get("title").trim(),description:f.get("description").trim()||null,discount_type:f.get("discount_type"),discount_value:f.get("discount_value").trim()||null,starts_at:f.get("starts_at")||null,ends_at:f.get("ends_at")||null,active:f.get("active")==="on"};
    const result=offer?await supabase.from("offers").update(payload).eq("id",offer.id):await supabase.from("offers").insert(payload);
    if(result.error){toast("לא ניתן לשמור את המבצע");return;}close();toast("המבצע נשמר");renderPage();
  };
}
async function teamPage(el){
  const {data,error}=await supabase.from("profiles").select("id,full_name,role,created_at").order("created_at",{ascending:false});
  if(error)throw error;profilesCache=data||[];
  el.innerHTML=`<div class="page-head"><div><h2>ניהול עובדים</h2><p>תפקידים והרשאות גישה</p></div></div>
  <section class="panel"><h3>משתמשים במערכת</h3><div class="table-wrap"><table><thead><tr><th>שם</th><th>תפקיד</th><th>מזהה משתמש</th><th>פעולה</th></tr></thead><tbody>${profilesCache.map(x=>`<tr><td><strong>${esc(x.full_name||"משתמש")}</strong></td><td><span class="tag ${x.role==="admin"?"green":""}">${x.role==="admin"?"מנהל ראשי":"עובד"}</span></td><td dir="ltr">${esc(x.id.slice(0,8))}…</td><td>${x.id!==currentUser.id?`<button class="btn ghost small" data-role="${x.id}" data-current="${x.role}">${x.role==="admin"?"הפוך לעובד":"הפוך למנהל"}</button>`:"המשתמש שלך"}</td></tr>`).join("")}</tbody></table></div>
  <p class="small-note">יצירת משתמש חדש נעשית דרך Supabase Authentication → Add user. משתמש חדש מקבל תפקיד עובד כברירת מחדל. לאחר מכן ניתן לנהל את תפקידו כאן.</p></section>`;
  document.querySelectorAll("[data-role]").forEach(b=>b.onclick=async()=>{if(!confirm("לשנות את תפקיד המשתמש?"))return;const role=b.dataset.current==="admin"?"staff":"admin";const {error}=await supabase.from("profiles").update({role}).eq("id",b.dataset.role);if(error){toast("לא ניתן לשנות הרשאה");return;}toast("ההרשאה עודכנה");renderPage();});
}
function settingsPage(el){
  el.innerHTML=`<div class="page-head"><div><h2>הגדרות</h2><p>חשבון ואבטחת מערכת</p></div></div>
  <section class="panel"><h3>חשבון מנהל</h3><p>מחובר כ־<b dir="ltr">${esc(currentUser.email||"")}</b></p><div class="field"><label>שליחת קישור לאיפוס סיסמה</label><input id="resetEmail" type="email" dir="ltr" value="${esc(currentUser.email||"")}"></div><button class="btn" id="resetPassword">שליחת קישור איפוס</button></section>
  <section class="panel"><h3>אבטחת מידע</h3><div class="notice">אין לשתף משתמשים וסיסמאות. לכל עובד יש ליצור חשבון אישי. אין להכניס מפתח service_role לקוד האתר. במקרה של עזיבת עובד, יש להשבית את המשתמש דרך Supabase Authentication.</div></section>`;
  document.getElementById("resetPassword").onclick=async()=>{const email=document.getElementById("resetEmail").value.trim();const {error}=await supabase.auth.resetPasswordForEmail(email);toast(error?"לא ניתן לשלוח קישור כרגע":"אם הכתובת קיימת, נשלח אליה קישור לאיפוס סיסמה");};
}

if(!configured) showSetup();
else {
  supabase=createClient(cfg.supabaseUrl,cfg.supabaseAnonKey);
  supabase.auth.onAuthStateChange(()=>{});
  loadSession();
}
