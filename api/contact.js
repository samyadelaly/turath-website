import nodemailer from "nodemailer";

export default async function handler(req, res) {
  const sendJson = (status, data) => {
    if (typeof res.status === "function") return res.status(status).json(data);
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(data));
  };
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  })[char]);
  if (req.method !== "POST") {
    res.setHeader("Allow", ["POST"]);
    return sendJson(405, { success:false, error:"Method Not Allowed. Please use POST." });
  }
  try {
    let body = req.body;
    if (typeof body === "string") {
      try { body = JSON.parse(body); } catch { return sendJson(400,{success:false,error:"Invalid JSON payload."}); }
    } else if (!body && req.on) {
      const chunks=[];
      for await (const chunk of req) chunks.push(chunk);
      try { body=JSON.parse(Buffer.concat(chunks).toString()); } catch { return sendJson(400,{success:false,error:"Invalid JSON payload."}); }
    }
    const name=String(body?.fullName || body?.name || "").trim();
    const company=String(body?.company || "").trim();
    const email=String(body?.email || "").trim().toLowerCase();
    const phone=String(body?.phone || "").trim();
    const material=String(body?.material || "").trim();
    const message=String(body?.message || "").trim();
    const attachments=Array.isArray(body?.attachments) ? body.attachments : [];
    if (!name) return sendJson(400,{success:false,error:"Please enter your full name."});
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return sendJson(400,{success:false,error:"A valid email address is required."});
    if (!phone) return sendJson(400,{success:false,error:"Please enter your phone or WhatsApp number."});
    if (attachments.length>5 || attachments.some((item)=>!item || typeof item.name!=="string" || typeof item.url!=="string" || !/^https:\/\//i.test(item.url))) {
      return sendJson(400,{success:false,error:"Invalid attachment information."});
    }
    const contactEmail=process.env.CONTACT_EMAIL || "Turath.egypt@gmail.com";
    const emailApiKey=(process.env.EMAIL_SERVICE_API_KEY || "").replace(/\s+/g,"");
    if (!emailApiKey) return sendJson(500,{success:false,error:"The contact service is temporarily unavailable."});
    const safeName=escapeHtml(name), safeCompany=escapeHtml(company), safeEmail=escapeHtml(email);
    const safePhone=escapeHtml(phone), safeMaterial=escapeHtml(material), safeMessage=escapeHtml(message);
    const attachmentRows=attachments.map((item)=>'<li style="margin:8px 0"><a href="'+escapeHtml(item.url)+'" style="color:#D7C797">'+escapeHtml(item.name)+'</a></li>').join("");
    const attachmentText=attachments.map((item)=>item.name+": "+item.url).join("\n");
    const transporter=nodemailer.createTransport({service:"gmail",auth:{user:contactEmail,pass:emailApiKey}});
    await transporter.sendMail({
      from:'"Turath Egypt Inquiries" <'+contactEmail+'>',
      to:contactEmail,
      replyTo:email,
      subject:"New Bespoke Inquiry from "+name.replace(/[\r\n]+/g," ").slice(0,120),
      text:"New TURATH Bespoke Inquiry\n\nFull Name: "+name+"\nCompany / Organization: "+(company || "Not provided")+"\nEmail: "+email+"\nPhone / WhatsApp: "+phone+"\nMaterial: "+(material || "Not specified")+"\n\nMessage:\n"+(message || "No message provided.")+"\n\nAttachments:\n"+(attachmentText || "None")+"\n\nSubmitted: "+new Date().toISOString(),
      html:'<div style="font-family:Arial,sans-serif;max-width:620px;margin:auto;background:#0b0b0b;color:#fff;padding:30px;border:1px solid rgba(215,199,151,.35)"><h1 style="color:#D7C797;text-align:center">TURATH · تراث</h1><p style="color:#aaa;text-align:center">Bespoke Project Inquiry</p><hr style="border-color:#554b36"><table style="width:100%;border-collapse:collapse">'+
        '<tr><td style="padding:9px;color:#D7C797">Full Name</td><td style="padding:9px">'+safeName+'</td></tr>'+
        '<tr><td style="padding:9px;color:#D7C797">Company</td><td style="padding:9px">'+(safeCompany || "—")+'</td></tr>'+
        '<tr><td style="padding:9px;color:#D7C797">Email</td><td style="padding:9px"><a href="mailto:'+safeEmail+'" style="color:#D7C797">'+safeEmail+'</a></td></tr>'+
        '<tr><td style="padding:9px;color:#D7C797">Phone / WhatsApp</td><td style="padding:9px">'+safePhone+'</td></tr>'+
        '<tr><td style="padding:9px;color:#D7C797">Material</td><td style="padding:9px">'+(safeMaterial || "Not specified")+'</td></tr></table>'+
        '<div style="background:#171613;padding:18px;margin-top:18px"><h3 style="color:#D7C797">Message</h3><p style="white-space:pre-wrap;line-height:1.7">'+(safeMessage || "No message provided.")+'</p></div>'+
        '<div style="margin-top:18px"><h3 style="color:#D7C797">Attachments</h3>'+(attachmentRows ? "<ul>"+attachmentRows+"</ul>" : "<p>None</p>")+'</div></div>'
    });
    return sendJson(200,{success:true,message:"Thank you for your inquiry. Our team will review your request and get back to you soon."});
  } catch (error) {
    console.error("[CONTACT ERROR]",error);
    return sendJson(500,{success:false,error:"We could not send your inquiry right now. Please try again or contact Turath directly at Turath.egypt@gmail.com."});
  }
}
