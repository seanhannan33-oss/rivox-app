import { randomUUID } from "node:crypto";
import { Hono, type Context } from "hono";
import { timingSafeEqual } from "node:crypto";
import { decideAccess, type Access } from "./access.ts";
import {
  RESEND_WAIT_MS,
  generateCode,
  isValidEmail,
  newStoredCode,
  normalizeEmail,
  verifyCode,
} from "./codes.ts";
import { ADMIN_PAGE } from "./admin-page.ts";
import type { Config } from "./config.ts";
import { dropsFor, isLive, parseDrop, linkAllowed } from "./drops.ts";
import type { EmailSender } from "./email.ts";
import type { LoopClient } from "./loop.ts";
import { createSession, readSession } from "./session.ts";
import { WindowLimiter, clientIp, forwardedCount } from "./limits.ts";
import { bonusesFor, streakState } from "./points.ts";
import { cleanQuery, isBarcode, type FoodLookup } from "./food.ts";
import { inAudience, isPushToken, parsePush, type PushSender } from "./push.ts";
import type { RewardIssuer } from "./rewards.ts";
import type { Shop } from "./shop.ts";
import type { Store } from "./store.ts";
import { MAX_IMAGE_BASE64, MEDIA_TYPES, type MealEstimator } from "./vision.ts";

/** How long a Loop answer is trusted before /me asks again. Webhooks update it sooner. */
export const ACCESS_FRESH_MS = 6 * 60 * 60 * 1000;

export interface Deps {
  config: Config;
  store: Store;
  loop: LoopClient;
  email: EmailSender;
  /** Missing when the meal photo feature is switched off. */
  meals?: MealEstimator;
  foods?: FoodLookup;
  push: PushSender;
  /** Missing when reward codes can't be issued yet (no Shopify key). Points still add up. */
  rewards?: RewardIssuer;
  /** Missing until the Shopify key is set. */
  shop?: Shop;
  now?: () => number;
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function createApp(deps: Deps) {
  const { config, store, loop, email } = deps;
  const now = deps.now ?? Date.now;
  const map = { noCurfewProductIds: config.noCurfewProductIds, pouchProductIds: config.pouchProductIds };
  const app = new Hono();

  async function refreshAccess(address: string): Promise<Access> {
    const access = decideAccess(await loop.subscriptionsByEmail(address), map, now());
    await store.putMember({ email: address, access, checkedAt: now() });
    return access;
  }

  // Limits on the sign-in door. Generous for a real person, tight for a script.
  const TEN_MIN = 10 * 60_000;
  const codeRequestsPerIp = new WindowLimiter(20, TEN_MIN);
  const codeChecksPerIp = new WindowLimiter(60, TEN_MIN);
  const codeRequestsOverall = new WindowLimiter(120, 60_000); // a ceiling on email spend if someone spreads across addresses
  const ipOf = (c: { req: { header(name: string): string | undefined } }) =>
    clientIp(c.req.header("X-Forwarded-For"), config.trustedProxyHops);
  const tooMany = (c: { json: (body: unknown, status: 429) => Response }) => c.json({ error: "too_many_requests" }, 429);

  app.get("/health", (c) => c.json({ ok: true }));

  // Step 1 of sign-in. Always answers the same way, whether or not the email
  // has a subscription, so the endpoint can't be used to look people up.
  app.post("/auth/request-code", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { email?: unknown } | null;
    const address = normalizeEmail(typeof body?.email === "string" ? body.email : "");
    if (!isValidEmail(address)) return c.json({ error: "invalid_email" }, 400);
    const fromIp = ipOf(c);
    if (fromIp && !codeRequestsPerIp.allow(fromIp, now())) return tooMany(c);

    const existing = await store.getCode(address);
    if (existing && now() - existing.sentAt < RESEND_WAIT_MS) {
      return c.json({ ok: true });
    }
    // Past here an email actually goes out, so count it against the address and the overall ceiling.
    const day = new Date(now()).toISOString().slice(0, 10);
    if ((await store.bumpUsage(address, "sign_in_code", day)) > config.codeDailyLimit) return tooMany(c);
    if (!codeRequestsOverall.allow("all", now())) return tooMany(c);
    const code = generateCode();
    await store.putCode(address, newStoredCode(address, code, config.sessionSecret, now()));
    try {
      await email.sendCode(address, code);
    } catch (err) {
      // Drop the code so they can ask again right away instead of waiting out the resend timer.
      await store.deleteCode(address);
      console.error("Sending a sign-in code failed:", err);
      return c.json({ error: "email_unavailable" }, 503);
    }
    return c.json({ ok: true });
  });

