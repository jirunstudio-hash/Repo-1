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
    db.payments=Array.isArray(db.payments)?db.payments:[];
    db.settings=db.settings||{};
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
        payments:db.payments.map(({id,deviceId,device,amount,status,createdAt,expiresAt})=>({id,deviceId:deviceId||'',device:device||{},amount,status,createdAt,expiresAt})),
        settings:{qrisImage:db.settings.qrisImage||'',whatsappAdmin:db.settings.whatsappAdmin||'628xxxxxxxxxx'},
        members:db.members.map(({id,username,plainPassword,roomId,active,createdAt,expiresAt,vip})=>({
          id,
          username,
          plainPassword:plainPassword||'',
          roomId,
          active,
          vip:!!vip,
          expiresAt:expiresAt||null,
          createdAt,
          tiktok:roomsStatus[roomId]||null
        }))
      });
    }

    if(req.method!=='POST')return res.status(405).json({error:'Method tidak diizinkan'});
    const {action,id,username,password}=req.body||{};
    if(action==='save_qris'){
      const image=String(req.body.image||'');
      if(image && (!image.startsWith('data:image/jpeg;') || image.length>180_000))return res.status(400).json({error:'Data QRIS tidak valid atau terlalu besar. Pilih ulang gambar agar diproses otomatis.'});
      db.settings.qrisImage=image; await writeDb(db); return res.status(200).json({ok:true});
    }
    if(action==='set_whatsapp'){
      const wa=String(req.body.whatsapp||'').replace(/[^0-9]/g,'');
      if(!/^62[0-9]{8,15}$/.test(wa))return res.status(400).json({error:'Gunakan format 62xxxxxxxxxx.'});
      db.settings.whatsappAdmin=wa; await writeDb(db); return res.status(200).json({ok:true});
    }
    if(action==='approve_payment'){
      const pay=db.payments.find(x=>x.id===id);
      if(!pay)return res.status(404).json({error:'Pembayaran tidak ditemukan'});
      if(pay.status!=='pending')return res.status(409).json({error:'Permintaan ini sudah diproses'});
      if(!pay.deviceId)return res.status(400).json({error:'Data perangkat tidak ditemukan pada permintaan ini.'});
      const existing=db.members.find(m=>m.deviceId===pay.deviceId&&!m.vip);
      const expiresAt=new Date(Date.now()+24*60*60*1000).toISOString();
      const member=existing||{id:crypto.randomUUID(),username:'Perangkat '+String(pay.deviceId).slice(-6).toUpperCase(),plainPassword:'',roomId:pay.roomId||makeRoomId('device'),deviceId:pay.deviceId,device:pay.device||{},active:true,vip:false,createdAt:new Date().toISOString()};
      member.active=true; member.expiresAt=expiresAt; member.device=pay.device||member.device||{};
      if(!existing)db.members.push(member);
      pay.status='approved'; pay.expiresAt=expiresAt; pay.approvedAt=new Date().toISOString();
      await writeDb(db); return res.status(200).json({ok:true,expiresAt});
    }
    if(action==='reject_payment'){
      const pay=db.payments.find(x=>x.id===id);
      if(!pay)return res.status(404).json({error:'Pembayaran tidak ditemukan'});
      pay.status='rejected'; pay.rejectedAt=new Date().toISOString(); await writeDb(db); return res.status(200).json({ok:true});
    }
    if(action==='add_vip'){
      const u=String(username||'').trim();
      if(!/^[a-zA-Z0-9._-]{3,30}$/.test(u)||String(password||'').length<8)return res.status(400).json({error:'Username/password tidak valid (password minimal 8 karakter).'});
      if(db.members.some(m=>m.username.toLowerCase()===u.toLowerCase()))return res.status(409).json({error:'Username sudah digunakan'});
      const h=hashPassword(password), roomId=makeRoomId(u);
      const m={id:crypto.randomUUID(),username:u,plainPassword:String(password),roomId,active:true,vip:true,createdAt:new Date().toISOString(),salt:h.salt,passwordHash:h.hash};
      db.members.push(m); await writeDb(db); return res.status(200).json({ok:true,member:{id:m.id,username:m.username,roomId}});
    }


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
