CREATE TABLE `source_records` (
	`id` text PRIMARY KEY NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`source_type` text NOT NULL,
	`source_url` text NOT NULL,
	`retrieved_at` text NOT NULL,
	`content_hash` text,
	`raw_snapshot_object_key` text,
	`reliability` integer DEFAULT 50 NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `source_records_entity_idx` ON `source_records` (`entity_type`,`entity_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `source_records_entity_url_idx` ON `source_records` (`entity_type`,`entity_id`,`source_url`);--> statement-breakpoint
DROP INDEX `papers_mentor_doi_idx`;--> statement-breakpoint
ALTER TABLE `papers` ADD `title_fingerprint` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `papers` ADD `doi_normalized` text;--> statement-breakpoint
ALTER TABLE `papers` ADD `attribution_status` text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
CREATE INDEX `papers_attribution_status_idx` ON `papers` (`attribution_status`);--> statement-breakpoint
CREATE UNIQUE INDEX `papers_mentor_title_idx` ON `papers` (`mentor_id`,`title_fingerprint`);--> statement-breakpoint
CREATE UNIQUE INDEX `papers_mentor_doi_idx` ON `papers` (`mentor_id`,`doi_normalized`);
