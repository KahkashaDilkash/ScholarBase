import { User as SupabaseUser } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { cache } from 'react'
import prisma from '@/lib/db'
import { verifyUserFromCookies } from '@/lib/supabase-jwt'

import { createClient } from '@/utils/supabase/server'

export const getCurrentUser = cache(async (): Promise<SupabaseUser | null> => {
    try {
        const cookieStore = await cookies()
        const cookieList = cookieStore.getAll()
        const localUser = await verifyUserFromCookies(cookieList)
        if (localUser) {
            return localUser
        }
    } catch {
        // In environments where cookies() throws or verification errors, fall through to GoTrue client.
    }

    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()

    return user
})

export async function requireCurrentUser(message = 'Please log in to continue.'): Promise<SupabaseUser> {
    void message
    const user = await getCurrentUser()

    if (!user) {
        redirect('/login')
    }

    return user
}

/**
 * @internal ADMIN-ONLY. Do NOT use in user-facing server actions — use
 * `getActiveUser` and return `{ success: false, message }` when
 * `auth.frozen` is true. A throw here surfaces as an unhandled server-action
 * error (see Sentry SCHOLARBASE-H).
 *
 * Same as requireCurrentUser, but additionally rejects accounts that have
 * been frozen by moderation (`user.isFrozen === true`) by THROWING.
 *
 * Prefer `getActiveUser` for any user-facing server action (create / edit /
 * delete): a thrown error here surfaces as an unhandled server-action crash
 * and a redacted generic toast. Reserve this for paths where a hard failure
 * is intended (e.g. admin-only moderation).
 *
 * Do NOT use this for remedy / private-state paths: appeals
 * (`submitAppeal`), notification reads (`markNotificationRead`,
 * `markAllNotificationsRead`) and freeze-context reads use
 * `requireCurrentUser` + an explicit `isDeleted` check so frozen owners can
 * still see why they were frozen and appeal.
 */
export async function requireActiveUser(message = 'Please log in to continue.'): Promise<SupabaseUser> {
    const user = await requireCurrentUser(message)

    const dbUser = await prisma.user.findUnique({
        where: { id: user.id },
        select: { isFrozen: true, isDeleted: true },
    })

    if (dbUser?.isDeleted) {
        throw new Error(
            'ACCOUNT_DELETED: This account has been deleted and this action is disabled.',
        )
    }

    if (dbUser?.isFrozen) {
        throw new Error(
            'ACCOUNT_FROZEN: Your account is frozen and this action is disabled.',
        )
    }

    return user
}

/**
 * Human-readable reason returned to clients when a frozen account attempts a
 * restricted action. Kept as a single source of truth so the message shown in
 * the UI toast always matches what the server rejects.
 */
export const FROZEN_ACTION_MESSAGE =
    'Your account is frozen. You are restricted from posting, commenting, voting, and reporting.'

export type ActiveUserResult =
    | { frozen: false; user: SupabaseUser }
    | { frozen: true; message: string }

/**
 * Graceful variant of `requireActiveUser` for the most interactive mutation
 * entry points (e.g. creating posts / comments). Instead of throwing a hard
 * error when the account is frozen — which today surfaces as a React "Server
 * Components render error" crash toast or a generic fallback — it returns a
 * standardized `{ frozen: true, message }` payload the caller forwards to the
 * client as a plain `{ success: false, message }` result.
 *
 * Any other authorization failure (logged out) still redirects as usual via
 * `requireCurrentUser`.
 */
export async function getActiveUser(
    message = 'Please log in to continue.',
): Promise<ActiveUserResult> {
    const user = await requireCurrentUser(message)

    const dbUser = await prisma.user.findUnique({
        where: { id: user.id },
        select: { isFrozen: true, isDeleted: true },
    })

    if (dbUser?.isDeleted) {
        return { frozen: true, message: 'This account has been deleted.' }
    }

    if (dbUser?.isFrozen) {
        return { frozen: true, message: FROZEN_ACTION_MESSAGE }
    }

    return { frozen: false, user }
}

/**
 * API-route variant of `getActiveUser` that never calls `redirect()`.
 * Returns a `{ ok: false, status, error }` result so routes can return a clean
 * `401` or `403` JSON response while sharing one frozen/deleted check.
 */
export async function getApiActiveUser(
    unauthorizedMessage = 'Unauthorized',
): Promise<
    | { ok: true; user: SupabaseUser }
    | { ok: false; status: 401 | 403; error: string }
> {
    const user = await getCurrentUser()
    if (!user) {
        return { ok: false, status: 401, error: unauthorizedMessage }
    }

    const dbUser = await prisma.user.findUnique({
        where: { id: user.id },
        select: { isFrozen: true, isDeleted: true },
    })
    if (dbUser?.isDeleted || dbUser?.isFrozen) {
        return { ok: false, status: 403, error: 'Account restricted.' }
    }

    return { ok: true, user }
}

export const isUserAdmin = cache(async (userId: string): Promise<boolean> => {
    const dbUser = await prisma.user.findUnique({
        where: { id: userId },
        select: { isAdmin: true },
    })
    return dbUser?.isAdmin ?? false
})

/**
 * Checks if a user is authorized to modify a resource.
 * Returns true if the user is the owner OR an admin.
 */
export async function isAuthorizedOrAdmin(resourceAuthorId: string, userId: string): Promise<boolean> {
    if (resourceAuthorId === userId) return true
    return isUserAdmin(userId)
}

export async function requireAdmin(message = 'Please log in to continue.'): Promise<SupabaseUser> {
    const user = await requireCurrentUser(message)
    const dbUser = await prisma.user.findUnique({
        where: { id: user.id },
        select: { isAdmin: true },
    })
    if (!dbUser?.isAdmin) {
        throw new Error('Not authorized. Admin access required.')
    }
    return user
}
