import { createHmac, randomUUID } from "node:crypto";

export default function handler(req, res) {
  const sendJson=(status,data)=>{ if(typeof res.status==="function") return res.status(status).json(data); res.statusCode=status; res.setHeader("Content-Type","application/json"); res.end(JSON.stringify(data)); };
  if(req.method!=="GET"){ res.setHeader("Allow",["GET"]); return sendJson(405,{success:false,error:"Method Not Allowed."}); }
  const publicKey=process.env.IMAGEKIT_PUBLIC_KEY;
  const privateKey=process.env.IMAGEKIT_PRIVATE_KEY;
  if(!publicKey || !privateKey) return sendJson(503,{success:false,error:"File uploads are not configured yet. Please contact us or submit the inquiry without attachments."});
  const token=randomUUID();
  const expire=Math.floor(Date.now()/1000)+30*60;
  const signature=createHmac("sha1",privateKey).update(token+expire).digest("hex");
  return sendJson(200,{success:true,publicKey,token,expire,signature});
}
