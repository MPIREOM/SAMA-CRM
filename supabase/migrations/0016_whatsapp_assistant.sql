-- 0016 — WhatsApp assistant (AI replies to guests).
--
-- Additive and idempotent. The assistant's settings live in bk_settings under
-- the key 'bot' (no schema change needed for them); this migration only adds
-- the per-conversation state:
--
--   contacts.bot_paused_until   the assistant stays quiet on this conversation
--                               until then (staff replied, or it handed over).
--   contacts.bot_handoff_reason why it handed over, shown to staff in the inbox.
--   messages.sent_by            'bot' for the assistant's replies, so the inbox
--                               can label them and the daily cap can count them.

alter table public.contacts
  add column if not exists bot_paused_until timestamptz,
  add column if not exists bot_handoff_reason text;

alter table public.messages
  add column if not exists sent_by text;

create index if not exists messages_contact_sent_by_idx
  on public.messages (contact_id, sent_at desc)
  where sent_by = 'bot';
