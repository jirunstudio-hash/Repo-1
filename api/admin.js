const crypto=require('crypto');
const {readDb,writeDb}=require('../lib/db');
const {session,hashPassword}=require('../lib/auth');

const BACKEND_URL=String(process.env.BACKEND_URL||'https://jirun-backend-production.up.railway.app').replace(/\/+$/,'');

function makeRoomId(username){
  const slug=String(username||'user').toLowerCase().replace(/[^a-z0-9]/g,'').slice(0,12)||'user';
  return `${slug}_${crypto.randomBytes(4).toString('hex')}`;
}

function makeUniqueRoomId(members,username){
  let roomId=makeRoomId(username);
  while(members.some(m=>m&&m.roomId===roomId)){
    roomId=makeRoomId(username);
  }
  return roomId;
}

function makeId(){
  return typeof crypto.randomUUID==='function'?crypto.randomUUID():crypto.randomBytes(16).toString('hex');
}

function parseBody(req){
  if(!req.body)return {};
  if(typeof req.body==='object')return req.body;
  if(typeof req.body==='string'){
    try{return JSON.parse(req.body||'{}');}catch{return {};}
  }
  return {};
}

function ensureMemberDefaults(m){
  if(!m||typeof m!=='object')return false;
  let changed=false;
  if(!m.id){m.id=makeId();changed=true;}
  if(!m.roomId){m.roomId=makeRoomId(m.username);changed=true;}
  if(typeof m.active!=='boolean'){m.active=true;changed=true;}
  if(typeof m.autoJoinEnabled!=='boolean'){m.autoJoinEnabled=true;changed=true;}
  if(typeof m.manualJoinEnabled!=='boolean'){m.manualJoinEnabled=true;changed=true;}
  return changed;
}

function publicMember(m){
  return {
    id:m.id,
    username:String(m.username||''),
    active:m.active!==false,
    createdAt:m.createdAt||'',
    roomId:String(m.roomId||''),
    autoJoinEnabled:m.autoJoinEnabled!==false,
    manualJoinEnabled:m.manualJoinEnabled!==false
  };
}

async function pushRoomAction(roomId,payload){
  if(!roomId||!BACKEND_URL)return;
  const ctrl=new AbortController();
  const timer=setTimeout(()=>ctrl.abort(),3500);
  try{
    await fetch(`${BACKEND_URL}/api/studio-action?room=${encodeURIComponent(roomId)}`,{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({type:'STUDIO_ACTION',room:roomId,...payload}),
      signal:ctrl.signal
    });
  }catch(e){}finally{
    clearTimeout(timer);
  }
}

module.exports=async(req,res)=>{
  const s=session(req);
  if(!s||s.role!=='admin')return res.status(401).json({error:'Silakan login sebagai admin'});
  try{
    const db=(await readDb())||{};
    db.members=Array.isArray(db.members)?db.members.filter(x=>x&&typeof x==='object'):[];
    let changed=false;
    db.members.forEach(m=>{if(ensureMemberDefaults(m))changed=true;});
    if(changed)await writeDb(db);

    if(req.method==='GET'){
      return res.status(200).json({members:db.members.map(publicMember)});
    }

    if(req.method!=='POST')return res.status(405).json({error:'Method tidak diizinkan'});

    const body=parseBody(req);
    const {action,id,username,password,autoJoinEnabled,manualJoinEnabled,active}=body;

    if(action==='add'){
      const u=String(username||'').trim();
      const pw=String(password??'');
      if(!/^[a-zA-Z0-9._-]{3,30}$/.test(u)){
        return res.status(400).json({error:'Username 3–30 karakter, gunakan huruf/angka/._- tanpa spasi'});
      }
      if(pw.length<8){
        return res.status(400).json({error:'Password minimal 8 karakter'});
      }
      if(db.members.some(m=>String(m.username||'').toLowerCase()===u.toLowerCase())){
        return res.status(409).json({error:'Username sudah digunakan'});
      }
      const h=hashPassword(pw);
      const roomId=makeUniqueRoomId(db.members,u);
      const newMember={
        id:makeId(),
        username:u,
        roomId,
        active:true,
        autoJoinEnabled:true,
        manualJoinEnabled:true,
        createdAt:new Date().toISOString(),
        salt:h.salt,
        passwordHash:h.hash
      };
      db.members.push(newMember);
      await writeDb(db);
      return res.status(200).json({ok:true,roomId,member:publicMember(newMember)});
    }

    const m=db.members.find(x=>x.id===id);
    if(!m)return res.status(404).json({error:'Member tidak ditemukan'});
    ensureMemberDefaults(m);
    const oldRoomId=m.roomId;

    if(action==='toggle'){
      m.active=m.active===false?true:false;
      await writeDb(db);
      if(!m.active){
        await pushRoomAction(oldRoomId,{action:'FORCE_LOGOUT',reason:'Akun Anda dinonaktifkan oleh Admin'});
      }else{
        await pushRoomAction(m.roomId,{
          action:'SYNC_PERMISSIONS',
          permissions:{active:true,autoJoinEnabled:m.autoJoinEnabled!==false,manualJoinEnabled:m.manualJoinEnabled!==false}
        });
      }
    }else if(action==='toggle_auto'){
      m.autoJoinEnabled=m.autoJoinEnabled===false?true:false;
      await writeDb(db);
      await pushRoomAction(m.roomId,{
        action:'SYNC_PERMISSIONS',
        permissions:{active:m.active!==false,autoJoinEnabled:m.autoJoinEnabled!==false,manualJoinEnabled:m.manualJoinEnabled!==false}
      });
    }else if(action==='toggle_manual'){
      m.manualJoinEnabled=m.manualJoinEnabled===false?true:false;
      await writeDb(db);
      await pushRoomAction(m.roomId,{
        action:'SYNC_PERMISSIONS',
        permissions:{active:m.active!==false,autoJoinEnabled:m.autoJoinEnabled!==false,manualJoinEnabled:m.manualJoinEnabled!==false}
      });
    }else if(action==='set_permissions'){
      if(typeof active==='boolean')m.active=active;
      if(typeof autoJoinEnabled==='boolean')m.autoJoinEnabled=autoJoinEnabled;
      if(typeof manualJoinEnabled==='boolean')m.manualJoinEnabled=manualJoinEnabled;
      await writeDb(db);
      if(!m.active){
        await pushRoomAction(oldRoomId,{action:'FORCE_LOGOUT',reason:'Akun Anda dinonaktifkan oleh Admin'});
      }else{
        await pushRoomAction(m.roomId,{
          action:'SYNC_PERMISSIONS',
          permissions:{active:true,autoJoinEnabled:m.autoJoinEnabled!==false,manualJoinEnabled:m.manualJoinEnabled!==false}
        });
      }
    }else if(action==='regen_room'){
      m.roomId=makeUniqueRoomId(db.members,m.username);
      await writeDb(db);
      await pushRoomAction(oldRoomId,{action:'FORCE_LOGOUT',reason:'Link overlay Anda diganti oleh Admin. Silakan login ulang.'});
    }else if(action==='delete'){
      db.members=db.members.filter(x=>x.id!==id);
      await writeDb(db);
      await pushRoomAction(oldRoomId,{action:'FORCE_LOGOUT',reason:'Akun Anda telah dihapus oleh Admin'});
      return res.status(200).json({ok:true,deleted:true});
    }else{
      return res.status(400).json({error:'Aksi tidak dikenal'});
    }

    return res.status(200).json({ok:true,member:publicMember(m)});
  }catch(e){
    return res.status(500).json({error:e?.message||'Terjadi kesalahan server'});
  }
};
