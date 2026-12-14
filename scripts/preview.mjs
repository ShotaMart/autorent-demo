import {createServer} from'node:http';import{DatabaseSync}from'node:sqlite';import{readFileSync,readdirSync,mkdirSync}from'node:fs';import{pathToFileURL}from'node:url';
const worker=(await import(pathToFileURL(process.cwd()+'/dist/server/index.js'))).default;
mkdirSync('.local',{recursive:true});const sql=new DatabaseSync('.local/chat.sqlite');sql.exec('CREATE TABLE IF NOT EXISTS _local_migrations (name TEXT PRIMARY KEY)');
for(const name of readdirSync('drizzle').filter(x=>x.endsWith('.sql')).sort()){
 if(sql.prepare('SELECT name FROM _local_migrations WHERE name=?').get(name))continue;
 for(const statement of readFileSync('drizzle/'+name,'utf8').replace(/^\uFEFF/,'').split('--> statement-breakpoint')){try{sql.exec(statement)}catch(e){if(!(name==='0000_chat.sql'&&e.message.includes('already exists')))throw e}}
 sql.prepare('INSERT INTO _local_migrations(name) VALUES(?)').run(name);
}

class Query{constructor(s,v=[]){this.s=s;this.v=v}bind(...v){return new Query(this.s,v)}async first(){return sql.prepare(this.s).get(...this.v)||null}async all(){return{results:sql.prepare(this.s).all(...this.v)}}async run(){return sql.prepare(this.s).run(...this.v)}}
const DB={prepare:s=>new Query(s),async batch(qs){sql.exec('BEGIN');try{const res=[];for(const q of qs)res.push(await q.run());sql.exec('COMMIT');return res}catch(e){sql.exec('ROLLBACK');throw e}}};
createServer(async(req,res)=>{try{const parts=[];for await(const chunk of req)parts.push(chunk);const init={method:req.method,headers:req.headers};if(!['GET','HEAD'].includes(req.method))init.body=Buffer.concat(parts);const r=await worker.fetch(new Request('http://127.0.0.1:8877'+req.url,init),{DB});res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()))}catch(e){console.error(e.message);res.writeHead(500);res.end('error')}}).listen(8877,'127.0.0.1',()=>console.log('Local preview http://127.0.0.1:8877'));
