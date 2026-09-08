import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const ALLOWED_MIME = [
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "image/jpeg",
  "image/png",
  "image/webp",
  "video/mp4",
  "video/webm",
  "audio/mpeg",
  "audio/mp4",
];
const MAX_BYTES = 200 * 1024 * 1024;

type SettingsRow = { setting_key: string; setting_value: string | null };

async function loadRewardSettings(admin: {
  from: (t: string) => {
    select: (c: string) => { in: (c: string, v: string[]) => Promise<{ data: SettingsRow[] | null }> };
  };
}) {
  const { data } = await admin
    .from("site_settings")
    .select("setting_key, setting_value")
    .in("setting_key", ["contribution_points", "points_to_naira", "withdrawal_min_points"]);
  const map = new Map((data ?? []).map((r) => [r.setting_key, Number(r.setting_value ?? 0)]));
  return {
    contributionPoints: map.get("contribution_points") || 50,
    pointsToNaira: map.get("points_to_naira") || 10,
    minPoints: map.get("withdrawal_min_points") || 500,
  };
}

/** Short-lived upload slot for a contribution file. */
export const createContributionUploadUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { fileName: string; mimeType: string; fileSize: number }) => input)
  .handler(async ({ data, context }) => {
    const { requireActiveProfile, HttpError, safeStoragePath } = await import("./guards.server");
    await requireActiveProfile(context.supabase, context.userId);
    if (!ALLOWED_MIME.includes(data.mimeType)) throw new HttpError(400, "File type not supported");
    if (!Number.isFinite(data.fileSize) || data.fileSize <= 0 || data.fileSize > MAX_BYTES)
      throw new HttpError(400, "File is too large (200 MB maximum)");

    const path = safeStoragePath(context.userId, data.fileName);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: signed, error } = await supabaseAdmin.storage
      .from("contributions")
      .createSignedUploadUrl(path);
    if (error || !signed) throw new HttpError(500, "Upload unavailable");
    return { path, token: signed.token, url: signed.signedUrl };
  });

export const submitContribution = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      title: string;
      description?: string;
      contentType: string;
      storagePath?: string;
      fileName?: string;
      mimeType?: string;
      fileSize?: number;
    }) => input,
  )
  .handler(async ({ data, context }) => {
    const { requireActiveProfile, HttpError } = await import("./guards.server");
    const profile = await requireActiveProfile(context.supabase, context.userId);
    const title = data.title.trim();
    if (title.length < 3 || title.length > 200) throw new HttpError(400, "Please add a clear title");
    if (data.storagePath && !data.storagePath.startsWith(`${context.userId}/`))
      throw new HttpError(400, "Invalid file");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row, error } = await supabaseAdmin
      .from("contributions")
      .insert({
        user_id: context.userId,
        title,
        description: data.description?.slice(0, 4000) ?? null,
        content_type: data.contentType,
        storage_bucket: data.storagePath ? "contributions" : null,
        storage_path: data.storagePath ?? null,
        file_name: data.fileName ?? null,
        mime_type: data.mimeType ?? null,
        file_size: data.fileSize ?? null,
      })
      .select("id")
      .single();
    if (error) throw new HttpError(500, "Could not submit your contribution");

    const { data: admins } = await supabaseAdmin
      .from("profiles")
      .select("id")
      .eq("role", "admin")
      .eq("status", "active");
    if (admins?.length) {
      await supabaseAdmin.from("notifications").insert(
        admins.map((a: { id: string }) => ({
          user_id: a.id,
          title: "New contribution submitted",
          message: `${profile.full_name} submitted "${title}" for review.`,
          type: "contribution",
        })),
      );
    }
    return { id: row.id as string };
  });

export const listMyContributions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase
      .from("contributions")
      .select("id, title, content_type, status, points_awarded, admin_note, created_at")
      .eq("user_id", context.userId)
      .order("created_at", { ascending: false })
      .limit(50);
    return data ?? [];
  });

/** Rewards dashboard: balance plus what it is worth. */
export const getMyRewards = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { requireActiveProfile } = await import("./guards.server");
    await requireActiveProfile(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const settings = await loadRewardSettings(supabaseAdmin as any);
    const { data: account } = await supabaseAdmin
      .from("reward_accounts")
      .select("points_balance, points_earned")
      .eq("user_id", context.userId)
      .maybeSingle();
    const { data: pending } = await supabaseAdmin
      .from("withdrawal_requests")
      .select("id, points, amount_naira, status, created_at")
      .eq("user_id", context.userId)
      .order("created_at", { ascending: false })
      .limit(20);
    const balance = (account?.points_balance as number | undefined) ?? 0;
    return {
      balance,
      earned: (account?.points_earned as number | undefined) ?? 0,
      naira: balance * settings.pointsToNaira,
      rate: settings.pointsToNaira,
      minPoints: settings.minPoints,
      withdrawals: pending ?? [],
    };
  });

