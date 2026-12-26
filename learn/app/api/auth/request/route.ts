import { NextResponse } from "next/server";
import { neon } from "@neondatabase/serverless";
import { allowAuthAttempt } from "../../../../lib/security";
export const runtime = "nodejs";
export async function POST(req: Request) {
 try {
  const { identifier } = await req.json();
  const value = String(identifier || "").trim().toLowerCase();
  const isEmail = value.includes("@");
  const validEmail = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(value);
  const validPhone = /^\\+?[0-9][0-9\\s().-]{6,24}$/.test(value);
  if (!value || value.length > 180 || (isEmail ? !validEmail : !validPhone)) return NextResponse.json({error:"Enter a valid email or phone number."},{status:400});
  if (!process.env.DATABASE_URL) return NextResponse.json({error:"Server database is not configured."},{status:503});
  const sql = neon(process.env.DATABASE_URL);
  const ip = req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for")?.split(",").pop()?.trim() || "unknown";
  if (!await allowAuthAttempt(sql, `request:${ip}:${value}`, 3, 900)) return NextResponse.json({error:"Too many requests. Try again in 15 minutes."},{status:429,headers:{"Retry-After":"900"}});
  const rows = isEmail
   ? await sql`INSERT INTO app_users(email,status) VALUES(${value},'pending') ON CONFLICT(email) DO UPDATE SET updated_at=now() RETURNING id,status`
   : await sql`INSERT INTO app_users(phone,status) VALUES(${value},'pending') ON CONFLICT(phone) DO UPDATE SET updated_at=now() RETURNING id,status`;
  if (rows[0]?.status === "suspended") return NextResponse.json({message:"This account is currently disabled. Contact the administrator."});
  return NextResponse.json({message:"Your request has been recorded. Access will be enabled after administrator approval."});
 } catch { return NextResponse.json({error:"Could not submit your request."},{status:500}); }
}
