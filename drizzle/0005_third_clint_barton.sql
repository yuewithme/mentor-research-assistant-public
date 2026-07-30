CREATE TABLE `email_draft_revisions` (
	`id` text PRIMARY KEY NOT NULL,
	`draft_id` text NOT NULL,
	`revision_number` integer NOT NULL,
	`subject` text NOT NULL,
	`body` text NOT NULL,
	`edited_by` text NOT NULL,
	`change_note` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`draft_id`) REFERENCES `email_drafts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `email_draft_revisions_draft_idx` ON `email_draft_revisions` (`draft_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `email_draft_revisions_number_idx` ON `email_draft_revisions` (`draft_id`,`revision_number`);--> statement-breakpoint
CREATE TABLE `email_drafts` (
	`id` text PRIMARY KEY NOT NULL,
	`mentor_id` text NOT NULL,
	`question_id` text NOT NULL,
	`user_profile_id` text NOT NULL,
	`template_id` text NOT NULL,
	`subject` text NOT NULL,
	`body` text NOT NULL,
	`sentence_bases` text NOT NULL,
	`factual_warnings` text NOT NULL,
	`first_person_warnings` text NOT NULL,
	`review_status` text DEFAULT 'draft' NOT NULL,
	`contact_status` text DEFAULT 'not_contacted' NOT NULL,
	`model_name` text NOT NULL,
	`prompt_version` text NOT NULL,
	`generation_version` integer DEFAULT 1 NOT NULL,
	`input_tokens` integer DEFAULT 0 NOT NULL,
	`output_tokens` integer DEFAULT 0 NOT NULL,
	`total_tokens` integer DEFAULT 0 NOT NULL,
	`reviewed_at` text,
	`manually_sent_at` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`mentor_id`) REFERENCES `mentors`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`question_id`) REFERENCES `questions`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_profile_id`) REFERENCES `user_profiles`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`template_id`) REFERENCES `email_templates`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `email_drafts_mentor_idx` ON `email_drafts` (`mentor_id`);--> statement-breakpoint
CREATE INDEX `email_drafts_review_idx` ON `email_drafts` (`review_status`);--> statement-breakpoint
CREATE INDEX `email_drafts_contact_idx` ON `email_drafts` (`contact_status`);--> statement-breakpoint
CREATE TABLE `email_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`language` text DEFAULT 'zh-CN' NOT NULL,
	`subject_instructions` text NOT NULL,
	`body_instructions` text NOT NULL,
	`is_default` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE `user_profiles` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`current_role` text DEFAULT '' NOT NULL,
	`learning_goals` text DEFAULT '' NOT NULL,
	`research_interests` text DEFAULT '[]' NOT NULL,
	`skills` text DEFAULT '[]' NOT NULL,
	`projects` text DEFAULT '[]' NOT NULL,
	`weekly_time_commitment` text DEFAULT '' NOT NULL,
	`portfolio_links` text DEFAULT '[]' NOT NULL,
	`collaboration_preferences` text DEFAULT '' NOT NULL,
	`constraints` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
