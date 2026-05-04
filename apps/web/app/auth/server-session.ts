import { cookies } from "next/headers";
import {
  readSignedSession,
  sessionSecret,
  SHIPGUARD_SESSION_COOKIE,
  ShipGuardSession
} from "./session";

export async function currentSession(): Promise<ShipGuardSession | null> {
  const cookieStore = await cookies();
  return readSignedSession(
    cookieStore.get(SHIPGUARD_SESSION_COOKIE)?.value,
    sessionSecret(),
    new Date()
  );
}
