import { NextResponse, type NextRequest } from "next/server";
import { gate, Throttle } from "./lib/login-gate.ts";

// Every page, export and API route sits behind the dashboard password
// (src/lib/login-gate.ts). /api/health and /login stay open.
const throttle = new Throttle();

export async function proxy(request: NextRequest) {
  const answer = await gate(request, {
    password: process.env.DASHBOARD_PASSWORD,
    production: process.env.NODE_ENV === "production",
    throttle,
  });
  return answer ?? NextResponse.next();
}
