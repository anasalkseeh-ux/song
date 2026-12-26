import { NextResponse } from "next/server";
import { neon } from "@neondatabase/serverless";
import { createHmac, randomInt } from "node:crypto";
export const runtime="nodejs";
const hash=(s:string)=>createHmac("sha256",process.env.SESSION_SECRET||"missing-session-secret").update(s).digest("hex");
function authorized(req:Request){return !!process.env.ADMIN_SECRET && req.headers.get("x-admin-secret")===process.env.ADMIN_SECRET;}
export async function GET(req:Request){
 if(!authorized(req))return NextResponse.json({error:"Unauthorized"},{status:401});
 if(!process.env.DATABASE_URL)return NextResponse.json({error:"Database unavailable"},{status:503});
 const sql=neon(process.env.DATABASE_URL);
 const users=await sql`SELECT id,full_name,email,phone,status,role,created_at,last_login_at FROM app_users ORDER BY created_at DESC LIMIT 200`;
 return NextResponse.json({users});
}
export async function POST(req:Request){
 if(!authorized(req))return NextResponse.json({error:"Unauthorized"},{status:401});
 try{
  const {userId,action,expiresInHours=72}=await req.json();
  const sql=neon(process.env.DATABASE_URL!);
  if(action==="suspend"){await sql`UPDATE app_users SET status='suspended',updated_at=now() WHERE id=${userId}`;await sql`UPDATE user_sessions SET revoked_at=now() WHERE user_id=${userId} AND revoked_at IS NULL`;return NextResponse.json({ok:true});}
  if(action==="reset-device"){await sql`UPDATE trusted_devices SET revoked_at=now() WHERE user_id=${userId} AND revoked_at IS NULL`;await sql`UPDATE user_sessions SET revoked_at=now() WHERE user_id=${userId} AND revoked_at IS NULL`;return NextResponse.json({ok:true});}
  if(action==="approve"){
   if(!process.env.SESSION_SECRET)return NextResponse.json({error:"Code security is not configured"},{status:503});
   const users=await sql`UPDATE app_users SET status='approved',updated_at=now() WHERE id=${userId} RETURNING id`;
   if(!users[0])return NextResponse.json({error:"User not found"},{status:404});
   const code=String(randomInt(1000000000,9999999999));
   const hours=Math.min(168,Math.max(1,Number(expiresInHours)||72));
   await sql`UPDATE access_codes SET revoked_at=now() WHERE user_id=${userId} AND used_at IS NULL AND revoked_at IS NULL`;
   await sql`INSERT INTO access_codes(user_id,code_hash,expires_at) VALUES(${userId},${hash(code)},now()+(${hours}::text||' hours')::interval)`;
   return NextResponse.json({ok:true,code,expiresInHours:hours,message:"Share this code privately with the approved user. It can be used once."});
  }
  return NextResponse.json({error:"Unknown action"},{status:400});
 }catch{return NextResponse.json({error:"Admin action failed"},{status:500});}
}
