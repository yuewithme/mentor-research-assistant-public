CREATE TABLE `discovery_searches` (
	`id` text PRIMARY KEY NOT NULL,
	`region` text DEFAULT '' NOT NULL,
	`institution_query` text NOT NULL,
	`department_query` text DEFAULT '' NOT NULL,
	`research_keywords` text NOT NULL,
	`max_candidates` integer DEFAULT 50 NOT NULL,
	`status` text DEFAULT 'running' NOT NULL,
	`sources_queried` text DEFAULT '[]' NOT NULL,
	`source_errors` text DEFAULT '[]' NOT NULL,
	`result_count` integer DEFAULT 0 NOT NULL,
	`confirmed_count` integer DEFAULT 0 NOT NULL,
	`estimated_cost_usd_micros` integer DEFAULT 0 NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `discovery_searches_status_idx` ON `discovery_searches` (`status`);--> statement-breakpoint
CREATE INDEX `discovery_searches_created_idx` ON `discovery_searches` (`created_at`);--> statement-breakpoint
CREATE TABLE `mentor_candidates` (
	`id` text PRIMARY KEY NOT NULL,
	`search_id` text NOT NULL,
	`name` text NOT NULL,
	`normalized_name` text NOT NULL,
	`institution` text NOT NULL,
	`department` text DEFAULT '' NOT NULL,
	`research_topics` text NOT NULL,
	`openalex_id` text,
	`orcid` text,
	`works_count` integer DEFAULT 0 NOT NULL,
	`cited_by_count` integer DEFAULT 0 NOT NULL,
	`h_index` integer DEFAULT 0 NOT NULL,
	`identity_confidence` integer DEFAULT 0 NOT NULL,
	`match_score` integer DEFAULT 0 NOT NULL,
	`source_count` integer DEFAULT 1 NOT NULL,
	`sources` text NOT NULL,
	`review_status` text DEFAULT 'pending' NOT NULL,
	`mentor_id` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`search_id`) REFERENCES `discovery_searches`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`mentor_id`) REFERENCES `mentors`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `mentor_candidates_search_idx` ON `mentor_candidates` (`search_id`);--> statement-breakpoint
CREATE INDEX `mentor_candidates_review_idx` ON `mentor_candidates` (`review_status`);--> statement-breakpoint
CREATE UNIQUE INDEX `mentor_candidates_search_identity_idx` ON `mentor_candidates` (`search_id`,`normalized_name`,`institution`);