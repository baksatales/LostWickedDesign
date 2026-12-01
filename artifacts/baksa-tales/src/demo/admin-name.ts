/** The signed-in person's first name for greetings (bug #17): their account name if set, else from their email. */
import { supabaseClient } from './live-api';

export function firstNameFrom(meta: Record<string, unknown> | undefined, email: string): string {
  const full = String(meta?.full_name ?? meta?.name ?? '').trim();
  if (full) return full.split(/\s+/)[0]!;
  const local = email.split('@')[0] ?? '';
  const word = local.split(/[._\-+\d]+/).find(w => w.length > 1) ?? '';
  return word ? word[0]!.toUpperCase() + word.slice(1).toLowerCase() : '';
}

export async function signedInFirstName(): Promise<string> {
  try {
    const sb = await supabaseClient();
    const u = sb ? (await sb.auth.getSession()).data.session?.user : undefined;
    return u ? firstNameFrom(u.user_metadata as Record<string, unknown>, u.email ?? '') : '';
  } catch { return ''; }
}
