CREATE TABLE `app_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`level` text NOT NULL,
	`event` text NOT NULL,
	`entity_type` text,
	`entity_id` text,
	`message` text NOT NULL,
	`details` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `app_logs_level_idx` ON `app_logs` (`level`);--> statement-breakpoint
CREATE INDEX `app_logs_event_idx` ON `app_logs` (`event`);--> statement-breakpoint
CREATE INDEX `app_logs_created_idx` ON `app_logs` (`created_at`);--> statement-breakpoint
CREATE TABLE `model_calls` (
	`id` text PRIMARY KEY NOT NULL,
	`workflow` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`model_name` text NOT NULL,
	`prompt_version` text NOT NULL,
	`input_tokens` integer DEFAULT 0 NOT NULL,
	`output_tokens` integer DEFAULT 0 NOT NULL,
	`total_tokens` integer DEFAULT 0 NOT NULL,
	`estimated_cost_usd_micros` integer DEFAULT 0 NOT NULL,
	`cache_key` text,
	`cache_hit` integer DEFAULT false NOT NULL,
	`status` text NOT NULL,
	`duration_ms` integer DEFAULT 0 NOT NULL,
	`error_message` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `model_calls_workflow_idx` ON `model_calls` (`workflow`);--> statement-breakpoint
CREATE INDEX `model_calls_entity_idx` ON `model_calls` (`entity_type`,`entity_id`);--> statement-breakpoint
CREATE INDEX `model_calls_status_idx` ON `model_calls` (`status`);--> statement-breakpoint
CREATE TABLE `model_configurations` (
	`workflow` text PRIMARY KEY NOT NULL,
	`model_name` text NOT NULL,
	`input_cost_usd_micros_per_million` integer DEFAULT 0 NOT NULL,
	`output_cost_usd_micros_per_million` integer DEFAULT 0 NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE `quality_snapshots` (
	`id` text PRIMARY KEY NOT NULL,
	`metrics` text NOT NULL,
	`overall_score` integer NOT NULL,
	`passed_count` integer NOT NULL,
	`total_count` integer NOT NULL,
	`notes` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `quality_snapshots_created_idx` ON `quality_snapshots` (`created_at`);--> statement-breakpoint
CREATE TABLE `result_caches` (
	`cache_key` text PRIMARY KEY NOT NULL,
	`purpose` text NOT NULL,
	`input_hash` text NOT NULL,
	`model_name` text NOT NULL,
	`prompt_version` text NOT NULL,
	`payload` text NOT NULL,
	`hit_count` integer DEFAULT 0 NOT NULL,
	`last_hit_at` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `result_caches_purpose_idx` ON `result_caches` (`purpose`);--> statement-breakpoint
CREATE INDEX `result_caches_input_idx` ON `result_caches` (`input_hash`);