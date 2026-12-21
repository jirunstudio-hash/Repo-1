const crypto=require('crypto');
const {readDb,writeDb}=require('../lib/db');
const {hashPassword,session}=require('../lib/auth');
const PRICE=50000, HOURS=24;
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','no-store');
 try{
  const db=await readDb(); db.payments=Array.isArray(db.payments)?db.payments:[];
  if(req.method==='GET'){
   const action=new URL(req.url,'http://localhost').searchParams.get('action');
   if(action==='status'){
    const username=new URL(req.url,'http://localhost').searchParams.get('username')||'';
    const p=db.payments.filter(x=>x.username.toLowerCase()===username.toLowerCase()).sort((a,b)=>b.createdAt.localeCompare(a.createdAt))[0];
    return res.status(200).json({status:p?.status||'none',expiresAt:p?.expiresAt||null});
   }
   return res.status(200).json({price:PRICE,qrisImage:db.settings?.qrisImage||'',whatsapp:db.settings?.whatsappAdmin||'628xxxxxxxxxx'});
  }
  if(req.method!=='POST')return res.status(405).json({error:'Method tidak diizinkan'});
  const {action}=req.body||{};
  if(action==='request'){
   const {username,password}=req.body||{};
   const u=String(username||'').trim();
   if(!/^[a-zA-Z0-9._-]{3,30}$/.test(u)||String(password||'').length<8)return res.status(400).json({error:'Username minimal 3 karakter dan password minimal 8 karakter.'});
   if((db.members||[]).some(m=>m.username.toLowerCase()===u.toLowerCase())||db.payments.some(p=>p.username.toLowerCase()===u.toLowerCase()&&p.status==='pending'))return res.status(409).json({error:'Username sudah terdaftar atau masih menunggu persetujuan.'});
   const h=hashPassword(String(password));
   const p={id:crypto.randomUUID(),username:u,salt:h.salt,passwordHash:h.hash,roomId:u.toLowerCase().replace(/[^a-z0-9]/g,'').slice(0,12)+'_'+crypto.randomBytes(4).toString('hex'),amount:PRICE,status:'pending',createdAt:new Date().toISOString()};
   db.payments.push(p); await writeDb(db);
   return res.status(200).json({ok:true,message:'Permintaan pembayaran dikirim. Silakan scan QRIS dan tunggu ACC admin.'});
  }
  if(action==='status'){
   const username=String(req.body.username||'');
   const p=db.payments.filter(x=>x.username.toLowerCase()===username.toLowerCase()).sort((a,b)=>b.createdAt.localeCompare(a.createdAt))[0];
   return res.status(200).json({status:p?.status||'none',expiresAt:p?.expiresAt||null});
  }
  return res.status(400).json({error:'Aksi tidak dikenal'});
 }catch(e){return res.status(500).json({error:e.message})}
};
