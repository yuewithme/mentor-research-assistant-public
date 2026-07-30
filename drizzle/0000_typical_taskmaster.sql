CREATE TABLE `analysis_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`job_type` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`progress_current` integer DEFAULT 0 NOT NULL,
	`progress_total` integer DEFAULT 1 NOT NULL,
	`attempt_count` integer DEFAULT 0 NOT NULL,
	`last_error` text,
	`started_at` text,
	`finished_at` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `analysis_jobs_entity_idx` ON `analysis_jobs` (`entity_type`,`entity_id`);--> statement-breakpoint
CREATE INDEX `analysis_jobs_status_idx` ON `analysis_jobs` (`status`);--> statement-breakpoint
CREATE TABLE `evidence` (
	`id` text PRIMARY KEY NOT NULL,
	`paper_reading_id` text NOT NULL,
	`claim_type` text NOT NULL,
	`claim_text` text NOT NULL,
	`page_number` integer NOT NULL,
	`section` text NOT NULL,
	`locator` text DEFAULT '' NOT NULL,
	`evidence_excerpt` text NOT NULL,
	`confidence` integer NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`paper_reading_id`) REFERENCES `paper_readings`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `evidence_reading_idx` ON `evidence` (`paper_reading_id`);--> statement-breakpoint
CREATE TABLE `mentors` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`aliases` text DEFAULT '[]' NOT NULL,
	`institution` text NOT NULL,
	`department` text DEFAULT '' NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`homepage_url` text,
	`lab_url` text,
	`public_email` text,
	`research_keywords` text DEFAULT '[]' NOT NULL,
	`identity_status` text DEFAULT 'pending' NOT NULL,
	`identity_confidence` integer DEFAULT 0 NOT NULL,
	`profile_status` text DEFAULT 'pending' NOT NULL,
	`contact_status` text DEFAULT 'not_contacted' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `mentors_institution_idx` ON `mentors` (`institution`);--> statement-breakpoint
CREATE INDEX `mentors_identity_status_idx` ON `mentors` (`identity_status`);--> statement-breakpoint
CREATE TABLE `paper_readings` (
	`id` text PRIMARY KEY NOT NULL,
	`paper_id` text NOT NULL,
	`research_problem` text NOT NULL,
	`motivation` text NOT NULL,
	`prior_limitations` text NOT NULL,
	`method_summary` text NOT NULL,
	`experiment_summary` text NOT NULL,
	`main_results` text NOT NULL,
	`claimed_contributions` text NOT NULL,
	`assumptions` text NOT NULL,
	`limitations` text NOT NULL,
	`future_work` text NOT NULL,
	`plain_summary` text NOT NULL,
	`technical_summary` text NOT NULL,
	`uncertainties` text NOT NULL,
	`model_name` text NOT NULL,
	`prompt_version` text NOT NULL,
	`source_scope` text DEFAULT 'full_text' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`paper_id`) REFERENCES `papers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `paper_readings_paper_prompt_idx` ON `paper_readings` (`paper_id`,`prompt_version`);--> statement-breakpoint
CREATE TABLE `papers` (
	`id` text PRIMARY KEY NOT NULL,
	`mentor_id` text NOT NULL,
	`title` text NOT NULL,
	`abstract` text DEFAULT '' NOT NULL,
	`doi` text,
	`publication_year` integer,
	`venue` text DEFAULT '' NOT NULL,
	`authors` text DEFAULT '[]' NOT NULL,
	`mentor_author_position` integer,
	`mentor_identity_confidence` integer DEFAULT 0 NOT NULL,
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
CREATE INDEX `papers_mentor_idx` ON `papers` (`mentor_id`);--> statement-breakpoint
CREATE INDEX `papers_reading_status_idx` ON `papers` (`reading_status`);--> statement-breakpoint
CREATE UNIQUE INDEX `papers_mentor_doi_idx` ON `papers` (`mentor_id`,`doi`);