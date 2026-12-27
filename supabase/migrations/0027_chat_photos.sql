-- 0027: photos staff send to guests from the WhatsApp inbox.
-- (0026 is taken by the ads branch.)
--
-- PRIVATE bucket, unlike wa-media and bk-room-images: a photo sent to one guest
-- can show that guest's things. No policy on purpose, so neither visitors nor
-- signed-in staff reach the files directly. The server (service role) writes
-- them, hands WhatsApp a link that expires, and shows them to signed-in staff
-- through /api/messages/photo.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-photos', 'chat-photos', false, 4194304, array['image/jpeg'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
