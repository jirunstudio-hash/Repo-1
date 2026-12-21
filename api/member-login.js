const crypto=require('crypto');
const {readDb,writeDb}=require('../lib/db');
const {sign,cookie,checkPassword}=require('../lib/auth');

function makeRoomId(username){
  const slug=String(username||'user').toLowerCase().replace(/[^a-z0-9]/g,'').slice(0,12)||'user';
  return `${slug}_${crypto.randomBytes(4).toString('hex')}`;
}

module.exports=async(req,res)=>{
  if(req.method!=='POST')return res.status(405).json({error:'Method tidak diizinkan'});
  try{
    const {username,password,deviceId}=req.body||{};
    const db=await readDb();
    let m=null;
    if(deviceId){
      m=(db.members||[]).find(x=>x.deviceId===String(deviceId).trim()&&!x.vip);
      if(!m||!m.active||!m.expiresAt||Date.parse(m.expiresAt)<=Date.now())return res.status(401).json({error:'Belum ada pembayaran yang disetujui untuk perangkat ini, atau akses 24 jam telah habis.'});
    }else{
      if(!username||!password)return res.status(400).json({error:'Masukkan akun VIP.'});
      m=(db.members||[]).find(x=>x.username.toLowerCase()===String(username).trim().toLowerCase());
      if(!m||!m.active||(!m.vip&&(!m.expiresAt||Date.parse(m.expiresAt)<=Date.now()))||!checkPassword(password,m.salt,m.passwordHash)){
        return res.status(401).json({error:'Akun tidak ditemukan, password salah, atau akses 24 jam telah habis.'});
      }
    }
    if(!m.roomId){
      m.roomId=makeRoomId(m.username);
      await writeDb(db);
    }
    cookie(res,sign({role:'member',id:m.id,username:m.username,roomId:m.roomId,exp:Date.now()+12*60*60*1000}));
    return res.status(200).json({ok:true,username:m.username,roomId:m.roomId});
  }catch(e){
    return res.status(500).json({error:e.message});
  }
};
