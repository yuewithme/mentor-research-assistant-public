CREATE TABLE `paper_documents` (
	`id` text PRIMARY KEY NOT NULL,
	`paper_id` text NOT NULL,
	`object_key` text NOT NULL,
	`file_name` text NOT NULL,
	`mime_type` text DEFAULT 'application/pdf' NOT NULL,
	`size_bytes` integer NOT NULL,
	`sha256` text NOT NULL,
	`page_count` integer NOT NULL,
	`version_number` integer DEFAULT 1 NOT NULL,
	`is_current` integer DEFAULT true NOT NULL,
	`uploaded_at` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`paper_id`) REFERENCES `papers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `paper_documents_paper_idx` ON `paper_documents` (`paper_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `paper_documents_sha_idx` ON `paper_documents` (`paper_id`,`sha256`);--> statement-breakpoint
ALTER TABLE `analysis_jobs` ADD `input_tokens` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `analysis_jobs` ADD `output_tokens` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `analysis_jobs` ADD `total_tokens` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_papers` (
	`id` text PRIMARY KEY NOT NULL,
	`mentor_id` text NOT NULL,
	`title` text NOT NULL,
	`title_fingerprint` text DEFAULT '' NOT NULL,
	`abstract` text DEFAULT '' NOT NULL,
	`doi` text,
	`doi_normalized` text,
	`publication_year` integer,
	`venue` text DEFAULT '' NOT NULL,
	`authors` text DEFAULT '[]' NOT NULL,
	`mentor_author_position` integer,
	`mentor_identity_confidence` integer DEFAULT 0 NOT NULL,
	`attribution_status` text DEFAULT 'pending' NOT NULL,
	`canonical_paper_id` text,
	`version_type` text DEFAULT 'unknown' NOT NULL,
	`source_url` text,
	`full_text_status` text DEFAULT 'unknown' NOT NULL,
	`full_text_object_key` text,
	`parse_status` text DEFAULT 'pending' NOT NULL,
	`reading_status` text DEFAULT 'pending' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`mentor_id`) REFERENCES `mentors`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_papers`("id", "mentor_id", "title", "title_fingerprint", "abstract", "doi", "doi_normalized", "publication_year", "venue", "authors", "mentor_author_position", "mentor_identity_confidence", "attribution_status", "canonical_paper_id", "version_type", "source_url", "full_text_status", "full_text_object_key", "parse_status", "reading_status", "created_at", "updated_at") SELECT "id", "mentor_id", "title", "title_fingerprint", "abstract", "doi", "doi_normalized", "publication_year", "venue", "authors", "mentor_author_position", "mentor_identity_confidence", "attribution_status", "canonical_paper_id", "version_type", "source_url", "full_text_status", "full_text_object_key", "parse_status", "reading_status", "created_at", "updated_at" FROM `papers`;--> statement-breakpoint
DROP TABLE `papers`;--> statement-breakpoint
ALTER TABLE `__new_papers` RENAME TO `papers`;--> statement-breakpoint
CREATE INDEX `papers_mentor_idx` ON `papers` (`mentor_id`);--> statement-breakpoint
CREATE INDEX `papers_reading_status_idx` ON `papers` (`reading_status`);--> statement-breakpoint
CREATE INDEX `papers_attribution_status_idx` ON `papers` (`attribution_status`);--> statement-breakpoint
CREATE UNIQUE INDEX `papers_mentor_doi_idx` ON `papers` (`mentor_id`,`doi_normalized`);--> statement-breakpoint
CREATE UNIQUE INDEX `papers_mentor_title_idx` ON `papers` (`mentor_id`,`title_fingerprint`);--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
ALTER TABLE `paper_readings` ADD `input_tokens` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `paper_readings` ADD `output_tokens` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `paper_readings` ADD `total_tokens` integer DEFAULT 0 NOT NULL;