export const requestWithdrawal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: { bankName: string; accountNumber: string; accountName: string; points: number }) => input,
  )
  .handler(async ({ data, context }) => {
    const { requireActiveProfile, HttpError } = await import("./guards.server");
    const profile = await requireActiveProfile(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const settings = await loadRewardSettings(supabaseAdmin as any);

    const bankName = data.bankName.trim();
    const accountName = data.accountName.trim();
    const accountNumber = data.accountNumber.replace(/\s/g, "");
    if (!bankName || !accountName) throw new HttpError(400, "Bank details are incomplete");
    if (!/^\d{10}$/.test(accountNumber)) throw new HttpError(400, "Account number must be 10 digits");

    const points = Math.floor(data.points);
    if (!Number.isFinite(points) || points < settings.minPoints)
      throw new HttpError(400, `Minimum withdrawal is ${settings.minPoints} points`);

    const { data: account } = await supabaseAdmin
      .from("reward_accounts")
      .select("points_balance")
      .eq("user_id", context.userId)
      .maybeSingle();
    const balance = (account?.points_balance as number | undefined) ?? 0;
    if (points > balance) throw new HttpError(400, "You don't have that many points");

    const { data: openRequest } = await supabaseAdmin
      .from("withdrawal_requests")
      .select("id")
      .eq("user_id", context.userId)
      .eq("status", "pending")
      .maybeSingle();
    if (openRequest) throw new HttpError(400, "You already have a withdrawal awaiting review");

    const { error } = await supabaseAdmin.from("withdrawal_requests").insert({
      user_id: context.userId,
      points,
      amount_naira: points * settings.pointsToNaira,
      bank_name: bankName,
      account_number: accountNumber,
      account_name: accountName,
    });
    if (error) throw new HttpError(500, "Could not submit your withdrawal");

    await supabaseAdmin
      .from("reward_accounts")
      .update({ points_balance: balance - points })
      .eq("user_id", context.userId);

    const { data: admins } = await supabaseAdmin
      .from("profiles")
      .select("id")
      .eq("role", "admin")
      .eq("status", "active");
    if (admins?.length) {
      await supabaseAdmin.from("notifications").insert(
        admins.map((a: { id: string }) => ({
          user_id: a.id,
          title: "New withdrawal request",
          message: `${profile.full_name} requested a payout of ${points} points.`,
          type: "withdrawal",
        })),
      );
    }
    return { ok: true as const };
  });

/* ---------------- Admin ---------------- */

export const adminListContributions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { status?: string }) => input)
  .handler(async ({ data, context }) => {
    const { requireAdmin } = await import("./guards.server");
    await requireAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let query = supabaseAdmin
      .from("contributions")
      .select(
        "id, title, description, content_type, status, points_awarded, file_name, storage_path, created_at, profiles:user_id(full_name, email)",
      )
      .order("created_at", { ascending: false })
      .limit(100);
    if (data.status && data.status !== "all") query = query.eq("status", data.status);
    const { data: rows } = await query;
    return rows ?? [];
  });

