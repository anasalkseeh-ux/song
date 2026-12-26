import { NextResponse } from "next/server";
import { neon } from "@neondatabase/serverless";
import { createHmac } from "node:crypto";
import { allowAuthAttempt } from "../../../../lib/security";
import { SignJWT } from "jose";
export const runtime = "nodejs";
const hash=(s:string)=>createHmac("sha256",process.env.SESSION_SECRET!).update(s).digest("hex");
export async function POST(req:Request){
 try{
  const {identifier,code,device}=await req.json();
  const value=String(identifier||"").trim().toLowerCase(), pin=String(code||"").trim(), deviceId=String(device||"");
  if(!value||!pin||!deviceId||deviceId.length>120)return NextResponse.json({error:"Enter your identifier, access code and device."},{status:400});
  if(!process.env.DATABASE_URL||!process.env.SESSION_SECRET)return NextResponse.json({error:"Authentication is not configured."},{status:503});
  const sql=neon(process.env.DATABASE_URL), isEmail=value.includes("@");
  const ip=req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for")?.split(",").pop()?.trim() || "unknown";
  if(!await allowAuthAttempt(sql,`verify:${ip}:${value}`,5,900))return NextResponse.json({error:"Too many sign-in attempts. Try again in 15 minutes."},{status:429,headers:{"Retry-After":"900"}});
  const users=isEmail?await sql`SELECT * FROM app_users WHERE email=${value} LIMIT 1`:await sql`SELECT * FROM app_users WHERE phone=${value} LIMIT 1`;
  const user=users[0];
  if(!user||user.status!=="approved")return NextResponse.json({error:"This account is not approved yet."},{status:403});
  const codes=await sql`SELECT id FROM access_codes WHERE user_id=${user.id} AND code_hash=${hash(pin)} AND used_at IS NULL AND revoked_at IS NULL AND expires_at>now() ORDER BY created_at DESC LIMIT 1`;
  if(!codes[0])return NextResponse.json({error:"Invalid, expired or already used access code."},{status:401});
  const devices=await sql`SELECT id,device_public_key FROM trusted_devices WHERE user_id=${user.id} AND revoked_at IS NULL LIMIT 1`;
  let deviceRow=devices[0];
  if(deviceRow && deviceRow.device_public_key!==deviceId)return NextResponse.json({error:"This account is already linked to another device. Ask the administrator to reset it."},{status:403});
  if(!deviceRow){const restored=await sql`UPDATE trusted_devices SET device_public_key=${deviceId},device_name='Browser device',last_seen_at=now(),revoked_at=NULL WHERE user_id=${user.id} RETURNING id`;if(restored[0])deviceRow=restored[0];else{const created=await sql`INSERT INTO trusted_devices(user_id,device_public_key,device_name,last_seen_at) VALUES(${user.id},${deviceId},'Browser device',now()) RETURNING id`;deviceRow=created[0];}}
  await sql`UPDATE access_codes SET used_at=now() WHERE id=${codes[0].id}`;
  await sql`UPDATE trusted_devices SET last_seen_at=now() WHERE id=${deviceRow.id}`;
  await sql`UPDATE app_users SET last_login_at=now(),updated_at=now() WHERE id=${user.id}`;
  const token=await new SignJWT({sub:user.id,device:deviceRow.id,role:user.role}).setProtectedHeader({alg:"HS256"}).setIssuedAt().setExpirationTime("30d").sign(new TextEncoder().encode(process.env.SESSION_SECRET));
  await sql`UPDATE user_sessions SET revoked_at=now() WHERE user_id=${user.id} AND revoked_at IS NULL`;
  await sql`INSERT INTO user_sessions(user_id,device_id,session_token_hash,expires_at) VALUES(${user.id},${deviceRow.id},${hash(token)},now()+interval '30 days')`;
  const response=NextResponse.json({user:{id:user.id,name:user.full_name||value,role:user.role},device:deviceId});
  response.cookies.set("learn_session",token,{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",path:"/",maxAge:60*60*24*30});
  return response;
 }catch{return NextResponse.json({error:"Sign-in failed. Please try again."},{status:500});}
}
