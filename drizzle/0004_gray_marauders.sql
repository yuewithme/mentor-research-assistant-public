CREATE TABLE `questions` (
	`id` text PRIMARY KEY NOT NULL,
	`mentor_id` text NOT NULL,
	`question_type` text NOT NULL,
	`question_text` text NOT NULL,
	`initial_reasoning` text NOT NULL,
	`source_paper_ids` text NOT NULL,
	`evidence_ids` text NOT NULL,
	`answer_status` text NOT NULL,
	`already_answered_evidence_ids` text NOT NULL,
	`already_answered_risk` integer NOT NULL,
	`understanding_error_risk` integer NOT NULL,
	`answer_effort` text NOT NULL,
	`first_email_score` integer NOT NULL,
	`review_status` text DEFAULT 'pending' NOT NULL,
	`user_edited_text` text,
	`selected_for_email` integer DEFAULT false NOT NULL,
	`model_name` text NOT NULL,
	`prompt_version` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`mentor_id`) REFERENCES `mentors`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `questions_mentor_idx` ON `questions` (`mentor_id`);--> statement-breakpoint
CREATE INDEX `questions_review_idx` ON `questions` (`review_status`);--> statement-breakpoint
CREATE INDEX `questions_email_score_idx` ON `questions` (`first_email_score`);