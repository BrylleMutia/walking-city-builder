-- #124: a public bucket for brand images that emails load by URL (the auth
-- email templates' log icon at brand/email/log-icon.png). Public buckets serve
-- objects at /storage/v1/object/public/<bucket>/<path> without RLS. No policies
-- on storage.objects: players can't list, upload or change anything; the owner
-- uploads through the dashboard (or the Storage API with the service role).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('brand', 'brand', true, 262144, array['image/png', 'image/webp', 'image/jpeg'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
