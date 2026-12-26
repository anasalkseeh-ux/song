import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { jwtVerify } from "jose";
import { neon } from "@neondatabase/serverless";
export const runtime="nodejs";
export async function GET(){
 try{
  const token=(await cookies()).get("learn_session")?.value;
  if(!token||!process.env.SESSION_SECRET||!process.env.DATABASE_URL)return NextResponse.json({user:null},{status:401});
  const {payload}=await jwtVerify(token,new TextEncoder().encode(process.env.SESSION_SECRET));
  const sql=neon(process.env.DATABASE_URL);
  const rows=await sql`SELECT id,full_name,email,phone,role,status FROM app_users WHERE id=${payload.sub as string} LIMIT 1`;
  const u=rows[0];
  if(!u||u.status!=="approved")return NextResponse.json({user:null},{status:401});
  const d=await sql`SELECT id FROM trusted_devices WHERE id=${payload.device as string} AND user_id=${u.id} AND revoked_at IS NULL LIMIT 1`;
  if(!d[0])return NextResponse.json({user:null},{status:401});
  return NextResponse.json({user:{id:u.id,name:u.full_name||u.email||u.phone,role:u.role}});
 }catch{return NextResponse.json({user:null},{status:401});}
}
