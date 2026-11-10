-- Log of contact forms sent to Discord through the discord-form function.
-- Used to rate limit sending. Only the function (service role) reads or
-- writes it: row level security is on and there are no policies, so the
-- website and anonymous visitors cannot see or change it.
CREATE TABLE IF NOT EXISTS public.trx_form_sends (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('peticiones', 'reportes', 'sugerencias', 'contacto')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS trx_form_sends_user_time ON public.trx_form_sends (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS trx_form_sends_time ON public.trx_form_sends (created_at DESC);

ALTER TABLE public.trx_form_sends ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.trx_form_sends FROM anon, authenticated;
