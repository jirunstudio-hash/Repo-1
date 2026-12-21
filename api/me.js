const crypto=require('crypto');
const {readDb,writeDb}=require('../lib/db');
const {session}=require('../lib/auth');

function makeRoomId(username){
  const slug=String(username||'user').toLowerCase().replace(/[^a-z0-9]/g,'').slice(0,12)||'user';
  return `${slug}_${crypto.randomBytes(4).toString('hex')}`;
}

module.exports=async(req,res)=>{
  res.setHeader('Access-Control-Allow-Origin','*');
  res.setHeader('Access-Control-Allow-Methods','GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers','Content-Type');
  res.setHeader('Cache-Control','no-store');
  if(req.method==='OPTIONS'){res.writeHead(204);return res.end()}

  let checkRoom='';
  try{
    checkRoom=new URL(req.url||'/','http://localhost').searchParams.get('checkRoom')||'';
  }catch{}

  if(checkRoom){
    const r=String(checkRoom).trim();
    if(r==='admin_studio'||r==='default'){
      return res.status(200).json({ok:true,active:true,roomId:r});
    }
    try{
      const db=await readDb();
      const m=(db.members||[]).find(x=>x.roomId===r);
      if(!m||!m.active||(!m.vip&&(!m.expiresAt||Date.parse(m.expiresAt)<=Date.now()))){
        return res.status(403).json({ok:false,active:false,kicked:true,error:'Akun dihapus atau dinonaktifkan'});
      }
      return res.status(200).json({ok:true,active:true,roomId:m.roomId,username:m.username});
    }catch(e){
      return res.status(500).json({error:e.message});
    }
  }

  const s=session(req);
  if(!s||!['member','admin'].includes(s.role)){
    return res.status(401).json({error:'Belum login',kicked:true});
  }
  if(s.role==='admin'){
    return res.status(200).json({username:s.username||'Admin',role:s.role,roomId:'admin_studio'});
  }

  try{
    const db=await readDb();
    const m=(db.members||[]).find(x=>x.id===s.id||x.username.toLowerCase()===String(s.username||'').toLowerCase());
    if(!m||!m.active||(!m.vip&&(!m.expiresAt||Date.parse(m.expiresAt)<=Date.now()))){
      return res.status(401).json({error:'Akun telah dihapus atau dinonaktifkan',kicked:true});
    }
    if(!m.roomId){
      m.roomId=makeRoomId(m.username);
      await writeDb(db);
    }
    return res.status(200).json({username:m.username,role:s.role,roomId:m.roomId,vip:!!m.vip,expiresAt:m.expiresAt||null});
  }catch(e){
    return res.status(500).json({error:e.message});
  }
};
