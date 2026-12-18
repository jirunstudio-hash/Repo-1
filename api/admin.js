const crypto=require('crypto');
const {readDb,writeDb}=require('../lib/db');
const {session,hashPassword}=require('../lib/auth');
const BACKEND_URL='https://jirun-backend-production.up.railway.app';

function makeRoomId(username){
  const slug=String(username||'user').toLowerCase().replace(/[^a-z0-9]/g,'').slice(0,12)||'user';
  return `${slug}_${crypto.randomBytes(4).toString('hex')}`;
}

async function notifyRailwayRevoke(roomId,reason){
  if(!roomId)return;
  try{
    const ctrl=new AbortController();
    const t=setTimeout(()=>ctrl.abort(),1800);
    await fetch(`${BACKEND_URL}/api/studio-action?room=${encodeURIComponent(roomId)}`,{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({type:'STUDIO_ACTION',action:'REVOKE_ROOM',room:roomId,reason}),
      signal:ctrl.signal
    });
    clearTimeout(t);
  }catch{}
}

async function fetchRailwayRoomsStatus(){
  try{
    const ctrl=new AbortController();
    const t=setTimeout(()=>ctrl.abort(),1500);
    const r=await fetch(`${BACKEND_URL}/api/rooms-status`,{signal:ctrl.signal});
    clearTimeout(t);
    if(!r.ok)return{};
    const d=await r.json();
    return d&&d.rooms?d.rooms:{};
  }catch{
    return{};
  }
}

module.exports=async(req,res)=>{
  const s=session(req);
  if(!s||s.role!=='admin')return res.status(401).json({error:'Silakan login sebagai admin'});
  res.setHeader('Cache-Control','no-store');
  try{
    const db=await readDb();
    db.members=Array.isArray(db.members)?db.members:[];
    let changed=false;
    db.members.forEach(m=>{
      if(!m.roomId){
        m.roomId=makeRoomId(m.username);
        changed=true;
      }
    });
    if(changed)await writeDb(db);

    if(req.method==='GET'){
      const roomsStatus=await fetchRailwayRoomsStatus();
      return res.status(200).json({
        members:db.members.map(({id,username,plainPassword,roomId,active,createdAt})=>({
          id,
          username,
          plainPassword:plainPassword||'',
          roomId,
          active,
          createdAt,
          tiktok:roomsStatus[roomId]||null
        }))
      });
    }

    if(req.method!=='POST')return res.status(405).json({error:'Method tidak diizinkan'});
    const {action,id,username,password}=req.body||{};

    if(action==='add'){
      const u=String(username||'').trim();
      if(!/^[a-zA-Z0-9._-]{3,30}$/.test(u))return res.status(400).json({error:'Username 3–30 karakter, gunakan huruf/angka/._-'});
      if(String(password||'').length<8)return res.status(400).json({error:'Password minimal 8 karakter'});
      if(db.members.some(m=>m.username.toLowerCase()===u.toLowerCase()))return res.status(409).json({error:'Username sudah digunakan'});
      const h=hashPassword(password);
      const roomId=makeRoomId(u);
      const member={
        id:crypto.randomUUID(),
        username:u,
        plainPassword:String(password),
        roomId,
        active:true,
        createdAt:new Date().toISOString(),
        salt:h.salt,
        passwordHash:h.hash
      };
      db.members.push(member);
      await writeDb(db);
      return res.status(200).json({
        ok:true,
        roomId,
        member:{id:member.id,username:member.username,roomId,active:true,createdAt:member.createdAt}
      });
    }

    const m=db.members.find(x=>x.id===id);
    if(!m)return res.status(404).json({error:'Member tidak ditemukan'});

    if(action==='toggle'){
      m.active=!m.active;
      await writeDb(db);
      if(!m.active)await notifyRailwayRevoke(m.roomId,'disabled');
      return res.status(200).json({ok:true});
    }

    if(action==='regen_room'){
      const oldRoom=m.roomId;
      m.roomId=makeRoomId(m.username);
      await writeDb(db);
      if(oldRoom)await notifyRailwayRevoke(oldRoom,'room_regenerated');
      return res.status(200).json({ok:true,roomId:m.roomId});
    }

    if(action==='delete'){
      const oldRoom=m.roomId;
      db.members=db.members.filter(x=>x.id!==id);
      await writeDb(db);
      if(oldRoom)await notifyRailwayRevoke(oldRoom,'deleted');
      return res.status(200).json({ok:true});
    }

    return res.status(400).json({error:'Aksi tidak dikenal'});
  }catch(e){
    return res.status(500).json({error:e.message});
  }
};
