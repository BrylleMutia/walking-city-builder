-- news_push enabled pg_net without a schema, so the extension was registered in
-- `public` (advisor 0014). pg_net can't be relocated, so reinstall it into
-- `extensions`. Its functions and queue live in the `net` schema either way, so
-- broadcast_news (which calls net.http_post) is unaffected; only the queue and
-- the stored responses of earlier requests are dropped.
drop extension if exists pg_net;
create extension pg_net with schema extensions;
