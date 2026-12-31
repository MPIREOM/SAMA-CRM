-- 0033: photos guests send on WhatsApp are kept beside the ones staff send.
--
-- Same private bucket as 0027, still without a policy: only the server reaches
-- the files. A guest's photo comes as WhatsApp delivers it, so PNG is allowed
-- next to JPEG and the limit is WhatsApp's own 5 MB. Additive: the app before
-- this change works with it too. Apply it BEFORE deploying.
update storage.buckets
  set file_size_limit = 5242880,
      allowed_mime_types = array['image/jpeg', 'image/png']
  where id = 'chat-photos';
