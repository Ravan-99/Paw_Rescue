-- PawRescue Demo Seed Data (Dhaka)
-- Idempotent: safe to run multiple times. All demo reports are clearly labelled [Demo].

-- 1. Demo Reports across Pending, Accepted, In Progress, and Rescued
INSERT INTO public.reports (
  id,
  reporter_id,
  description,
  species,
  condition,
  severity,
  ai_confidence,
  is_ai_suggestion,
  ai_rescue_brief,
  location,
  address_label,
  status,
  alert_radius_km,
  created_at,
  updated_at
)
VALUES
  (
    '11111111-1111-4111-8111-111111111101',
    NULL,
    '[Demo] Injured stray dog limping near Dhanmondi 27 road median, possible hind leg fracture.',
    'dog',
    'injured',
    0.85,
    0.92,
    true,
    '{
      "species": "dog",
      "condition": "injured",
      "severity": 0.85,
      "summary": "Adult street dog with suspected right hind-limb trauma near busy road.",
      "immediate_first_aid": [
        "Approach slowly from the side and avoid sudden hand movements.",
        "Check for active bleeding; apply gentle pressure with clean gauze if needed.",
        "Keep the animal still and warm until splinting or transport."
      ],
      "safety_precautions": [
        "Use a soft cloth muzzle only if the dog shows no respiratory distress.",
        "Watch for oncoming traffic along Dhanmondi 27."
      ],
      "recommended_equipment": ["Slip lead", "Thick towel or blanket", "Cardboard/rigid stretcher"],
      "transport_notes": "Immobilize hind leg during transport to nearest vet clinic."
    }'::jsonb,
    ST_SetSRID(ST_MakePoint(90.3761, 23.7519), 4326)::geography,
    'Dhanmondi 27, Dhaka',
    'Pending',
    5.0,
    now() - interval '25 minutes',
    now() - interval '25 minutes'
  ),
  (
    '11111111-1111-4111-8111-111111111102',
    NULL,
    '[Demo] Dehydrated kitten huddled near Gulshan 2 market alley, showing signs of respiratory distress.',
    'cat',
    'sick',
    0.65,
    0.88,
    true,
    '{
      "species": "cat",
      "condition": "sick",
      "severity": 0.65,
      "summary": "Young kitten appearing lethargic with ocular/nasal discharge.",
      "immediate_first_aid": [
        "Gently place kitten in a ventilated carrier lined with a warm cloth.",
        "Offer small drops of clean water only if alert and able to swallow."
      ],
      "safety_precautions": [
        "Wear light handling gloves to prevent scratches.",
        "Isolate from other cats due to possible upper respiratory infection."
      ],
      "recommended_equipment": ["Ventilated cat carrier", "Warm fleece towel", "Disposable gloves"],
      "transport_notes": "Keep carrier covered to reduce stress during transit."
    }'::jsonb,
    ST_SetSRID(ST_MakePoint(90.4143, 23.7949), 4326)::geography,
    'Gulshan 2 Circle, Dhaka',
    'Accepted',
    5.0,
    now() - interval '2 hours',
    now() - interval '90 minutes'
  ),
  (
    '11111111-1111-4111-8111-111111111103',
    NULL,
    '[Demo] Young kite entangled in kite string on low tree branch along Banani Road 11.',
    'bird',
    'needs_assistance',
    0.55,
    0.81,
    true,
    '{
      "species": "bird",
      "condition": "needs_assistance",
      "severity": 0.55,
      "summary": "Raptor with wing entangled in synthetic string; unable to fly.",
      "immediate_first_aid": [
        "Drape a breathable dark cloth over the head and wings to calm the bird.",
        "Carefully cut away taut string with blunt-tip scissors without pulling feathers."
      ],
      "safety_precautions": [
        "Wear thick leather gloves; raptors defend with talons.",
        "Avoid twisting the wing joint while untangling."
      ],
      "recommended_equipment": ["Leather gloves", "Blunt-tip shears", "Breathable cardboard box with air holes"],
      "transport_notes": "Transport upright in a dark, quiet box to a wildlife vet."
    }'::jsonb,
    ST_SetSRID(ST_MakePoint(90.4066, 23.7937), 4326)::geography,
    'Banani Road 11, Dhaka',
    'In Progress',
    5.0,
    now() - interval '4 hours',
    now() - interval '1 hour'
  ),
  (
    '11111111-1111-4111-8111-111111111104',
    NULL,
    '[Demo] Abandoned puppy found in cardboard box outside Uttara Sector 7 park gate; safely picked up.',
    'dog',
    'abandoned',
    0.40,
    0.90,
    true,
    '{
      "species": "dog",
      "condition": "abandoned",
      "severity": 0.40,
      "summary": "Uninjured young puppy requiring warmth, hydration, and foster intake.",
      "immediate_first_aid": [
        "Check body temperature and keep warm with a dry blanket.",
        "Provide clean water and age-appropriate soft food."
      ],
      "safety_precautions": [
        "Keep away from unvaccinated street animals until vet check."
      ],
      "recommended_equipment": ["Small pet crate", "Clean towel", "Drinking water"],
      "transport_notes": "Cleared for routine vet checkup and shelter/foster placement."
    }'::jsonb,
    ST_SetSRID(ST_MakePoint(90.3982, 23.8686), 4326)::geography,
    'Uttara Sector 7, Dhaka',
    'Rescued',
    5.0,
    now() - interval '1 day',
    now() - interval '18 hours'
  )
