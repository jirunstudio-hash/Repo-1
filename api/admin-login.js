const {sign,cookie}=require('../lib/auth');
const ONE_YEAR_SEC=365*24*60*60;
module.exports=async(req,res)=>{if(req.method!=='POST')return res.status(405).json({error:'Method tidak diizinkan'});if(!process.env.ADMIN_PASSWORD||!process.env.SESSION_SECRET)return res.status(500).json({error:'Environment admin belum disetel'});if((req.body||{}).password!==process.env.ADMIN_PASSWORD)return res.status(401).json({error:'Password admin salah'});cookie(res,sign({role:'admin',exp:Date.now()+ONE_YEAR_SEC*1000}),ONE_YEAR_SEC);return res.status(200).json({ok:true})};
