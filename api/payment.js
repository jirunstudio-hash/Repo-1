const crypto=require('crypto');
const {readDb,writeDb}=require('../lib/db');
const PRICE=50000, HOURS=24;
function cleanDeviceId(v){return String(v||'').trim().slice(0,160)}
function makeRoomId(){return 'device_'+crypto.randomBytes(6).toString('hex')}
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','no-store');
 try{
  const db=await readDb(); db.payments=Array.isArray(db.payments)?db.payments:[]; db.members=Array.isArray(db.members)?db.members:[]; db.settings=db.settings||{};
  if(req.method==='GET'){
   const url=new URL(req.url,'http://localhost');
   const deviceId=cleanDeviceId(url.searchParams.get('deviceId'));
   const active=db.members.find(m=>m.deviceId===deviceId&&m.active&&!m.vip&&m.expiresAt&&Date.parse(m.expiresAt)>Date.now());
   const p=deviceId?db.payments.filter(x=>x.deviceId===deviceId).sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)))[0]:null;
   return res.status(200).json({ok:true,price:PRICE,qrisImage:typeof db.settings.qrisImage==='string'?db.settings.qrisImage:'',whatsapp:db.settings.whatsappAdmin||'628xxxxxxxxxx',status:active?'approved':(p?.status||'none'),expiresAt:active?.expiresAt||p?.expiresAt||null});
  }
  if(req.method!=='POST')return res.status(405).json({error:'Method tidak diizinkan'});
  const {action}=req.body||{};
  if(action==='request'){
   const deviceId=cleanDeviceId(req.body.deviceId);
   if(deviceId.length<12)return res.status(400).json({error:'Identitas perangkat tidak valid. Muat ulang halaman.'});
   const active=db.members.find(m=>m.deviceId===deviceId&&m.active&&!m.vip&&m.expiresAt&&Date.parse(m.expiresAt)>Date.now());
   if(active)return res.status(409).json({error:'Perangkat ini masih memiliki akses aktif.'});
   const pending=db.payments.find(p=>p.deviceId===deviceId&&p.status==='pending');
   if(pending)return res.status(409).json({error:'Permintaan perangkat ini masih menunggu ACC admin.'});
   const info=req.body.device&&typeof req.body.device==='object'?req.body.device:{};
   const p={id:crypto.randomUUID(),deviceId,device:{model:String(info.model||'Tidak diketahui').slice(0,100),os:String(info.os||'Tidak diketahui').slice(0,100),screen:String(info.screen||'').slice(0,40),userAgent:String(info.userAgent||'').slice(0,300)},roomId:makeRoomId(),amount:PRICE,status:'pending',createdAt:new Date().toISOString()};
   db.payments.push(p); await writeDb(db);
   return res.status(200).json({ok:true,message:'Permintaan pembayaran dikirim. Scan QRIS dan tunggu ACC admin.'});
  }
  if(action==='status'){
   const deviceId=cleanDeviceId(req.body.deviceId);
   const active=db.members.find(m=>m.deviceId===deviceId&&m.active&&!m.vip&&m.expiresAt&&Date.parse(m.expiresAt)>Date.now());
   const p=db.payments.filter(x=>x.deviceId===deviceId).sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)))[0];
   return res.status(200).json({status:active?'approved':(p?.status||'none'),expiresAt:active?.expiresAt||p?.expiresAt||null});
  }
  return res.status(400).json({error:'Aksi tidak dikenal'});
 }catch(e){return res.status(500).json({error:e.message})}
};
