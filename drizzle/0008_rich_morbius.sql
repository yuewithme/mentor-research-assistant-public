ALTER TABLE `mentor_candidates` ADD `source_quality_score` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `mentor_candidates` ADD `identity_conflicts` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `source_records` ADD `source_external_id` text;--> statement-breakpoint
ALTER TABLE `source_records` ADD `quality_factors` text DEFAULT '[]' NOT NULL;