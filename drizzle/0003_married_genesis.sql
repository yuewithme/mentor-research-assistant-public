CREATE TABLE `research_profiles` (
	`id` text PRIMARY KEY NOT NULL,
	`mentor_id` text NOT NULL,
	`overall_summary` text NOT NULL,
	`current_focus` text NOT NULL,
	`research_style` text NOT NULL,
	`facts` text NOT NULL,
	`analyses` text NOT NULL,
	`inferences` text NOT NULL,
	`opportunities` text NOT NULL,
	`uncertainties` text NOT NULL,
	`timeline` text NOT NULL,
	`completed_paper_count` integer NOT NULL,
	`model_name` text NOT NULL,
	`prompt_version` text NOT NULL,
	`input_tokens` integer DEFAULT 0 NOT NULL,
	`output_tokens` integer DEFAULT 0 NOT NULL,
	`total_tokens` integer DEFAULT 0 NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`mentor_id`) REFERENCES `mentors`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `research_profiles_mentor_idx` ON `research_profiles` (`mentor_id`);--> statement-breakpoint
CREATE TABLE `research_theme_papers` (
	`id` text PRIMARY KEY NOT NULL,
	`theme_id` text NOT NULL,
	`paper_id` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`theme_id`) REFERENCES `research_themes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`paper_id`) REFERENCES `papers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `research_theme_papers_theme_idx` ON `research_theme_papers` (`theme_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `research_theme_papers_unique_idx` ON `research_theme_papers` (`theme_id`,`paper_id`);--> statement-breakpoint
CREATE TABLE `research_themes` (
	`id` text PRIMARY KEY NOT NULL,
	`profile_id` text NOT NULL,
	`mentor_id` text NOT NULL,
	`name` text NOT NULL,
	`description` text NOT NULL,
	`start_year` integer NOT NULL,
	`last_active_year` integer NOT NULL,
	`trend` text NOT NULL,
	`confidence` integer NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`profile_id`) REFERENCES `research_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`mentor_id`) REFERENCES `mentors`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `research_themes_mentor_idx` ON `research_themes` (`mentor_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `research_themes_profile_name_idx` ON `research_themes` (`profile_id`,`name`);