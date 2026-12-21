import { DurableObject } from "cloudflare:workers";
import type { TranslateRequest } from "./request";

/** Characters per IP address, per UTC day, for each mode: one translation uses both. */
export const DAILY_CHARACTERS = 2_000;

interface Usage {
  day: string;
  stream: number;
  full: number;
}

const today = () => new Date().toISOString().slice(0, 10);
const nextMidnight = () => new Date().setUTCHours(24, 0, 0, 0);

/**
 * One instance per IP address, so the count is exact. Stores only the count, never the
 * address, and deletes it after the day ends.
 */
export class DailyQuota extends DurableObject {
  /** Counts the text if it still fits today. Refused text isn't counted. */
  async charge(mode: TranslateRequest["mode"], characters: number): Promise<boolean> {
    const day = today();
    const stored = await this.ctx.storage.get<Usage>("usage");
    const usage = stored?.day === day ? stored : { day, stream: 0, full: 0 };
    if (usage[mode] + characters > DAILY_CHARACTERS) return false;
    await this.ctx.storage.put("usage", { ...usage, [mode]: usage[mode] + characters });
    if (stored?.day !== day) await this.ctx.storage.setAlarm(nextMidnight());
    return true;
  }

  override async alarm(): Promise<void> {
    const usage = await this.ctx.storage.get<Usage>("usage");
    // An alarm can run late, when the next day's count has already started.
    if (usage?.day === today()) await this.ctx.storage.setAlarm(nextMidnight());
    else await this.ctx.storage.deleteAll();
  }
}

/** IPv6 is grouped by /64, because one connection usually gets that whole range. */
export function addressGroup(ip: string): string {
  if (!ip.includes(":")) return ip;
  const [head = "", tail = ""] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const zeros = Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0");
  return [...left, ...zeros, ...right].slice(0, 4).join(":") + "::/64";
}
