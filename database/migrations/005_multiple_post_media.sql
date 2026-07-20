-- Preserve existing post pictures while allowing an ordered gallery per post.
ALTER TABLE post_media DROP CONSTRAINT post_media_pkey;

ALTER TABLE post_media
  ADD COLUMN id UUID NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN sort_order SMALLINT NOT NULL DEFAULT 0;

ALTER TABLE post_media ADD CONSTRAINT post_media_pkey PRIMARY KEY (id);
ALTER TABLE post_media ADD CONSTRAINT post_media_post_order_unique UNIQUE (post_id, sort_order);
CREATE INDEX post_media_post_id_sort_order_idx ON post_media(post_id, sort_order);

