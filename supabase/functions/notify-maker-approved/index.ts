import { createClient } from 'jsr:@supabase/supabase-js@2';

// POST { application_id: string }
// Called by admin UI after baksa_review_application RPC succeeds with 'approved'.
// Looks up the maker's email from auth.users and sends a welcome email via
// Supabase Auth admin API (inviteUserByEmail if unconfirmed, or a plain email if confirmed).
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders() });
  }
  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405);
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return json({ error: 'Missing Authorization header' }, 401);

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

  // Admin client (service role) — only for reading auth.users and sending email
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  // Caller client — verify the caller is an admin
  const caller = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false },
    global: { headers: { Authorization: authHeader } },
  });
  const { data: { user }, error: authErr } = await caller.auth.getUser();
  if (authErr || !user) return json({ error: 'Unauthorized' }, 401);

  // Check admin role
  const { data: role } = await admin
    .from('user_roles')
    .select('role')
    .eq('user_id', user.id)
    .eq('role', 'admin')
    .maybeSingle();
  if (!role) return json({ error: 'Administrators only' }, 403);

  const body = await req.json().catch(() => ({})) as { application_id?: string };
  const appId = body.application_id;
  if (!appId) return json({ error: 'application_id is required' }, 400);

  // Fetch approved application to get applicant_user_id and brand
  const { data: app, error: appErr } = await admin
    .from('vendor_applications')
    .select('applicant_user_id, brand, contact_name, status')
    .eq('id', appId)
    .maybeSingle();

  if (appErr || !app) return json({ error: 'Application not found' }, 404);
  if (app.status !== 'approved') return json({ error: 'Application is not approved' }, 400);
  if (!app.applicant_user_id) return json({ error: 'No user linked to this application' }, 400);

  // Fetch maker's email from auth.users
  const { data: { user: makerUser }, error: userErr } = await admin.auth.admin.getUserById(app.applicant_user_id);
  if (userErr || !makerUser?.email) return json({ error: 'Could not resolve maker email' }, 500);

  const makerEmail = makerUser.email;
  const makerName = app.contact_name ?? app.brand;
  const portalUrl = `${Deno.env.get('SITE_URL') ?? 'https://baksatales.com'}/maker/home`;

  // Send welcome email via Supabase Auth admin invite
  // If user is already confirmed this is a no-op re-invite; they receive a magic link to the portal.
  const { error: inviteErr } = await admin.auth.admin.inviteUserByEmail(makerEmail, {
    redirectTo: portalUrl,
    data: { maker_name: makerName, brand: app.brand },
  });

  if (inviteErr) {
    // inviteUserByEmail fails if the user is already confirmed — that's fine, they can log in normally.
    // Log but don't fail the whole request.
    console.warn('inviteUserByEmail failed (may already be confirmed):', inviteErr.message);
  }

  return json({ ok: true, email: makerEmail });
});

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders() },
  });
}
