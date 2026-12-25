CREATE TABLE `commits` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`sha` text NOT NULL,
	`committed_at` integer NOT NULL,
	`message` text NOT NULL,
	`files_changed` integer NOT NULL,
	`insertions` integer NOT NULL,
	`deletions` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `commits_project_id_sha_unique` ON `commits` (`project_id`,`sha`);--> statement-breakpoint
CREATE TABLE `days` (
	`id` text PRIMARY KEY NOT NULL,
	`date` text NOT NULL,
	`project_id` text NOT NULL,
	`summary_md` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `days_date_project_id_unique` ON `days` (`date`,`project_id`);--> statement-breakpoint
CREATE TABLE `meta` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `projects` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`repo_key` text NOT NULL,
	`client` text,
	`hidden` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `projects_repo_key_unique` ON `projects` (`repo_key`);--> statement-breakpoint
CREATE TABLE `reports` (
	`id` text PRIMARY KEY NOT NULL,
	`period` text NOT NULL,
	`period_start` text NOT NULL,
	`body_md` text NOT NULL,
	`edited` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reports_period_period_start_unique` ON `reports` (`period`,`period_start`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`source` text NOT NULL,
	`external_id` text NOT NULL,
	`account` text NOT NULL,
	`machine` text NOT NULL,
	`started_at` integer NOT NULL,
	`ended_at` integer NOT NULL,
	`prompt_count` integer NOT NULL,
	`extract_text` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_source_external_id_unique` ON `sessions` (`source`,`external_id`);--> statement-breakpoint
CREATE TABLE `work_items` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`day_id` text NOT NULL,
	`title` text NOT NULL,
	`type` text NOT NULL,
	`problem` text DEFAULT '' NOT NULL,
	`what_i_did` text DEFAULT '' NOT NULL,
	`result` text DEFAULT '' NOT NULL,
	`interview_story` text DEFAULT '' NOT NULL,
	`interview_question` text DEFAULT '' NOT NULL,
	`resume_bullet` text DEFAULT '' NOT NULL,
	`tech` text DEFAULT '[]' NOT NULL,
	`skills` text DEFAULT '[]' NOT NULL,
	`star` integer DEFAULT false NOT NULL,
	`used_in_interview` integer DEFAULT false NOT NULL,
	`hidden` integer DEFAULT false NOT NULL,
	`edited_fields` text DEFAULT '[]' NOT NULL,
	`first_date` text NOT NULL,
	`last_date` text NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`day_id`) REFERENCES `days`(`id`) ON UPDATE no action ON DELETE no action
);