ON CONFLICT (id) DO NOTHING;

-- 2. Demo Status History entries
INSERT INTO public.status_history (id, report_id, old_status, new_status, changed_by, note, created_at)
VALUES
  (
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111101',
    NULL,
    'Pending',
    NULL,
    '[Demo] Initial report submission',
    now() - interval '25 minutes'
  ),
  (
    '22222222-2222-4222-8222-222222222202',
    '11111111-1111-4111-8111-111111111102',
    NULL,
    'Pending',
    NULL,
    '[Demo] Initial report submission',
    now() - interval '2 hours'
  ),
  (
    '22222222-2222-4222-8222-222222222203',
    '11111111-1111-4111-8111-111111111102',
    'Pending',
    'Accepted',
    NULL,
    '[Demo] Accepted by nearby verified volunteer',
    now() - interval '90 minutes'
  ),
  (
    '22222222-2222-4222-8222-222222222204',
    '11111111-1111-4111-8111-111111111103',
    NULL,
    'Pending',
    NULL,
    '[Demo] Initial report submission',
    now() - interval '4 hours'
  ),
  (
    '22222222-2222-4222-8222-222222222205',
    '11111111-1111-4111-8111-111111111103',
    'Pending',
    'In Progress',
    NULL,
    '[Demo] Rescue team on site',
    now() - interval '1 hour'
  ),
  (
    '22222222-2222-4222-8222-222222222206',
    '11111111-1111-4111-8111-111111111104',
    NULL,
    'Pending',
    NULL,
    '[Demo] Initial report submission',
    now() - interval '1 day'
  ),
  (
    '22222222-2222-4222-8222-222222222207',
    '11111111-1111-4111-8111-111111111104',
    'In Progress',
    'Rescued',
    NULL,
    '[Demo] Puppy safely rescued and placed in foster care',
    now() - interval '18 hours'
  )
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- 3. Promote a signed-up test user to Admin or Verified Volunteer
-- ============================================================================
-- After signing up a user in the app (or Supabase Auth Dashboard), find their UUID
-- in auth.users and run one of the blocks below in the Supabase SQL Editor:
--
-- Option A: Using the admin_set_volunteer_verification RPC (recommended):
--   SELECT * FROM public.admin_set_volunteer_verification(
--     '<USER_UUID>'::uuid,
--     true,
--     'admin'       -- or 'volunteer' / 'organization'
--   );
--
-- Option B: Direct SQL by email:
--   DO $$
--   DECLARE
--     v_uid uuid;
--     v_target_role text := 'admin'; -- change to 'volunteer' if needed
--   BEGIN
--     SELECT id INTO v_uid FROM auth.users WHERE email = 'admin@example.com';
--     IF v_uid IS NULL THEN
--       RAISE EXCEPTION 'User not found';
--     END IF;
--
--     UPDATE public.profiles
--     SET role = v_target_role, is_verified = true, updated_at = now()
--     WHERE id = v_uid;
--
--     UPDATE auth.users
--     SET raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('role', v_target_role)
--     WHERE id = v_uid;
--   END $$;
