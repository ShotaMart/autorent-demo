const identityCache=new Map();
async function verifiedIdentity(request){
 const authorization=request.headers.get('authorization')||'';if(!authorization.startsWith('Bearer '))return null;
 const cached=identityCache.get(authorization);if(cached&&cached.until>Date.now())return cached.user;
 try{const r=await fetch(AUTH_CONFIG.url+'/auth/v1/user',{headers:{apikey:AUTH_CONFIG.key,Authorization:authorization},signal:AbortSignal.timeout(8000)});if(!r.ok)return null;const u=await r.json();if(!u.id||!(u.app_metadata?.providers||[]).includes('google'))return null;const safe={id:u.id,name:String(u.user_metadata?.full_name||u.user_metadata?.name||'Google მომხმარებელი').slice(0,80),email:u.email||''};if(identityCache.size>500)identityCache.clear();identityCache.set(authorization,{until:Date.now()+20000,user:safe});return safe}catch{return null}
}
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),v=>v.toString(16).padStart(2,'0')).join('');
async function api(request,env){
 const u=new URL(request.url),path=u.pathname,db=env.DB,admin=request.headers.get('x-demo-admin')==='uta',now=Date.now();
 const identity=await verifiedIdentity(request);if(request.headers.has('authorization')&&!identity)return json({error:'შესვლის სესია დასრულდა. ხელახლა შედით Google-ით.'},401);
 if(path==='/api/auth/me')return identity?json({user:identity}):json({error:'შესვლა საჭიროა.'},401);
 if(!db)return json({error:'ჩათის საცავი დროებით მიუწვდომელია.'},503);
 const origin=request.headers.get('origin');if(origin&&origin!==u.origin)return json({error:'Origin rejected'},403);
 let data={};if(request.method==='POST'){if(Number(request.headers.get('content-length'))>10000)return json({error:'შეტყობინება ზედმეტად დიდია.'},413);try{const text=await request.text();if(text.length>10000)return json({error:'შეტყობინება ზედმეტად დიდია.'},413);data=JSON.parse(text)}catch{return json({error:'არასწორი მოთხოვნა.'},400)}}
 if(path==='/api/chat/session'&&request.method==='POST'){
  if(identity){
   const id=crypto.randomUUID(),name='Google მომხმარებელი #'+identity.id.slice(0,6);
   await db.prepare('INSERT OR IGNORE INTO chat_conversations(id,token_hash,name,created_at,updated_at,auth_user_id) VALUES(?,?,?,?,?,?)').bind(id,'account-owned',name,now,now,identity.id).run();
   const owned=await db.prepare('SELECT id,name FROM chat_conversations WHERE auth_user_id=?').bind(identity.id).first();return json({id:owned.id,name:owned.name,authenticated:true});
  }
  const id=crypto.randomUUID(),token=crypto.randomUUID()+crypto.randomUUID(),name=String(data.name||'სტუმარი').trim().slice(0,40)||'სტუმარი';
  await db.prepare('INSERT INTO chat_conversations(id,token_hash,name,created_at,updated_at) VALUES(?,?,?,?,?)').bind(id,await hash(token),name,now,now).run();return json({id,token,name});
 }
 if(path==='/api/chat/presence'){
  if(request.method==='POST'){if(!admin)return json({error:'ადმინისტრატორის დემო რეჟიმი საჭიროა.'},403);await db.prepare('INSERT INTO chat_presence(id,last_seen) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET last_seen=excluded.last_seen').bind('uta',now).run()}
  const p=await db.prepare('SELECT last_seen FROM chat_presence WHERE id=?').bind('uta').first();return json({online:!!p&&now-p.last_seen<45000});
 }
 if(path==='/api/chat/inbox'&&request.method==='GET'){
  if(!admin)return json({error:'ადმინისტრატორის დემო რეჟიმი საჭიროა.'},403);
  const rows=await db.prepare("SELECT c.id,c.name,c.updated_at,(SELECT body FROM chat_messages WHERE conversation_id=c.id ORDER BY id DESC LIMIT 1) AS preview,(SELECT COUNT(*) FROM chat_messages WHERE conversation_id=c.id AND sender='user' AND id>c.last_admin_read) AS unread FROM chat_conversations c WHERE EXISTS(SELECT 1 FROM chat_messages WHERE conversation_id=c.id) ORDER BY c.updated_at DESC LIMIT 200").all();return json({conversations:rows.results});
 }
 const match=path.match(/^\/api\/chat\/([a-z0-9-]{36})\/(messages|read)$/);if(!match)return json({error:'Not found'},404);
 const id=match[1],action=match[2],conv=await db.prepare('SELECT * FROM chat_conversations WHERE id=?').bind(id).first();
 if(!conv||(!admin&&(conv.auth_user_id?identity?.id!==conv.auth_user_id:conv.token_hash!==await hash(request.headers.get('x-chat-token')||''))))return json({error:'მიმოწერა მიუწვდომელია.'},403);
 if(action==='read'&&request.method==='POST'){
  if(!admin)return json({error:'Forbidden'},403);const last=Number(data.lastId)||0;await db.prepare('UPDATE chat_conversations SET last_admin_read=MAX(last_admin_read,?) WHERE id=?').bind(last,id).run();return json({ok:true});
 }
 if(action==='messages'&&request.method==='GET'){
  const after=Math.max(0,Number(u.searchParams.get('after'))||0),rows=await db.prepare('SELECT id,sender,body,created_at FROM chat_messages WHERE conversation_id=? AND id>? ORDER BY id LIMIT 500').bind(id,after).all();return json({name:conv.name,messages:rows.results});
 }
 if(action==='messages'&&request.method==='POST'){
  const body=String(data.body||'').trim(),client=String(data.clientId||'');if(!body||body.length>2000||!/^[a-z0-9-]{36}$/.test(client))return json({error:'შეიყვანეთ 1–2000 სიმბოლო.'},400);
  const count=await db.prepare('SELECT COUNT(*) AS n FROM chat_messages WHERE conversation_id=? AND created_at>?').bind(id,now-60000).first();if(count.n>=30)return json({error:'ცოტა ხნით შეისვენეთ და სცადეთ ხელახლა.'},429);
  await db.batch([db.prepare('INSERT OR IGNORE INTO chat_messages(conversation_id,sender,body,created_at,client_id) VALUES(?,?,?,?,?)').bind(id,admin?'admin':'user',body,now,client),db.prepare('UPDATE chat_conversations SET updated_at=? WHERE id=?').bind(now,id)]);return json({ok:true});
 }
 return json({error:'Method not allowed'},405);
}
export default {async fetch(request,env){try{const p=new URL(request.url).pathname;if(p.startsWith('/api/'))return await api(request,env);const asset=ASSETS[p==='/'?'/index.html':p];if(!asset)return new Response('Not found',{status:404});return new Response(Uint8Array.from(atob(asset.data),c=>c.charCodeAt(0)),{headers:{'Content-Type':asset.type,'Cache-Control':p.includes('/assets/')?'public, max-age=3600':'no-cache','X-Content-Type-Options':'nosniff'}})}catch{return json({error:'კავშირი ვერ შესრულდა. ხელახლა სცადეთ.'},500)}}};