  // Step 2 of sign-in. A correct code proves the email. Loop decides access.
  app.post("/auth/verify", async (c) => {
    const fromIp = ipOf(c);
    if (fromIp && !codeChecksPerIp.allow(fromIp, now())) return tooMany(c);
    const body = (await c.req.json().catch(() => null)) as { email?: unknown; code?: unknown } | null;
    const address = normalizeEmail(typeof body?.email === "string" ? body.email : "");
    const code = typeof body?.code === "string" ? body.code.trim() : "";
    if (!isValidEmail(address) || !/^\d{6}$/.test(code)) return c.json({ error: "invalid_request" }, 400);

    const stored = await store.getCode(address);
    const result = verifyCode(stored, address, code, config.sessionSecret, now());
    if (result !== "ok") {
      if (stored && result === "wrong") {
        await store.putCode(address, { ...stored, attempts: stored.attempts + 1 });
      }
      return c.json({ error: result === "wrong" || result === "none" ? "wrong_code" : result }, 401);
    }
    await store.deleteCode(address);

    let access: Access;
    try {
      access = await refreshAccess(address);
    } catch (err) {
      console.error("Loop lookup failed during sign-in:", err);
      return c.json({ error: "subscription_check_unavailable" }, 503);
    }
    return c.json({ token: createSession(address, config.sessionSecret, now()), access });
  });

  // Who am I, and what do I have access to. The app calls this on open.
  app.get("/me", async (c) => {
    const header = c.req.header("Authorization") ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : undefined;
    const address = readSession(token, config.sessionSecret, now());
    if (!address) return c.json({ error: "unauthorized" }, 401);

    const member = await store.getMember(address);
    // A record saved before dates were tracked has no details: treat it as due for a re-check.
    if (member && member.access.details && now() - member.checkedAt < ACCESS_FRESH_MS) {
      return c.json({ email: address, access: member.access });
    }
    try {
      return c.json({ email: address, access: await refreshAccess(address) });
    } catch (err) {
      console.error("Loop lookup failed during /me:", err);
      // Loop being down should not lock out someone we recently confirmed.
      if (member) return c.json({ email: address, access: member.access, stale: true });
      return c.json({ error: "subscription_check_unavailable" }, 503);
    }
  });

  const rules = config.points;
  const SYNC_PARTS = ["days", "train", "lifts"];
  const MAX_SYNC_BYTES = 300_000;
  const sessionEmail = (c: { req: { header(name: string): string | undefined } }) => {
    const header = c.req.header("Authorization") ?? "";
    return readSession(header.startsWith("Bearer ") ? header.slice(7) : undefined, config.sessionSecret, now());
  };

  // A member's check-ins and training log, so a new phone doesn't mean starting over.
  // The server stores what the app sends and hands it back. It never reads into it.
  app.get("/sync/:part", async (c) => {
    const address = sessionEmail(c);
    if (!address) return c.json({ error: "unauthorized" }, 401);
    const part = c.req.param("part");
    if (!SYNC_PARTS.includes(part)) return c.json({ error: "not_found" }, 404);
    return c.json({ data: (await store.getSync(address, part)) ?? null });
  });

