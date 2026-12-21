import { DurableObject } from "cloudflare:workers";
import type { Env } from "./index";

const HOUR = 3_600_000;

/** What went wrong. `after` problems within `within` ms send one email, then `quiet` ms of silence. */
export const ALERTS = {
  budget: {
    after: 1,
    within: HOUR,
    quiet: 6 * HOUR,
    subject: "Translation is down: OpenRouter refused our key",
    advice:
      "Usually the daily limit is used up (it resets at midnight UTC), or the account is out of credit. " +
      "Check https://openrouter.ai/workspaces/default/keys and https://openrouter.ai/settings/credits",
  },
  crash: {
    after: 1,
    within: HOUR,
    quiet: 6 * HOUR,
    subject: "The translation Worker crashed",
    advice: "A bug in the Worker. If it started after a deploy, run `npx wrangler rollback` in worker/.",
  },
  provider: {
    after: 3,
    within: HOUR,
    quiet: 6 * HOUR,
    subject: "Translations are failing at OpenRouter",
    advice: "Check https://status.openrouter.ai. If it's healthy, the model or our request may have a problem.",
  },
  google: {
    after: 3,
    within: HOUR,
    quiet: 6 * HOUR,
    subject: "Google's app check isn't working",
    advice:
      "Nobody can translate while this lasts. `sign-in` errors mean the service account key, " +
      "`decode 429` means the daily quota, and other errors are usually Google's.",
  },
  storage: {
    after: 3,
    within: HOUR,
    quiet: 6 * HOUR,
    subject: "The daily quota can't be counted",
    advice: "Nobody can translate while this lasts. Check https://www.cloudflarestatus.com and the free plan's limits.",
  },
  refused: {
    after: 5,
    within: 24 * HOUR,
    quiet: 24 * HOUR,
    subject: "App checks are being refused",
    advice:
      "Either someone is trying to misuse the service, or real users are locked out. " +
      "`licence` or `app` usually means a copy that wasn't installed from Google Play.",
  },
} as const;
export type AlertKind = keyof typeof ALERTS;
export type Report = (kind: AlertKind, detail: string) => void;

interface Seen {
  times: number[];
  quietUntil: number;
}

/** One instance for the whole Worker, so many failures at once still send one email. */
export class AlertGate extends DurableObject {
  /** True when this problem should be emailed now. Writes nothing while quiet. */
  async shouldSend(kind: AlertKind): Promise<boolean> {
    const { after, within, quiet } = ALERTS[kind];
    const now = Date.now();
    const seen = (await this.ctx.storage.get<Seen>(kind)) ?? { times: [], quietUntil: 0 };
    if (now < seen.quietUntil) return false;
    const times = [...seen.times.filter((time) => time > now - within), now];
    const send = times.length >= after;
    await this.ctx.storage.put<Seen>(kind, send ? { times: [], quietUntil: now + quiet } : { times, quietUntil: 0 });
    return send;
  }
}

/** Never throws: a broken alert must not break a translation. `detail` must not hold user data. */
export async function alert(kind: AlertKind, detail: string, env: Env): Promise<void> {
  console.error(JSON.stringify({ problem: kind, detail }));
  if (!env.ALERT_TO) return;
  try {
    if (!(await env.ALERT_GATE.getByName("all").shouldSend(kind))) return;
    const { subject, advice, quiet } = ALERTS[kind];
    await env.EMAIL.send({
      from: { name: "Deconstruct Chinese", email: "alerts@mettyoung.com" },
      to: env.ALERT_TO,
      subject: `[Deconstruct Chinese] ${subject}`,
      text:
        `${subject}.\n\nDetail: ${detail}\nTime: ${new Date().toISOString()}\n\n${advice}\n\n` +
        `Live logs: run \`npx wrangler tail\` in worker/.\n` +
        `You won't get another email about this for ${quiet / HOUR} hours, even if it continues.`,
    });
  } catch (error) {
    console.error(JSON.stringify({ problem: "alert not sent", detail: String(error) }));
  }
}
