import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createHash } from "node:crypto";
import { neon } from "@neondatabase/serverless";
export const runtime="nodejs";
export async function POST(){
 const jar=await cookies(), token=jar.get("learn_session")?.value;
 if(token && process.env.DATABASE_URL){
  try{const sql=neon(process.env.DATABASE_URL);const tokenHash=createHash("sha256").update(token).digest("hex");await sql`UPDATE user_sessions SET revoked_at=now() WHERE session_token_hash=${tokenHash} AND revoked_at IS NULL`;}catch{}
 }
 const response=NextResponse.json({ok:true});
 response.cookies.set("learn_session","",{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",path:"/",maxAge:0});
 return response;
}