  app.put("/sync/:part", async (c) => {
    const address = sessionEmail(c);
    if (!address) return c.json({ error: "unauthorized" }, 401);
    const part = c.req.param("part");
    if (!SYNC_PARTS.includes(part)) return c.json({ error: "not_found" }, 404);
    const member = await store.getMember(address);
    if (!member || !member.access.allowed) return c.json({ error: "members_only" }, 403);
    const raw = await c.req.text();
    if (raw.length > MAX_SYNC_BYTES) return c.json({ error: "too_big" }, 413);
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return c.json({ error: "invalid_request" }, 400);
    }
    const data = (body as { data?: unknown } | null)?.data;
    if (!data || typeof data !== "object" || Array.isArray(data)) return c.json({ error: "invalid_request" }, 400);
    await store.putSync(address, part, data, now());
    return c.json({ ok: true });
  });

  // Today's check-in. Only a yes/no per member per day is kept, and only the total is ever sent back.
  // The day is the member's own calendar date, so it has to be within a day of ours.
  const dayAllowed = (day: unknown): day is string => {
    if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
    const t = Date.parse(`${day}T12:00:00Z`);
    return !Number.isNaN(t) && Math.abs(t - now()) <= 36 * 3_600_000;
  };

  app.put("/checkin", async (c) => {
    const address = sessionEmail(c);
    if (!address) return c.json({ error: "unauthorized" }, 401);
    const member = await store.getMember(address);
    if (!member || !member.access.allowed) return c.json({ error: "members_only" }, 403);
    const body = (await c.req.json().catch(() => null)) as { day?: unknown; done?: unknown } | null;
    if (!dayAllowed(body?.day) || typeof body?.done !== "boolean") return c.json({ error: "invalid_request" }, 400);
    await store.setCheckin(address, body.day, body.done);

    // Points are awarded here, by the server, so the phone can't invent them.
    let earned = 0;
    if (body.done) {
      if (await store.addPoints(address, "checkin", body.day, rules.perCheckin, now())) earned += rules.perCheckin;
      const { streak } = streakState(await store.listCheckinDays(address, 400), body.day);
      for (const [length, bonus] of bonusesFor(streak, rules)) {
        if (await store.addPoints(address, "streak", String(length), bonus, now())) earned += bonus;
      }
    } else if ((await store.pointsBalance(address)) >= rules.perCheckin) {
      // Undoing a check-in gives the point back, unless it's already been spent.
      await store.removePoints(address, "checkin", body.day);
    }
    return c.json({ count: await store.countCheckins(body.day), points: await store.pointsBalance(address), earned });
  });

  // What the member has, what it buys, and what they've already claimed.
  app.get("/rewards", async (c) => {
    const address = sessionEmail(c);
    if (!address) return c.json({ error: "unauthorized" }, 401);
    return c.json({
      points: Math.max(0, await store.pointsBalance(address)),
      rewards: rules.rewards,
      open: Boolean(deps.rewards),
      claimed: (await store.listRedemptions(address)).map(({ email: _email, ...rest }) => rest),
    });
  });

  // Spend points on a reward. The points come off first, and go back if the code can't be made.
  app.post("/rewards/redeem", async (c) => {
    const address = sessionEmail(c);
    if (!address) return c.json({ error: "unauthorized" }, 401);
    const body = (await c.req.json().catch(() => null)) as { rewardId?: unknown } | null;
    const reward = rules.rewards.find((r) => r.id === body?.rewardId);
    if (!reward) return c.json({ error: "invalid_request" }, 400);
    if (!deps.rewards) return c.json({ error: "rewards_unavailable" }, 503);

    // Rewards are for people still subscribed, checked fresh rather than trusting what we last knew.
    let access;
    try {
      access = await refreshAccess(address);
    } catch (err) {
      console.error("Loop lookup failed during redeem:", err);
      return c.json({ error: "subscription_check_unavailable" }, 503);
    }
    if (!access.allowed) return c.json({ error: "members_only" }, 403);

    const id = randomUUID();
    if (!(await store.spendPoints(address, reward.cost, id, now()))) return c.json({ error: "not_enough_points" }, 409);
    try {
      const issued = await deps.rewards.issue(reward.id, address);
      const redemption = { id, email: address, rewardId: reward.id, title: reward.title, cost: reward.cost, ...issued, createdAt: now() };
      await store.putRedemption(redemption);
      const { email: _email, ...claimed } = redemption;
      return c.json({ claimed, points: Math.max(0, await store.pointsBalance(address)) });
    } catch (err) {
      await store.removePoints(address, "redeem", id); // hand the points back
      console.error("Issuing a reward failed:", err);
      return c.json({ error: "reward_failed" }, 502);
    }
  });

  // The in-app shop. Members see what's for sale and their own orders, nothing else.
  app.get("/shop/products", async (c) => {
    const address = sessionEmail(c);
    if (!address) return c.json({ error: "unauthorized" }, 401);
    if (!deps.shop) return c.json({ error: "shop_unavailable" }, 503);
    try {
      return c.json({ products: await deps.shop.products(), site: config.shopify.siteUrl });
    } catch (err) {
      console.error("Loading shop products failed:", err);
      return c.json({ error: "shop_failed" }, 502);
    }
  });

  app.get("/shop/orders", async (c) => {
    const address = sessionEmail(c); // orders are looked up by the email they proved they own
    if (!address) return c.json({ error: "unauthorized" }, 401);
    if (!deps.shop) return c.json({ error: "shop_unavailable" }, 503);
    try {
      return c.json({ orders: await deps.shop.orders(address) });
    } catch (err) {
      console.error("Loading orders failed:", err);
      return c.json({ error: "shop_failed" }, 502);
    }
  });

  // A phone signing up for alerts. They chose this in the app: nothing is registered without a tap.
  app.post("/push/register", async (c) => {
    const address = sessionEmail(c);
    if (!address) return c.json({ error: "unauthorized" }, 401);
    // Anyone signed in can get alerts. Who a given push reaches is decided when it's sent.
    const body = (await c.req.json().catch(() => null)) as { token?: unknown; platform?: unknown } | null;
    if (!isPushToken(body?.token)) return c.json({ error: "invalid_request" }, 400);
    const platform = body?.platform === "android" ? "android" : "ios";
    await store.putPushToken(address, body.token, platform, now());
    return c.json({ ok: true });
  });

  // Turning alerts off, or signing out of that phone.
  app.post("/push/unregister", async (c) => {
    const address = sessionEmail(c);
    if (!address) return c.json({ error: "unauthorized" }, 401);
    const body = (await c.req.json().catch(() => null)) as { token?: unknown } | null;
    if (!isPushToken(body?.token)) return c.json({ error: "invalid_request" }, 400);
    const mine = (await store.listPushTokens()).some((t) => t.token === body.token && t.email === address);
    if (mine) await store.deletePushToken(body.token);
    return c.json({ ok: true });
  });

  // Account deletion. Wipes everything we hold for this email. It does not touch
  // their Rivox subscription, which lives in Loop and Shopify.
  app.delete("/me", async (c) => {
    const address = sessionEmail(c);
    if (!address) return c.json({ error: "unauthorized" }, 401);
    await store.deleteMemberData(address);
    return c.json({ ok: true });
  });

  // Where a subscriber manages their subscription. Only handed out if it points at our own store.
  app.get("/links", async (c) => {
    const address = sessionEmail(c);
    if (!address) return c.json({ error: "unauthorized" }, 401);
    const hosts = [...config.linkHosts, config.shopify.storeDomain.toLowerCase()].filter(Boolean);
    const portal = config.portalUrl && linkAllowed(config.portalUrl, hosts) ? config.portalUrl : null;
    return c.json({ portal });
  });

  // Live drops for whoever is signed in.
  app.get("/drops", async (c) => {
    const header = c.req.header("Authorization") ?? "";
    const address = readSession(header.startsWith("Bearer ") ? header.slice(7) : undefined, config.sessionSecret, now());
    if (!address) return c.json({ error: "unauthorized" }, 401);
    // The shop is open to everyone. Subscribers also see the deals meant only for them.
    const member = await store.getMember(address);
    return c.json({ drops: dropsFor(await store.listDrops(), member?.access, now()) });
  });

  // Meal photo -> protein estimate. Members only, capped per day because each one costs money.
  app.post("/fuel/estimate", async (c) => {
    const header = c.req.header("Authorization") ?? "";
    const address = readSession(header.startsWith("Bearer ") ? header.slice(7) : undefined, config.sessionSecret, now());
    if (!address) return c.json({ error: "unauthorized" }, 401);
    const member = await store.getMember(address);
    if (!member || !member.access.allowed) return c.json({ error: "members_only" }, 403);
    if (!deps.meals) return c.json({ error: "photo_unavailable" }, 503);

    if (Number(c.req.header("Content-Length") ?? 0) > MAX_IMAGE_BASE64 + 2000) {
      return c.json({ error: "photo_too_big" }, 413);
    }
    const body = (await c.req.json().catch(() => null)) as { image?: unknown; mediaType?: unknown } | null;
    const image = typeof body?.image === "string" ? body.image : "";
    const mediaType = MEDIA_TYPES.find((m) => m === body?.mediaType);
    if (!mediaType || image.length < 100 || !/^[A-Za-z0-9+/]+={0,2}$/.test(image)) {
      return c.json({ error: "invalid_photo" }, 400);
    }
    if (image.length > MAX_IMAGE_BASE64) return c.json({ error: "photo_too_big" }, 413);

    const day = new Date(now()).toISOString().slice(0, 10);
    const used = await store.bumpUsage(address, "meal_photo", day);
    if (used > config.photoDailyLimit) return c.json({ error: "photo_limit" }, 429);

    try {
      const estimate = await deps.meals.estimate(image, mediaType);
      return c.json({ estimate, left: Math.max(0, config.photoDailyLimit - used) });
    } catch (err) {
      console.error("Meal estimate failed:", err);
      return c.json({ error: "photo_failed" }, 502);
    }
  });

  // Food search and barcode lookup for the Fuel log. Subscribers only, capped per day.
  // Only the search words or the barcode leave our server: nothing about who asked.
  async function foodAsker(c: Context): Promise<{ error: Response } | { ok: true }> {
    const address = sessionEmail(c);
    if (!address) return { error: c.json({ error: "unauthorized" }, 401) };
    const member = await store.getMember(address);
    if (!member || !member.access.allowed) return { error: c.json({ error: "members_only" }, 403) };
    if (!deps.foods) return { error: c.json({ error: "food_unavailable" }, 503) };
    const day = new Date(now()).toISOString().slice(0, 10);
    const used = await store.bumpUsage(address, "food_lookup", day);
    if (used > config.foodDailyLimit) return { error: c.json({ error: "food_limit" }, 429) };
    return { ok: true };
  }

  app.get("/fuel/foods", async (c) => {
    const q = cleanQuery(c.req.query("q") ?? "");
    if (q.length < 2) return c.json({ error: "invalid_request" }, 400);
    const asker = await foodAsker(c);
    if ("error" in asker) return asker.error;
    try {
      return c.json({ foods: await deps.foods!.search(q) });
    } catch (err) {
      console.error("Food search failed:", err);
      return c.json({ error: "food_failed" }, 502);
    }
  });

  app.get("/fuel/barcode/:code", async (c) => {
    const code = c.req.param("code");
    if (!isBarcode(code)) return c.json({ error: "invalid_request" }, 400);
    const asker = await foodAsker(c);
    if ("error" in asker) return asker.error;
    try {
      const food = await deps.foods!.barcode(code);
      return food ? c.json({ food }) : c.json({ error: "food_not_found" }, 404);
    } catch (err) {
      console.error("Barcode lookup failed:", err);
      return c.json({ error: "food_failed" }, 502);
    }
  });

  // Admin: post and remove drops. Off entirely unless ADMIN_TOKEN is set.
  const isAdmin = (c: { req: { header(name: string): string | undefined } }) => {
    const header = c.req.header("Authorization") ?? "";
    const given = header.startsWith("Bearer ") ? header.slice(7) : "";
    return config.adminToken !== "" && safeEqual(config.adminToken, given);
  };

  app.get("/admin", (c) => {
    if (!config.adminToken) return c.notFound();
    // The page holds no data and no secrets. It asks for the token and calls the API below.
    c.header("Cache-Control", "no-store");
    c.header("X-Frame-Options", "DENY");
    c.header("Referrer-Policy", "no-referrer");
    c.header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; form-action 'none'; base-uri 'none'");
    return c.html(ADMIN_PAGE);
  });

  // Lets the owner confirm the server sees real visitor addresses, which the sign-in limits rely on.
  app.get("/admin/whoami", (c) => {
    if (!isAdmin(c)) return c.json({ error: "unauthorized" }, 401);
    const header = c.req.header("X-Forwarded-For");
    return c.json({ ip: clientIp(header, config.trustedProxyHops), forwarded: forwardedCount(header), trustedHops: config.trustedProxyHops });
  });

  app.get("/admin/drops", async (c) => {
    if (!isAdmin(c)) return c.json({ error: "unauthorized" }, 401);
    const t = now();
    const all = (await store.listDrops()).sort((a, b) => b.createdAt - a.createdAt);
    return c.json({ drops: all.map((d) => ({ ...d, live: isLive(d, t) })) });
  });

  app.post("/admin/drops", async (c) => {
    if (!isAdmin(c)) return c.json({ error: "unauthorized" }, 401);
    const parsed = parseDrop(await c.req.json().catch(() => null), config.linkHosts, now());
    if (!parsed.ok) return c.json({ error: "invalid_drop", message: parsed.error }, 400);
    await store.putDrop(parsed.drop);
    return c.json({ drop: parsed.drop }, 201);
  });

  app.put("/admin/drops/:id", async (c) => {
    if (!isAdmin(c)) return c.json({ error: "unauthorized" }, 401);
    const existing = await store.getDrop(c.req.param("id"));
    if (!existing) return c.json({ error: "not_found" }, 404);
    const parsed = parseDrop(await c.req.json().catch(() => null), config.linkHosts, now(), existing);
    if (!parsed.ok) return c.json({ error: "invalid_drop", message: parsed.error }, 400);
    await store.putDrop(parsed.drop);
    return c.json({ drop: parsed.drop });
  });

  app.delete("/admin/drops/:id", async (c) => {
    if (!isAdmin(c)) return c.json({ error: "unauthorized" }, 401);
    await store.deleteDrop(c.req.param("id"));
    return c.json({ ok: true });
  });

  // Who a push would reach right now. People whose access hasn't been checked in a
  // day are re-checked first, so someone who cancelled doesn't keep getting alerts.
  const PUSH_RECHECK_MS = 24 * 60 * 60 * 1000;
  async function pushTargets(audience: Parameters<typeof inAudience>[1]): Promise<string[]> {
    const tokens = await store.listPushTokens();
    const accessByEmail = new Map<string, Awaited<ReturnType<typeof store.getMember>>>();
    for (const address of new Set(tokens.map((t) => t.email))) {
      let member = await store.getMember(address);
      if (member && now() - member.checkedAt > PUSH_RECHECK_MS) {
        try {
          member = { email: address, access: await refreshAccess(address), checkedAt: now() };
        } catch {
          // Loop is down: go with what we last knew.
        }
      }
      accessByEmail.set(address, member);
    }
    return tokens.filter((t) => inAudience(accessByEmail.get(t.email)?.access, audience)).map((t) => t.token);
  }

  // Send a push to members. "preview: true" only counts the phones, so the admin sees the number before sending.
  app.post("/admin/push", async (c) => {
    if (!isAdmin(c)) return c.json({ error: "unauthorized" }, 401);
    const raw = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    const parsed = parsePush(raw);
    if (!parsed.ok) return c.json({ error: "invalid_push", message: parsed.error }, 400);
    const targets = await pushTargets(parsed.audience);
    if (raw?.preview === true) return c.json({ phones: targets.length });
    const result = await deps.push.send(targets, parsed.message);
    for (const token of result.dead) await store.deletePushToken(token);
    console.log(`Push sent: ${result.sent} ok, ${result.failed} failed, ${result.dead.length} dead tokens removed.`);
    return c.json({ phones: targets.length, sent: result.sent, failed: result.failed });
  });

  // Loop calls this when a subscription is paused, resumed or cancelled.
  // We don't trust the payload for the decision: it only tells us whose
  // access to re-check with Loop.
  app.post("/webhooks/loop", async (c) => {
    const secret = config.loop.webhookSecret;
    const given = c.req.header(config.loop.webhookSecretHeader) ?? "";
    if (!secret || !safeEqual(secret, given)) return c.json({ error: "unauthorized" }, 401);

    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    const customer = (body?.customer ?? {}) as Record<string, unknown>;
    const raw = body?.email ?? customer.email;
    const address = normalizeEmail(typeof raw === "string" ? raw : "");
    if (!isValidEmail(address)) return c.json({ ok: true, ignored: "no_email" });

    try {
      await refreshAccess(address);
    } catch (err) {
      console.error("Loop lookup failed during webhook:", err);
      return c.json({ error: "subscription_check_unavailable" }, 503);
    }
    return c.json({ ok: true });
  });

  return app;
}
