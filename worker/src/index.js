const encoder = new TextEncoder();
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const fromB64url = (s) => Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")), c => c.charCodeAt(0));
const uuid = () => crypto.randomUUID();
async function sha256(value) { return b64url(await crypto.subtle.digest("SHA-256", encoder.encode(value))); }
async function passwordHash(password, salt) { const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]); return b64url(await crypto.subtle.deriveBits({ name:"PBKDF2", salt:encoder.encode(salt), iterations:310000, hash:"SHA-256" }, key, 256)); }
async function signToken(payload, secret) { const head=b64url(encoder.encode(JSON.stringify({alg:"HS256",typ:"JWT"}))); const body=b64url(encoder.encode(JSON.stringify(payload))); const key=await crypto.subtle.importKey("raw",encoder.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]); const sig=await crypto.subtle.sign("HMAC",key,encoder.encode(head+"."+body)); return head+"."+body+"."+b64url(sig); }
async function verifyToken(token, secret) { try { const [h,p,s]=token.split("."); const key=await crypto.subtle.importKey("raw",encoder.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["verify"]); const ok=await crypto.subtle.verify("HMAC",key,fromB64url(s),encoder.encode(h+"."+p)); const data=JSON.parse(new TextDecoder().decode(fromB64url(p))); return ok && data.exp>Date.now()/1000 ? data : null; } catch { return null; } }
function cors(request, env) { const origin=request.headers.get("Origin")||""; const allowed=(env.ALLOWED_ORIGIN||"").split(",").map(x=>x.trim()).filter(Boolean); const ok=allowed.includes(origin); return { "access-control-allow-origin":ok?origin:"null", "access-control-allow-methods":"GET,POST,OPTIONS", "access-control-allow-headers":"Content-Type,Authorization", "vary":"Origin" }; }
async function audit(env, event, severity="info", actor=null, details=null) { try { await env.DB.prepare("INSERT INTO audit_logs (id,actor_user_id,event_type,severity,details_json) VALUES (?,?,?,?,?)").bind(uuid(),actor,event,severity,details?JSON.stringify(details):null).run(); } catch {} }
async function authenticate(request, env) { const value=request.headers.get("Authorization")||""; if(!value.startsWith("Bearer ")) return null; return verifyToken(value.slice(7),env.JWT_SECRET); }
async function body(request) { try { return await request.json(); } catch { return null; } }
export default {
 async fetch(request, env) {
  const headers=cors(request,env); if(request.method==="OPTIONS") return new Response(null,{status:204,headers});
  const url=new URL(request.url); const path=url.pathname.replace(/\/+$/,"")||"/";
  try {
   if(path==="/"||path==="/api/health") return json({ok:true,service:"Baharan Academy API",status:"online",version:"0.1.0"},200,headers);
   if(!env.DB) return json({ok:false,error:"Database binding DB is not configured"},503,headers);
   if(path==="/api/bootstrap/status"&&request.method==="GET") { const row=await env.DB.prepare("SELECT COUNT(*) AS count FROM users WHERE role IN ('owner','admin')").first(); return json({ok:true,initialized:Number(row?.count||0)>0},200,headers); }
   if(path==="/api/bootstrap"&&request.method==="POST") {
    if(!env.BOOTSTRAP_SECRET||!env.JWT_SECRET) return json({ok:false,error:"Server setup is incomplete"},503,headers);
    const data=await body(request); if(!data||data.bootstrapSecret!==env.BOOTSTRAP_SECRET) return json({ok:false,error:"Invalid setup credentials"},403,headers);
    const count=await env.DB.prepare("SELECT COUNT(*) AS count FROM users WHERE role IN ('owner','admin')").first(); if(Number(count?.count||0)>0) return json({ok:false,error:"Initial setup is already complete"},409,headers);
    const email=String(data.email||"").trim().toLowerCase(), name=String(data.name||"").trim(), password=String(data.password||"");
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||name.length<2||password.length<12) return json({ok:false,error:"Enter a valid email, name, and password of at least 12 characters"},400,headers);
    const salt=b64url(crypto.getRandomValues(new Uint8Array(16))); const hash=await passwordHash(password,salt); const id=uuid();
    await env.DB.prepare("INSERT INTO users (id,email,display_name,password_hash,password_salt,role) VALUES (?,?,?,?,?,'owner')").bind(id,email,name,hash,salt).run();
    await audit(env,"owner.bootstrap","high",id); return json({ok:true,message:"Initial owner created. Remove the BOOTSTRAP_SECRET after setup."},201,headers);
   }
   if(path==="/api/auth/login"&&request.method==="POST") {
    const data=await body(request); const email=String(data?.email||"").trim().toLowerCase(), password=String(data?.password||""); if(!email||!password) return json({ok:false,error:"Email and password are required"},400,headers);
    const emailHash=await sha256(email); const recent=await env.DB.prepare("SELECT COUNT(*) AS n FROM login_attempts WHERE email_hash=? AND created_at>=datetime('now','-15 minutes')").bind(emailHash).first(); if(Number(recent?.n||0)>=8) return json({ok:false,error:"Too many attempts. Try again later."},429,headers);
    const user=await env.DB.prepare("SELECT id,email,display_name,password_hash,password_salt,role,status FROM users WHERE email=?").bind(email).first();
    const candidate=user?await passwordHash(password,user.password_salt):await passwordHash(password,"constant-dummy-salt");
    const success=!!user&&user.status==="active"&&candidate===user.password_hash;
    await env.DB.prepare("INSERT INTO login_attempts (id,email_hash,succeeded) VALUES (?,?,?)").bind(uuid(),emailHash,success?1:0).run();
    if(!success){await audit(env,"auth.login_failed","warning",null,{emailHash});return json({ok:false,error:"Invalid email or password"},401,headers);}
    await env.DB.prepare("UPDATE users SET last_login_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(user.id).run(); await audit(env,"auth.login_success","info",user.id);
    const token=await signToken({sub:user.id,role:user.role,exp:Math.floor(Date.now()/1000)+60*60*8},env.JWT_SECRET); return json({ok:true,token,user:{id:user.id,email:user.email,name:user.display_name,role:user.role}},200,headers);
   }
   if(path==="/api/me"&&request.method==="GET") { const claims=await authenticate(request,env); if(!claims)return json({ok:false,error:"Unauthorized"},401,headers); const user=await env.DB.prepare("SELECT id,email,display_name,role,status FROM users WHERE id=?").bind(claims.sub).first(); if(!user||user.status!=="active")return json({ok:false,error:"Unauthorized"},401,headers); return json({ok:true,user},200,headers); }
   return json({ok:false,error:"Not found"},404,headers);
  } catch(error) { await audit(env,"system.unhandled_error","critical",null,{message:String(error?.message||"unknown").slice(0,240)}); return json({ok:false,error:"Internal server error"},500,headers); }
 }
};