export const adminReviewContribution = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: { id: string; approve: boolean; points?: number; note?: string }) => input,
  )
  .handler(async ({ data, context }) => {
    const { requireAdmin, assertUuid, HttpError, logAudit } = await import("./guards.server");
    const admin = await requireAdmin(context.supabase, context.userId);
    assertUuid(data.id, "contribution id");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const settings = await loadRewardSettings(supabaseAdmin as any);

    const { data: row } = await supabaseAdmin
      .from("contributions")
      .select("id, user_id, title, status")
      .eq("id", data.id)
      .maybeSingle();
    if (!row) throw new HttpError(404, "Not found");
    if (row.status !== "pending") throw new HttpError(400, "Already reviewed");

    const points = data.approve
      ? Math.max(0, Math.floor(data.points ?? settings.contributionPoints))
      : 0;

    await supabaseAdmin
      .from("contributions")
      .update({
        status: data.approve ? "approved" : "rejected",
        points_awarded: points,
        admin_note: data.note?.slice(0, 1000) ?? null,
        reviewed_by: context.userId,
        reviewed_at: new Date().toISOString(),
      })
      .eq("id", data.id);

    if (data.approve && points > 0) {
      const { data: account } = await supabaseAdmin
        .from("reward_accounts")
        .select("points_balance, points_earned")
        .eq("user_id", row.user_id)
        .maybeSingle();
      if (account) {
        await supabaseAdmin
          .from("reward_accounts")
          .update({
            points_balance: (account.points_balance as number) + points,
            points_earned: (account.points_earned as number) + points,
          })
          .eq("user_id", row.user_id);
      } else {
        await supabaseAdmin
          .from("reward_accounts")
          .insert({ user_id: row.user_id, points_balance: points, points_earned: points });
      }
    }

    await supabaseAdmin.from("notifications").insert({
      user_id: row.user_id,
      title: data.approve ? "Contribution approved" : "Contribution not accepted",
      message: data.approve
        ? `"${row.title}" was approved and earned you ${points} points.`
        : `"${row.title}" was not accepted. ${data.note ?? ""}`.trim(),
      type: "contribution",
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await logAudit(supabaseAdmin as any, admin.id, data.approve ? "contribution_approved" : "contribution_rejected", "contribution", data.id, { points });
    return { ok: true as const };
  });

export const adminGetContributionFileUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string }) => input)
  .handler(async ({ data, context }) => {
    const { requireAdmin, assertUuid } = await import("./guards.server");
    await requireAdmin(context.supabase, context.userId);
    assertUuid(data.id, "contribution id");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row } = await supabaseAdmin
      .from("contributions")
      .select("storage_path")
      .eq("id", data.id)
      .maybeSingle();
    if (!row?.storage_path) return { url: null };
    const { data: signed } = await supabaseAdmin.storage
      .from("contributions")
      .createSignedUrl(row.storage_path as string, 600);
    return { url: signed?.signedUrl ?? null };
  });

export const adminListWithdrawals = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { status?: string }) => input)
  .handler(async ({ data, context }) => {
    const { requireAdmin } = await import("./guards.server");
    await requireAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let query = supabaseAdmin
      .from("withdrawal_requests")
      .select(
        "id, points, amount_naira, bank_name, account_number, account_name, status, admin_note, created_at, profiles:user_id(full_name, email)",
      )
      .order("created_at", { ascending: false })
      .limit(100);
    if (data.status && data.status !== "all") query = query.eq("status", data.status);
    const { data: rows } = await query;
    return rows ?? [];
  });

export const adminReviewWithdrawal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string; action: "paid" | "rejected"; note?: string }) => input)
  .handler(async ({ data, context }) => {
    const { requireAdmin, assertUuid, HttpError, logAudit } = await import("./guards.server");
    const admin = await requireAdmin(context.supabase, context.userId);
    assertUuid(data.id, "withdrawal id");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row } = await supabaseAdmin
      .from("withdrawal_requests")
      .select("id, user_id, points, status")
      .eq("id", data.id)
      .maybeSingle();
    if (!row) throw new HttpError(404, "Not found");
    if (row.status !== "pending") throw new HttpError(400, "Already reviewed");

    await supabaseAdmin
      .from("withdrawal_requests")
      .update({
        status: data.action,
        admin_note: data.note?.slice(0, 1000) ?? null,
        reviewed_by: context.userId,
        reviewed_at: new Date().toISOString(),
      })
      .eq("id", data.id);

    if (data.action === "rejected") {
      const { data: account } = await supabaseAdmin
        .from("reward_accounts")
        .select("points_balance")
        .eq("user_id", row.user_id)
        .maybeSingle();
      await supabaseAdmin
        .from("reward_accounts")
        .update({ points_balance: ((account?.points_balance as number) ?? 0) + (row.points as number) })
        .eq("user_id", row.user_id);
    }

    await supabaseAdmin.from("notifications").insert({
      user_id: row.user_id,
      title: data.action === "paid" ? "Withdrawal paid" : "Withdrawal declined",
      message:
        data.action === "paid"
          ? "Your payout has been marked as paid."
          : `Your withdrawal was declined and your points were returned. ${data.note ?? ""}`.trim(),
      type: "withdrawal",
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await logAudit(supabaseAdmin as any, admin.id, `withdrawal_${data.action}`, "withdrawal", data.id, {});
    return { ok: true as const };
  });
